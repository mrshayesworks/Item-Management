import { DEFAULT_MONEY_FORMAT, currencyFormat, formatMoney, type CurrencyLike } from '../../shared/money';
import type { Currency, CurrencyInput, CurrencyRateInput } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { currentLocale } from '../translate';
import { AppError, Validator, msg, normalizeKey, nowIso, requireRow, tr } from './common';

// Every order, service, sale and payment keeps the currency it was made in. One currency is the main (default)
// currency, stored in the settings as defaultCurrencyId: totals, the home page, transactions and analysis are in it.
// Every other currency has an exchange rate: the value of 1 unit in the main currency. Orders, sales, payments, the
// material lines of sales and stock count lines keep the rate they were made at (column `rate`), so changing the
// rate of a currency only changes new records. A rate that is still empty (data from version 4, which had no
// rates) leaves the record out of the totals until the rate is set.

interface CurrencyRow {
  id: number;
  code: string;
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
  rate: number | null;
  isActive: number;
}

/** The tables that keep a currency, to know whether a currency is used. */
const USED_IN = ['sales', 'purchases', 'material_prices', 'services', 'sale_materials', 'payments', 'stock_count_lines'];

/** The tables whose records keep the rate they were made at. */
const RATED_TABLES = ['sales', 'purchases', 'payments', 'sale_materials', 'stock_count_lines'];

const CURRENCY_SQL = `
SELECT c.id, c.code, c.symbol, c.position, c.decimals, c.rate, c.is_active AS isActive,
  (${USED_IN.map((t) => `(SELECT COUNT(*) FROM ${t} x WHERE x.currency_id = c.id)`).join(' + ')}) AS useCount
FROM currencies c`;

/** SQL for an amount in the main currency: `amount` × `rate` in whole cents (NULL, so left out of sums, without a rate). */
export function inMain(amount: string, rate: string): string {
  return `CAST(ROUND((${amount}) * (${rate})) AS INTEGER)`;
}

function storedDefaultId(db: AppDatabase): number | null {
  try {
    const value = JSON.parse(db.value<string>("SELECT value FROM settings WHERE key = 'defaultCurrencyId'") ?? 'null');
    return typeof value === 'number' && db.value('SELECT 1 FROM currencies WHERE id = ?', [value]) ? value : null;
  } catch {
    return null;
  }
}

function setDefaultId(db: AppDatabase, id: number): void {
  db.run("INSERT INTO settings (key, value) VALUES ('defaultCurrencyId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
    JSON.stringify(id),
  ]);
}

/** The main currency (there is always one: the database upgrade creates it, and it cannot be deleted). */
export function defaultCurrencyId(db: AppDatabase): number {
  const stored = storedDefaultId(db);
  if (stored) return stored;
  const first = db.value<number>('SELECT id FROM currencies ORDER BY is_active DESC, id LIMIT 1');
  if (first) return first;
  const now = nowIso();
  return db.transaction(() => {
    const id = db.run(
      `INSERT INTO currencies (code, code_key, symbol, position, decimals, rate, is_active, created_at, updated_at)
       VALUES ('USD', 'usd', ?, ?, ?, 1, 1, ?, ?)`,
      [DEFAULT_MONEY_FORMAT.currencySymbol, DEFAULT_MONEY_FORMAT.currencyPosition, DEFAULT_MONEY_FORMAT.currencyDecimals, now, now],
    ).lastInsertId;
    setDefaultId(db, id);
    return id;
  });
}

function mapCurrency(row: CurrencyRow & { useCount: number }, defaultId: number): Currency {
  const isDefault = row.id === defaultId;
  return { ...row, rate: isDefault ? 1 : row.rate, isActive: row.isActive === 1, isDefault };
}

/** All currencies: the main one first, then the others by code. */
export function listCurrencies(db: AppDatabase): Currency[] {
  const defaultId = defaultCurrencyId(db);
  return db
    .all<CurrencyRow & { useCount: number }>(`${CURRENCY_SQL} ORDER BY (c.id = ?) DESC, c.is_active DESC, c.code COLLATE NOCASE`, [defaultId])
    .map((r) => mapCurrency(r, defaultId));
}

export function readCurrency(db: AppDatabase, id: number): Currency {
  const row = requireRow(db.get<CurrencyRow & { useCount: number }>(`${CURRENCY_SQL} WHERE c.id = ?`, [id]), msg('This currency'));
  return mapCurrency(row, defaultCurrencyId(db));
}

/** The rate of a currency: the value of 1 unit in the main currency (null: not set yet). */
export function currencyRate(db: AppDatabase, id: number): number | null {
  if (id === defaultCurrencyId(db)) return 1;
  return db.value<number>('SELECT rate FROM currencies WHERE id = ?', [id]) ?? null;
}

const formats = new WeakMap<AppDatabase, Map<number, CurrencyLike & { code: string }>>();

/** The display settings of a currency (cached until a currency changes). */
function currencyOf(db: AppDatabase, id: number): CurrencyLike & { code: string } {
  let cache = formats.get(db);
  if (!cache) formats.set(db, (cache = new Map()));
  let c = cache.get(id);
  if (!c) {
    c = db.get<CurrencyLike & { code: string }>('SELECT code, symbol, position, decimals FROM currencies WHERE id = ?', [id]) ?? {
      code: '',
      symbol: '',
      position: 'before',
      decimals: 2,
    };
    cache.set(id, c);
  }
  return c;
}

/** An amount in a currency, for messages, e.g. "1 250,00 ₽". */
export function moneyIn(db: AppDatabase, currencyId: number, cents: number): string {
  return formatMoney(cents, currencyFormat(currencyOf(db, currencyId)), currentLocale());
}

/**
 * Checks the currency of a record. Without one, `fallback` is used (for example the currency of the
 * service of a sale), then the main currency.
 */
export function validCurrency(db: AppDatabase, v: Validator, field: string, value: unknown, fallback?: number | null): number {
  if (value === undefined || value === null || value === '' || value === 0) return fallback ?? defaultCurrencyId(db);
  if (typeof value !== 'number' || !Number.isInteger(value) || !db.value('SELECT 1 FROM currencies WHERE id = ?', [value])) {
    v.fail(field, tr('The selected "{label}" no longer exists.', { label: tr('Currency') }));
    return fallback ?? defaultCurrencyId(db);
  }
  return value;
}

function isRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1e9;
}

/**
 * The exchange rate of a record in `currencyId`: 1 for the main currency; otherwise the rate typed (`value`),
 * else `fallback` (the rate the record already has, when its currency does not change), else the currency's rate.
 */
export function validRate(db: AppDatabase, v: Validator, field: string, value: unknown, currencyId: number, fallback?: number | null): number {
  if (currencyId === defaultCurrencyId(db)) return 1;
  if (value !== undefined && value !== null && value !== '') {
    if (isRate(value)) return value;
    v.fail(field, tr('Enter the exchange rate: a number above 0.'));
    return 1;
  }
  if (fallback) return fallback;
  const rate = currencyRate(db, currencyId);
  if (rate) return rate;
  v.fail(field, tr('Enter the exchange rate of {code}.', { code: currencyOf(db, currencyId).code }));
  return 1;
}

/**
 * The material cost of sales in their own currency: the lines bought in it as they are, the others converted
 * with their rates. Lines without a rate are left out until it is set.
 */
export function recomputeMaterialCosts(db: AppDatabase, currencyId?: number): void {
  db.run(
    `UPDATE sales SET material_cost = COALESCE((
       SELECT SUM(CASE WHEN sm.currency_id = sales.currency_id THEN sm.total_cost
         ELSE ${inMain('sm.total_cost', 'sm.rate / sales.rate')} END)
       FROM sale_materials sm WHERE sm.sale_id = sales.id), 0)
     ${currencyId ? 'WHERE sales.currency_id = ? OR sales.id IN (SELECT sale_id FROM sale_materials WHERE currency_id = ?)' : ''}`,
    currencyId ? [currencyId, currencyId] : [],
  );
}

/** Records made in a currency before it had a rate take its first rate. Call inside a transaction. */
function fillMissingRate(db: AppDatabase, currencyId: number, rate: number): void {
  let changed = 0;
  for (const table of RATED_TABLES) {
    changed += db.run(`UPDATE ${table} SET rate = ? WHERE currency_id = ? AND rate IS NULL`, [rate, currencyId]).changes;
  }
  if (changed) recomputeMaterialCosts(db, currencyId);
}

/**
 * Makes `id` the main currency. Every rate becomes a value in the new main currency (divided by the rate of the
 * new main currency); the records made in it are worth exactly their amount (rate 1). Call inside a transaction.
 */
function rebase(db: AppDatabase, id: number, rate: number): void {
  db.run('UPDATE currencies SET rate = rate / ? WHERE rate IS NOT NULL', [rate]);
  db.run('UPDATE currencies SET rate = 1, is_active = 1, updated_at = ? WHERE id = ?', [nowIso(), id]);
  for (const table of RATED_TABLES) {
    db.run(`UPDATE ${table} SET rate = CASE WHEN currency_id = ? THEN 1 ELSE rate / ? END WHERE rate IS NOT NULL`, [id, rate]);
  }
  setDefaultId(db, id);
}

function validateCurrency(db: AppDatabase, input: CurrencyInput, id: number, rateRequired: boolean) {
  const v = new Validator();
  const code = v.text('code', input?.code, { label: 'Currency code', required: true, max: 10 });
  const symbol = v.text('symbol', input?.symbol, { label: 'Symbol', max: 8 }) ?? code ?? '';
  const position =
    input?.position === undefined ? 'before' : v.oneOf('position', input.position, ['before', 'after'] as const, msg('Currency position'));
  let decimals = 2;
  if (input?.decimals !== undefined) {
    if (input.decimals !== 0 && input.decimals !== 2) v.fail('decimals', tr('Choose 0 or 2 decimals.'));
    else decimals = input.decimals;
  }
  let rate: number | null = null;
  if (input?.rate !== undefined && input.rate !== null) {
    if (isRate(input.rate)) rate = input.rate;
    else v.fail('rate', tr('Enter the exchange rate: a number above 0.'));
  } else if (rateRequired) {
    const main = currencyOf(db, defaultCurrencyId(db)).code;
    v.fail('rate', tr('Enter the exchange rate: the value of 1 {code} in {main}.', { code: code ? code.toUpperCase() : '?', main }));
  }
  const isActive = input?.isActive === undefined ? true : input.isActive === true;
  v.check();
  const dup = db.get<{ code: string }>('SELECT code FROM currencies WHERE code_key = ? AND id != ?', [normalizeKey(code as string), id]);
  if (dup) {
    throw new AppError('DUPLICATE', tr('The currency "{code}" is already in the list.', { code: dup.code }), {
      code: tr('This currency is already in the list.'),
    });
  }
  return { code: (code as string).toUpperCase(), symbol, position, decimals, rate, isActive, isDefault: input?.isDefault === true };
}

/** A new currency, with its rate (the very first currency is the main one, worth 1). */
export function createCurrency(db: AppDatabase, input: CurrencyInput): Currency {
  const first = !db.value('SELECT 1 FROM currencies LIMIT 1');
  const c = validateCurrency(db, input, -1, !first);
  const now = nowIso();
  const id = db.transaction(() => {
    const newId = db.run(
      `INSERT INTO currencies (code, code_key, symbol, position, decimals, rate, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [c.code, normalizeKey(c.code), c.symbol, c.position, c.decimals, first ? 1 : c.rate, c.isActive || c.isDefault ? 1 : 0, now, now],
    ).lastInsertId;
    if (first) setDefaultId(db, newId);
    else if (c.isDefault) rebase(db, newId, c.rate as number);
    return newId;
  });
  formats.delete(db);
  return readCurrency(db, id);
}

/**
 * Changing the symbol or the cents only changes how amounts are shown. A new rate is used by new records only;
 * records made before the currency had a rate take it.
 */
export function updateCurrency(db: AppDatabase, id: number, input: CurrencyInput): Currency {
  const existing = readCurrency(db, id);
  const c = validateCurrency(db, input, id, !existing.isDefault);
  if (existing.isDefault && !c.isActive) {
    throw new AppError('VALIDATION', tr('The default currency is always offered. Choose another default currency first.'), {
      isActive: tr('The default currency is always offered.'),
    });
  }
  const rate = existing.isDefault ? 1 : c.rate;
  db.transaction(() => {
    db.run(
      `UPDATE currencies SET code = ?, code_key = ?, symbol = ?, position = ?, decimals = ?, rate = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
      [c.code, normalizeKey(c.code), c.symbol, c.position, c.decimals, rate, c.isActive || c.isDefault ? 1 : 0, nowIso(), id],
    );
    if (!existing.isDefault && rate) fillMissingRate(db, id, rate);
    if (c.isDefault && !existing.isDefault) rebase(db, id, rate as number);
  });
  formats.delete(db);
  return readCurrency(db, id);
}

/** Makes a currency the main one: totals and reports are then in it. */
export function makeDefaultCurrency(db: AppDatabase, id: number): Currency {
  const target = readCurrency(db, id);
  if (!target.isDefault) {
    if (!target.rate) {
      throw new AppError('VALIDATION', tr('Set the exchange rate of {code} first.', { code: target.code }));
    }
    db.transaction(() => rebase(db, id, target.rate as number));
  }
  formats.delete(db);
  return readCurrency(db, id);
}

/** Sets the rates of currencies that have none yet; the records made in them take the rate. */
export function setCurrencyRates(db: AppDatabase, rates: unknown[]): Currency[] {
  const v = new Validator();
  const main = defaultCurrencyId(db);
  const list: CurrencyRateInput[] = [];
  rates.forEach((item, i) => {
    const r = (item ?? {}) as Partial<CurrencyRateInput>;
    const currencyId = Number(r.currencyId);
    if (!Number.isInteger(currencyId) || !db.value('SELECT 1 FROM currencies WHERE id = ?', [currencyId])) {
      v.fail(`rates.${i}.rate`, tr('The selected "{label}" no longer exists.', { label: tr('Currency') }));
    } else if (!isRate(r.rate)) {
      v.fail(`rates.${i}.rate`, tr('Enter the exchange rate: a number above 0.'));
    } else if (currencyId !== main) {
      list.push({ currencyId, rate: r.rate });
    }
  });
  v.check();
  db.transaction(() => {
    for (const { currencyId, rate } of list) {
      db.run('UPDATE currencies SET rate = ?, updated_at = ? WHERE id = ?', [rate, nowIso(), currencyId]);
      fillMissingRate(db, currencyId, rate);
    }
  });
  return listCurrencies(db);
}

export function deleteCurrency(db: AppDatabase, id: number): void {
  const c = readCurrency(db, id);
  if (c.isDefault) {
    throw new AppError('CONFLICT', tr('"{code}" is the default currency. Choose another default currency first.', { code: c.code }));
  }
  if (c.useCount > 0) {
    throw new AppError(
      'CONFLICT',
      tr('"{code}" cannot be deleted because {count} records use it. To hide it from new records, edit it and untick “Offer in new records”.', {
        code: c.code,
        count: c.useCount,
      }),
    );
  }
  db.transaction(() => {
    db.run('DELETE FROM currencies WHERE id = ?', [id]);
  });
  formats.delete(db);
}
