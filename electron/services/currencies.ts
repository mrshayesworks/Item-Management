import { DEFAULT_MONEY_FORMAT, currencyFormat, formatMoney, sumByCurrency, type CurrencyLike } from '../../shared/money';
import type { Currency, CurrencyAmount, CurrencyInput } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { currentLocale } from '../translate';
import { AppError, Validator, msg, normalizeKey, nowIso, requireRow, tr } from './common';

// Every amount is kept in its own currency: there are no exchange rates. One currency is the default:
// it is chosen first in new orders, services and payments (stored in the settings as defaultCurrencyId).

interface CurrencyRow {
  id: number;
  code: string;
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
  isActive: number;
}

/** The tables that keep a currency, to know whether a currency is used. */
const USED_IN = ['sales', 'purchases', 'material_prices', 'services', 'sale_materials', 'payments', 'stock_count_lines'];

const CURRENCY_SQL = `
SELECT c.id, c.code, c.symbol, c.position, c.decimals, c.is_active AS isActive,
  (${USED_IN.map((t) => `(SELECT COUNT(*) FROM ${t} x WHERE x.currency_id = c.id)`).join(' + ')}) AS useCount
FROM currencies c`;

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

/** The default currency (there is always one: the database upgrade creates it, and it cannot be deleted). */
export function defaultCurrencyId(db: AppDatabase): number {
  const stored = storedDefaultId(db);
  if (stored) return stored;
  const first = db.value<number>('SELECT id FROM currencies ORDER BY is_active DESC, id LIMIT 1');
  if (first) return first;
  const now = nowIso();
  return db.transaction(() => {
    const id = db.run(
      `INSERT INTO currencies (code, code_key, symbol, position, decimals, is_active, created_at, updated_at)
       VALUES ('USD', 'usd', ?, ?, ?, 1, ?, ?)`,
      [DEFAULT_MONEY_FORMAT.currencySymbol, DEFAULT_MONEY_FORMAT.currencyPosition, DEFAULT_MONEY_FORMAT.currencyDecimals, now, now],
    ).lastInsertId;
    setDefaultId(db, id);
    return id;
  });
}

function mapCurrency(row: CurrencyRow & { useCount: number }, defaultId: number): Currency {
  return { ...row, isActive: row.isActive === 1, isDefault: row.id === defaultId };
}

/** All currencies: the default one first, then the others by code. */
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

const formats = new WeakMap<AppDatabase, Map<number, CurrencyLike>>();

/** The display settings of a currency (cached until a currency changes). */
function currencyOf(db: AppDatabase, id: number): CurrencyLike {
  let cache = formats.get(db);
  if (!cache) formats.set(db, (cache = new Map()));
  let c = cache.get(id);
  if (!c) {
    c = db.get<CurrencyLike>('SELECT symbol, position, decimals FROM currencies WHERE id = ?', [id]) ?? {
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

/** Several amounts, e.g. "$120.00 + 3 000 ₽". */
export function amountsText(db: AppDatabase, amounts: CurrencyAmount[]): string {
  return amounts.map((a) => moneyIn(db, a.currencyId, a.amount)).join(' + ');
}

/**
 * Checks the currency of a record. Without one, `fallback` is used (for example the currency of the
 * service of a sale), then the default currency.
 */
export function validCurrency(db: AppDatabase, v: Validator, field: string, value: unknown, fallback?: number | null): number {
  if (value === undefined || value === null || value === '' || value === 0) return fallback ?? defaultCurrencyId(db);
  if (typeof value !== 'number' || !Number.isInteger(value) || !db.value('SELECT 1 FROM currencies WHERE id = ?', [value])) {
    v.fail(field, tr('The selected "{label}" no longer exists.', { label: tr('Currency') }));
    return fallback ?? defaultCurrencyId(db);
  }
  return value;
}

/** Sorts amounts like the list of currencies (the default currency first, then by code). */
export function sortAmounts<T extends { currencyId: number }>(db: AppDatabase, list: T[]): T[] {
  const order = new Map(listCurrencies(db).map((c, i) => [c.id, i]));
  return [...list].sort((a, b) => (order.get(a.currencyId) ?? 999) - (order.get(b.currencyId) ?? 999));
}

/** Rows of (currencyId, amount) added by currency, in the order of the currencies list. */
export function byCurrency(db: AppDatabase, rows: { currencyId: number; amount: number }[]): CurrencyAmount[] {
  return sortAmounts(db, sumByCurrency(rows));
}

function validateCurrency(db: AppDatabase, input: CurrencyInput, id: number) {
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
  const isActive = input?.isActive === undefined ? true : input.isActive === true;
  v.check();
  const dup = db.get<{ code: string }>('SELECT code FROM currencies WHERE code_key = ? AND id != ?', [normalizeKey(code as string), id]);
  if (dup) {
    throw new AppError('DUPLICATE', tr('The currency "{code}" is already in the list.', { code: dup.code }), {
      code: tr('This currency is already in the list.'),
    });
  }
  return { code: (code as string).toUpperCase(), symbol, position, decimals, isActive, isDefault: input?.isDefault === true };
}

export function createCurrency(db: AppDatabase, input: CurrencyInput): Currency {
  const c = validateCurrency(db, input, -1);
  const now = nowIso();
  const id = db.transaction(() => {
    const newId = db.run(
      `INSERT INTO currencies (code, code_key, symbol, position, decimals, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c.code, normalizeKey(c.code), c.symbol, c.position, c.decimals, c.isActive || c.isDefault ? 1 : 0, now, now],
    ).lastInsertId;
    if (c.isDefault) setDefaultId(db, newId);
    return newId;
  });
  formats.delete(db);
  return readCurrency(db, id);
}

/** Changing the symbol or the cents only changes how amounts are shown: the amounts stay as they are. */
export function updateCurrency(db: AppDatabase, id: number, input: CurrencyInput): Currency {
  const existing = readCurrency(db, id);
  const c = validateCurrency(db, input, id);
  if (existing.isDefault && !c.isActive) {
    throw new AppError('VALIDATION', tr('The default currency is always offered. Choose another default currency first.'), {
      isActive: tr('The default currency is always offered.'),
    });
  }
  db.transaction(() => {
    db.run(
      `UPDATE currencies SET code = ?, code_key = ?, symbol = ?, position = ?, decimals = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
      [c.code, normalizeKey(c.code), c.symbol, c.position, c.decimals, c.isActive || c.isDefault ? 1 : 0, nowIso(), id],
    );
    if (c.isDefault) setDefaultId(db, id);
  });
  formats.delete(db);
  return readCurrency(db, id);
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
