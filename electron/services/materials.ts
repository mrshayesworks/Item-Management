import { roundQty } from '../../shared/money';
import type {
  CurrencyAmount,
  Material,
  MaterialCreateInput,
  MaterialDetail,
  MaterialInput,
  MaterialListItem,
  MaterialOption,
  MaterialPrice,
  MaterialQuery,
  MaterialUsage,
  PriceAt,
  PriceInput,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, Validator, Where, msg, normalizeKey, nowIso, requireRow, tr } from './common';
import { sortAmounts, validCurrency } from './currencies';
import { LAST_COUNT_JOIN, STOCK_QTY } from './inventory';
import { insertPurchase, listPurchases, materialCurrency, validatePurchaseFields } from './purchases';

/** The latest price of a material (offset 1: the one before), as a join on material_prices. */
const PRICE_JOIN = (alias: string, materialAlias: string, offset = 0) => `
LEFT JOIN material_prices ${alias} ON ${alias}.id = (
  SELECT mp.id FROM material_prices mp WHERE mp.material_id = ${materialAlias}.id
  ORDER BY mp.effective_date DESC, mp.id DESC LIMIT 1${offset ? ` OFFSET ${offset}` : ''})`;

const MATERIAL_SQL = `
SELECT m.id, m.name, m.unit, m.category, m.default_supplier_id AS defaultSupplierId, m.default_service_id AS defaultServiceId,
  m.notes, m.created_at AS createdAt, m.updated_at AS updatedAt,
  sup.name AS supplierName, sup.company AS supplierCompany, sup.phone AS supplierPhone, sv.name AS serviceName, sv.type AS serviceType,
  cp.unit_cost AS currentPrice, cp.currency_id AS currencyId, cp.effective_date AS priceDate,
  pp.unit_cost AS previousPrice, pp.currency_id AS previousCurrencyId,
  COALESCE(pu.qty, 0) AS purchasedQty, COALESCE(pu.cnt, 0) AS ordersCount, pu.last_date AS lastOrderDate,
  COALESCE(us.qty, 0) AS usedQty,
  lc.count_date AS lastCountDate,
  ${STOCK_QTY} AS stockQty
FROM materials m
LEFT JOIN contacts sup ON sup.id = m.default_supplier_id
LEFT JOIN services sv ON sv.id = m.default_service_id
LEFT JOIN (
  SELECT material_id, SUM(quantity) AS qty, COUNT(*) AS cnt, MAX(order_date) AS last_date FROM purchases GROUP BY material_id
) pu ON pu.material_id = m.id
LEFT JOIN (SELECT material_id, SUM(quantity) AS qty FROM sale_materials GROUP BY material_id) us ON us.material_id = m.id
${PRICE_JOIN('cp', 'm')}
${PRICE_JOIN('pp', 'm', 1)}
${LAST_COUNT_JOIN}`;

type MaterialRow = Omit<MaterialListItem, 'purchasesTotal' | 'unpaidTotal'>;

/** What was spent on orders of each material, and what is still unpaid, by currency. */
function orderTotals(db: AppDatabase, materialId?: number): Map<number, { total: CurrencyAmount[]; unpaid: CurrencyAmount[] }> {
  const rows = db.all<{ materialId: number; currencyId: number; total: number; unpaid: number }>(
    `SELECT material_id AS materialId, currency_id AS currencyId, SUM(total) AS total, SUM(MAX(total - paid, 0)) AS unpaid
     FROM purchases_v ${materialId ? 'WHERE material_id = ?' : ''} GROUP BY material_id, currency_id`,
    materialId ? [materialId] : [],
  );
  const out = new Map<number, { total: CurrencyAmount[]; unpaid: CurrencyAmount[] }>();
  for (const r of sortAmounts(db, rows)) {
    let entry = out.get(r.materialId);
    if (!entry) out.set(r.materialId, (entry = { total: [], unpaid: [] }));
    if (r.total) entry.total.push({ currencyId: r.currencyId, amount: r.total });
    if (r.unpaid) entry.unpaid.push({ currencyId: r.currencyId, amount: r.unpaid });
  }
  return out;
}

function mapMaterial(row: MaterialRow, totals: Map<number, { total: CurrencyAmount[]; unpaid: CurrencyAmount[] }>): MaterialListItem {
  const t = totals.get(row.id);
  return { ...row, stockQty: roundQty(row.stockQty), purchasesTotal: t?.total ?? [], unpaidTotal: t?.unpaid ?? [] };
}

export function listMaterials(db: AppDatabase, q: MaterialQuery = {}): MaterialListItem[] {
  const where = new Where();
  if (q.category) where.add('m.category = ?', q.category);
  if (q.serviceId) where.add('m.default_service_id = ?', q.serviceId);
  where.search(['m.name', 'm.category', 'm.notes', 'm.unit', 'sup.name', 'sup.company', 'sv.name'], q.search);
  const totals = orderTotals(db);
  return db.all<MaterialRow>(`${MATERIAL_SQL} ${where} ORDER BY m.name COLLATE NOCASE`, where.params).map((r) => mapMaterial(r, totals));
}

export function materialOptions(db: AppDatabase): MaterialOption[] {
  return db
    .all<MaterialOption>(
      `SELECT m.id, m.name, m.unit, m.category, m.default_supplier_id AS defaultSupplierId,
         m.default_service_id AS defaultServiceId, cp.unit_cost AS currentPrice, cp.currency_id AS currencyId, ${STOCK_QTY} AS stockQty
       FROM materials m ${PRICE_JOIN('cp', 'm')} ${LAST_COUNT_JOIN} ORDER BY m.name COLLATE NOCASE`,
    )
    .map((m) => ({ ...m, stockQty: roundQty(m.stockQty) }));
}

export function materialCategories(db: AppDatabase): string[] {
  return db
    .all<{ category: string }>(
      "SELECT DISTINCT category FROM materials WHERE category IS NOT NULL AND category != '' ORDER BY category COLLATE NOCASE",
    )
    .map((r) => r.category);
}

export function materialUnits(db: AppDatabase): string[] {
  return db
    .all<{ unit: string }>("SELECT DISTINCT unit FROM materials WHERE unit != '' ORDER BY unit COLLATE NOCASE")
    .map((r) => r.unit);
}

function readMaterial(db: AppDatabase, id: number): Material {
  return requireRow(
    db.get<Material>(
      `SELECT id, name, unit, category, default_supplier_id AS defaultSupplierId, default_service_id AS defaultServiceId,
         notes, created_at AS createdAt, updated_at AS updatedAt FROM materials WHERE id = ?`,
      [id],
    ),
    msg('This material'),
  );
}

export function getMaterial(db: AppDatabase, id: number): MaterialDetail {
  const row = requireRow(db.get<MaterialRow>(`${MATERIAL_SQL} WHERE m.id = ?`, [id]), msg('This material'));
  const prices = db.all<MaterialPrice>(
    `SELECT id, material_id AS materialId, effective_date AS effectiveDate, unit_cost AS unitCost, currency_id AS currencyId, source,
       purchase_id AS purchaseId, note, created_at AS createdAt
     FROM material_prices WHERE material_id = ? ORDER BY effective_date DESC, id DESC`,
    [id],
  );
  const usage = db.all<MaterialUsage>(
    `SELECT sm.sale_id AS saleId, s.sale_date AS saleDate, sv.name AS serviceName, s.description, b.name AS buyerName,
       sm.quantity, sm.unit_cost AS unitCost, sm.total_cost AS totalCost, sm.currency_id AS currencyId
     FROM sale_materials sm
     JOIN sales s ON s.id = sm.sale_id
     JOIN services sv ON sv.id = s.service_id
     LEFT JOIN contacts b ON b.id = s.buyer_id
     WHERE sm.material_id = ? ORDER BY s.sale_date DESC, s.id DESC LIMIT 1000`,
    [id],
  );
  return {
    ...mapMaterial(row, orderTotals(db, id)),
    prices,
    purchases: listPurchases(db, { materialId: id, pageSize: 1000 }).rows,
    usage,
  };
}

function validateMaterial(db: AppDatabase, v: Validator, input: MaterialInput) {
  const name = v.text('name', input.name, { label: 'Material name', required: true, max: 120 });
  const unit = v.text('unit', input.unit, { label: 'Unit', required: true, max: 30 });
  const category = v.text('category', input.category, { label: 'Category', max: 60 });
  const defaultSupplierId = v.ref(db, 'defaultSupplierId', input.defaultSupplierId, 'contacts', { label: 'Seller' });
  const defaultServiceId = v.ref(db, 'defaultServiceId', input.defaultServiceId, 'services', { label: 'Service' });
  const notes = v.text('notes', input.notes, { label: 'Notes', max: 2000 });
  return { name: name ?? '', unit: unit ?? '', category, defaultSupplierId, defaultServiceId, notes };
}

function checkDuplicateName(db: AppDatabase, name: string, excludeId: number): void {
  const existing = db.get<{ id: number; name: string }>('SELECT id, name FROM materials WHERE name_key = ? AND id != ?', [
    normalizeKey(name),
    excludeId,
  ]);
  if (existing) {
    throw new AppError(
      'DUPLICATE',
      tr('A material named "{name}" is already registered. Open it to add a new order instead.', { name: existing.name }),
      { name: tr('This material already exists.') },
      [{ id: existing.id, label: existing.name }],
    );
  }
}

export function createMaterial(db: AppDatabase, input: MaterialCreateInput): Material {
  const v = new Validator();
  const m = validateMaterial(db, v, input);
  const fp = input.firstPurchase
    ? validatePurchaseFields(
        db,
        v,
        {
          ...input.firstPurchase,
          supplierId: input.firstPurchase.supplierId ?? m.defaultSupplierId,
          serviceId: input.firstPurchase.serviceId ?? m.defaultServiceId,
        },
        { prefix: 'fp.', isCreate: true },
      )
    : null;
  v.check();
  checkDuplicateName(db, m.name, -1);
  const now = nowIso();
  const id = db.transaction(() => {
    const newId = db.run(
      `INSERT INTO materials (name, name_key, unit, category, default_supplier_id, default_service_id, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [m.name, normalizeKey(m.name), m.unit, m.category, m.defaultSupplierId, m.defaultServiceId, m.notes, now, now],
    ).lastInsertId;
    if (fp) insertPurchase(db, newId, fp);
    return newId;
  });
  return readMaterial(db, id);
}

export function updateMaterial(db: AppDatabase, id: number, input: MaterialInput): Material {
  readMaterial(db, id);
  const v = new Validator();
  const m = validateMaterial(db, v, input);
  v.check();
  checkDuplicateName(db, m.name, id);
  db.transaction(() => {
    db.run(
      `UPDATE materials SET name = ?, name_key = ?, unit = ?, category = ?, default_supplier_id = ?, default_service_id = ?,
         notes = ?, updated_at = ? WHERE id = ?`,
      [m.name, normalizeKey(m.name), m.unit, m.category, m.defaultSupplierId, m.defaultServiceId, m.notes, nowIso(), id],
    );
  });
  return readMaterial(db, id);
}

export function deleteMaterial(db: AppDatabase, id: number): void {
  const material = readMaterial(db, id);
  const orders = Number(db.value('SELECT COUNT(*) FROM purchases WHERE material_id = ?', [id]));
  const used = Number(db.value('SELECT COUNT(DISTINCT sale_id) FROM sale_materials WHERE material_id = ?', [id]));
  const counted = Number(db.value('SELECT COUNT(*) FROM stock_count_lines WHERE material_id = ?', [id]));
  if (orders || used || counted) {
    const parts = [
      orders ? tr('Orders: {count}', { count: orders }) : '',
      used ? tr('Used in sales: {count}', { count: used }) : '',
      counted ? tr('Stock counts: {count}', { count: counted }) : '',
    ].filter(Boolean);
    throw new AppError(
      'CONFLICT',
      tr('"{name}" cannot be deleted because it has history ({records}). Delete those records first if you really want to remove it.', {
        name: material.name,
        records: parts.join(', '),
      }),
    );
  }
  db.transaction(() => {
    db.run('DELETE FROM materials WHERE id = ?', [id]);
  });
}

/** The material's price on a date (the latest price set on or before that date), in the currency it was bought in. */
export function priceAt(db: AppDatabase, materialId: number, date: string): PriceAt | null {
  const onOrBefore = db.get<PriceAt>(
    `SELECT unit_cost AS unitCost, currency_id AS currencyId FROM material_prices WHERE material_id = ? AND effective_date <= ?
     ORDER BY effective_date DESC, id DESC LIMIT 1`,
    [materialId, date],
  );
  if (onOrBefore) return onOrBefore;
  // No price yet on that date: use the earliest known price rather than nothing.
  return (
    db.get<PriceAt>(
      `SELECT unit_cost AS unitCost, currency_id AS currencyId FROM material_prices WHERE material_id = ?
       ORDER BY effective_date ASC, id ASC LIMIT 1`,
      [materialId],
    ) ?? null
  );
}

export function pricesAt(db: AppDatabase, materialIds: number[], date: string): Record<number, PriceAt | null> {
  const out: Record<number, PriceAt | null> = {};
  for (const id of materialIds.slice(0, 500)) {
    if (Number.isInteger(id)) out[id] = priceAt(db, id, date);
  }
  return out;
}

export function addPrice(db: AppDatabase, input: PriceInput): void {
  const v = new Validator();
  const materialId = v.ref(db, 'materialId', input.materialId, 'materials', { label: 'Material', required: true });
  const effectiveDate = v.date('effectiveDate', input.effectiveDate, { label: 'Date', required: true });
  const unitCost = v.money('unitCost', input.unitCost, { label: 'New price', required: true });
  const currencyId = validCurrency(db, v, 'currencyId', input.currencyId, materialCurrency(db, materialId));
  const note = v.text('note', input.note, { label: 'Note', max: 300 });
  v.check();
  db.transaction(() => {
    db.run(
      `INSERT INTO material_prices (material_id, effective_date, unit_cost, currency_id, source, note, created_at)
       VALUES (?, ?, ?, ?, 'manual', ?, ?)`,
      [materialId, effectiveDate, unitCost, currencyId, note, nowIso()],
    );
  });
}

export function deletePrice(db: AppDatabase, id: number): void {
  const row = requireRow(db.get<{ source: string }>('SELECT source FROM material_prices WHERE id = ?', [id]), msg('This price'));
  if (row.source === 'purchase') {
    throw new AppError('CONFLICT', tr('This price comes from a material order. Edit or delete that order to change it.'));
  }
  db.transaction(() => {
    db.run('DELETE FROM material_prices WHERE id = ?', [id]);
  });
}
