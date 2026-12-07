import { formatDateLocale } from '../../shared/dates';
import { currentLocale } from '../translate';
import { lineTotal } from '../../shared/money';
import type {
  StockCountDetail,
  StockCountDraftLine,
  StockCountInput,
  StockCountLine,
  StockCountSummary,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, Validator, msg, nowIso, requireRow, tr } from './common';
import { currencyRate, defaultCurrencyId, inMain } from './currencies';
import { priceAt } from './materials';

const SUMMARY_SQL = `
SELECT c.id, c.service_id AS serviceId, sv.name AS serviceName, c.count_date AS countDate,
  (SELECT COUNT(*) FROM stock_count_lines l WHERE l.stock_count_id = c.id) AS lineCount, c.notes, c.created_at AS createdAt
FROM stock_counts c JOIN services sv ON sv.id = c.service_id`;

type SummaryRow = Omit<StockCountSummary, 'value'>;

/** Adds the value of each count in the main currency (each material at its price and the rate on the day of the count). */
function withValues(db: AppDatabase, rows: SummaryRow[]): StockCountSummary[] {
  if (!rows.length) return [];
  const values = db.all<{ countId: number; amount: number }>(
    `SELECT stock_count_id AS countId, COALESCE(SUM(${inMain('value', 'rate')}), 0) AS amount FROM stock_count_lines
     WHERE stock_count_id IN (${rows.map(() => '?').join(', ')}) GROUP BY stock_count_id`,
    rows.map((r) => r.id),
  );
  const byCount = new Map(values.map((v) => [v.countId, v.amount]));
  return rows.map((r) => ({ ...r, value: byCount.get(r.id) ?? 0 }));
}

export function listStockCounts(db: AppDatabase, args: { serviceId?: number } = {}): StockCountSummary[] {
  if (args.serviceId) {
    return withValues(db, db.all<SummaryRow>(`${SUMMARY_SQL} WHERE c.service_id = ? ORDER BY c.count_date DESC, c.id DESC`, [args.serviceId]));
  }
  return withValues(db, db.all<SummaryRow>(`${SUMMARY_SQL} ORDER BY c.count_date DESC, c.id DESC`));
}

function readSummary(db: AppDatabase, id: number): StockCountSummary {
  return withValues(db, [requireRow(db.get<SummaryRow>(`${SUMMARY_SQL} WHERE c.id = ?`, [id]), msg('This stock count'))])[0];
}

/**
 * A material's count before a date (for one restaurant), and how much of it was ordered for the restaurant since
 * then: up to and including the date, as the food ordered on the day of a count is in it. Never counted: everything
 * ordered up to the date.
 */
function materialHistory(
  db: AppDatabase,
  serviceId: number,
  materialId: number,
  date: string,
): { lastCountQty: number | null; lastCountDate: string | null; purchasedSince: number } {
  const last = db.get<{ qty: number; date: string }>(
    `SELECT l.quantity AS qty, c.count_date AS date FROM stock_count_lines l JOIN stock_counts c ON c.id = l.stock_count_id
     WHERE c.service_id = ? AND l.material_id = ? AND c.count_date < ? ORDER BY c.count_date DESC, c.id DESC LIMIT 1`,
    [serviceId, materialId, date],
  );
  const purchasedSince = Number(
    db.value(
      `SELECT COALESCE(SUM(quantity), 0) FROM purchases
       WHERE material_id = ? AND service_id = ? AND order_date <= ? AND order_date > ?`,
      [materialId, serviceId, date, last ? last.date : '0000-00-00'],
    ),
  );
  return { lastCountQty: last ? last.qty : null, lastCountDate: last ? last.date : null, purchasedSince };
}

export function getStockCount(db: AppDatabase, id: number): StockCountDetail {
  const summary = readSummary(db, id);
  const lines = db.all<Omit<StockCountLine, 'lastCountQty' | 'lastCountDate' | 'purchasedSince'>>(
    `SELECT l.material_id AS materialId, m.name AS materialName, m.unit, l.quantity, l.unit_cost AS unitCost, l.value,
       l.currency_id AS currencyId, l.rate
     FROM stock_count_lines l JOIN materials m ON m.id = l.material_id
     WHERE l.stock_count_id = ? ORDER BY m.category IS NULL, m.category COLLATE NOCASE, m.name COLLATE NOCASE`,
    [id],
  );
  return {
    ...summary,
    lines: lines.map((l) => ({ ...l, ...materialHistory(db, summary.serviceId, l.materialId, summary.countDate) })),
  };
}

function requireRestaurant(db: AppDatabase, serviceId: unknown): { id: number; name: string } {
  const v = new Validator();
  const id = v.ref(db, 'serviceId', serviceId, 'services', { label: 'Restaurant service', required: true });
  v.check();
  const service = db.get<{ id: number; name: string; type: string }>('SELECT id, name, type FROM services WHERE id = ?', [id]);
  if (!service || service.type !== 'restaurant') {
    throw new AppError('VALIDATION', tr('Stock counts are used for restaurant services only.'), {
      serviceId: tr('Choose a restaurant service.'),
    });
  }
  return service;
}

/** Materials that belong to a restaurant service, ready to be counted on a date. */
export function prepareStockCount(db: AppDatabase, args: { serviceId: number; date: string }): StockCountDraftLine[] {
  const service = requireRestaurant(db, args.serviceId);
  const v = new Validator();
  const date = v.date('date', args.date, { label: 'Count date', required: true }) as string;
  v.check();
  const materials = db.all<{ materialId: number; materialName: string; unit: string; category: string | null }>(
    `SELECT m.id AS materialId, m.name AS materialName, m.unit, m.category FROM materials m
     WHERE m.default_service_id = ? OR EXISTS (SELECT 1 FROM purchases p WHERE p.material_id = m.id AND p.service_id = ?)
     ORDER BY m.category IS NULL, m.category COLLATE NOCASE, m.name COLLATE NOCASE`,
    [service.id, service.id],
  );
  return materials.map((m) => {
    const price = priceAt(db, m.materialId, date);
    return {
      ...m,
      unitCost: price?.unitCost ?? null,
      currencyId: price?.currencyId ?? null,
      ...materialHistory(db, service.id, m.materialId, date),
    };
  });
}

export function createStockCount(db: AppDatabase, input: StockCountInput): StockCountSummary {
  const service = requireRestaurant(db, input.serviceId);
  const v = new Validator();
  const countDate = v.date('countDate', input.countDate, { label: 'Count date', required: true }) as string;
  const notes = v.text('notes', input.notes, { label: 'Notes', max: 500 });
  const lines: { materialId: number; quantity: number }[] = [];
  const seen = new Set<number>();
  (Array.isArray(input.lines) ? input.lines : []).forEach((line, i) => {
    const materialId = v.ref(db, `lines.${i}.materialId`, line?.materialId, 'materials', { label: 'Material', required: true });
    const quantity = v.quantity(`lines.${i}.quantity`, line?.quantity, { label: 'Quantity', allowZero: true });
    if (materialId && seen.has(materialId)) v.fail(`lines.${i}.materialId`, tr('This material is counted twice.'));
    if (materialId) {
      seen.add(materialId);
      lines.push({ materialId, quantity });
    }
  });
  if (!lines.length && v.ok) v.fail('lines', tr('Enter the quantity of at least one material.'));
  v.check();
  const existing = db.value('SELECT id FROM stock_counts WHERE service_id = ? AND count_date = ?', [service.id, countDate]);
  if (existing) {
    throw new AppError(
      'DUPLICATE',
      tr('A stock count for "{name}" on {date} already exists. Delete it first or choose another date.', {
        name: service.name,
        date: formatDateLocale(countDate, currentLocale()),
      }),
      { countDate: tr('A count for this date already exists.') },
    );
  }
  const id = db.transaction(() => {
    const countId = db.run(
      'INSERT INTO stock_counts (service_id, count_date, total_value, notes, created_at) VALUES (?, ?, 0, ?, ?)',
      [service.id, countDate, notes, nowIso()],
    ).lastInsertId;
    for (const line of lines) {
      // Each material at its price on the count date, in the currency it was bought in, at that currency's rate
      // today (the rate set in Settings; empty for a currency whose rate is not set yet, filled in when it is).
      const price = priceAt(db, line.materialId, countDate);
      const unitCost = price?.unitCost ?? 0;
      const currencyId = price?.currencyId ?? defaultCurrencyId(db);
      db.run(
        `INSERT INTO stock_count_lines (stock_count_id, material_id, quantity, unit_cost, value, currency_id, rate)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [countId, line.materialId, line.quantity, unitCost, lineTotal(line.quantity, unitCost), currencyId, currencyRate(db, currencyId)],
      );
    }
    return countId;
  });
  return readSummary(db, id);
}

export function deleteStockCount(db: AppDatabase, id: number): void {
  requireRow(db.get('SELECT id FROM stock_counts WHERE id = ?', [id]), msg('This stock count'));
  db.transaction(() => {
    db.run('DELETE FROM stock_counts WHERE id = ?', [id]);
  });
}
