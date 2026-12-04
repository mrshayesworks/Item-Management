import { SERVICE_TYPES, type ServiceType } from '../../shared/constants';
import { endOfMonth, startOfMonth } from '../../shared/dates';
import type {
  CurrencyAmount,
  Service,
  ServiceDetail,
  ServiceInput,
  ServiceListItem,
  ServiceMaterial,
  ServiceOption,
  ServiceQuery,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, Validator, Where, msg, normalizeKey, nowIso, requireRow, toBool, today, tr } from './common';
import { sortAmounts, validCurrency } from './currencies';

const TYPE_VALUES = SERVICE_TYPES.map((t) => t.value);

const SERVICE_SQL = `
SELECT sv.id, sv.name, sv.type, sv.category, sv.unit, sv.default_price AS defaultPrice, sv.currency_id AS currencyId,
  sv.description, sv.is_active AS isActive, sv.created_at AS createdAt, sv.updated_at AS updatedAt,
  COALESCE(st.cnt, 0) AS salesCount, st.last_date AS lastSaleDate,
  (SELECT COUNT(*) FROM service_materials x WHERE x.service_id = sv.id) AS materialsCount
FROM services sv
LEFT JOIN (SELECT service_id, COUNT(*) AS cnt, MAX(sale_date) AS last_date FROM sales GROUP BY service_id) st ON st.service_id = sv.id`;

type ServiceRow = Omit<ServiceListItem, 'isActive' | 'revenueTotal' | 'monthRevenue'> & { isActive: number };

function mapService<T extends { isActive: unknown }>(row: T): Omit<T, 'isActive'> & { isActive: boolean } {
  return Object.assign({}, row, { isActive: toBool(row.isActive) });
}

/** What each service sold in total and this month, by currency. */
function revenue(db: AppDatabase, serviceId?: number): Map<number, { total: CurrencyAmount[]; month: CurrencyAmount[] }> {
  const t = today();
  const rows = db.all<{ serviceId: number; currencyId: number; total: number; month: number }>(
    `SELECT service_id AS serviceId, currency_id AS currencyId, SUM(total) AS total,
       SUM(CASE WHEN sale_date >= ? AND sale_date <= ? THEN total ELSE 0 END) AS month
     FROM sales ${serviceId ? 'WHERE service_id = ?' : ''} GROUP BY service_id, currency_id`,
    serviceId ? [startOfMonth(t), endOfMonth(t), serviceId] : [startOfMonth(t), endOfMonth(t)],
  );
  const out = new Map<number, { total: CurrencyAmount[]; month: CurrencyAmount[] }>();
  for (const r of sortAmounts(db, rows)) {
    let entry = out.get(r.serviceId);
    if (!entry) out.set(r.serviceId, (entry = { total: [], month: [] }));
    if (r.total) entry.total.push({ currencyId: r.currencyId, amount: r.total });
    if (r.month) entry.month.push({ currencyId: r.currencyId, amount: r.month });
  }
  return out;
}

function mapListItem(row: ServiceRow, totals: Map<number, { total: CurrencyAmount[]; month: CurrencyAmount[] }>): ServiceListItem {
  const r = totals.get(row.id);
  return { ...mapService(row), revenueTotal: r?.total ?? [], monthRevenue: r?.month ?? [] };
}

export function listServices(db: AppDatabase, q: ServiceQuery = {}): ServiceListItem[] {
  const where = new Where();
  if (q.type && q.type !== 'all') where.add('sv.type = ?', q.type);
  if (!q.includeInactive) where.add('sv.is_active = 1');
  where.search(['sv.name', 'sv.category', 'sv.description'], q.search);
  const totals = revenue(db);
  return db
    .all<ServiceRow>(`${SERVICE_SQL} ${where} ORDER BY sv.is_active DESC, sv.name COLLATE NOCASE`, where.params)
    .map((r) => mapListItem(r, totals));
}

export function serviceOptions(db: AppDatabase): ServiceOption[] {
  return db
    .all<Omit<ServiceOption, 'isActive'> & { isActive: number }>(
      `SELECT id, name, type, default_price AS defaultPrice, currency_id AS currencyId, unit, is_active AS isActive
       FROM services ORDER BY is_active DESC, name COLLATE NOCASE`,
    )
    .map(mapService);
}

function readService(db: AppDatabase, id: number): Service {
  const row = requireRow(
    db.get<Omit<Service, 'isActive'> & { isActive: number }>(
      `SELECT id, name, type, category, unit, default_price AS defaultPrice, currency_id AS currencyId, description,
         is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM services WHERE id = ?`,
      [id],
    ),
    msg('This service'),
  );
  return mapService(row);
}

export function serviceMaterials(db: AppDatabase, serviceId: number): ServiceMaterial[] {
  return db.all<ServiceMaterial>(
    `SELECT x.material_id AS materialId, m.name AS materialName, m.unit, x.quantity,
       cp.unit_cost AS currentPrice, cp.currency_id AS currencyId
     FROM service_materials x JOIN materials m ON m.id = x.material_id
     LEFT JOIN material_prices cp ON cp.id = (
       SELECT mp.id FROM material_prices mp WHERE mp.material_id = m.id ORDER BY mp.effective_date DESC, mp.id DESC LIMIT 1)
     WHERE x.service_id = ? ORDER BY m.name COLLATE NOCASE`,
    [serviceId],
  );
}

export function getService(db: AppDatabase, id: number): ServiceDetail {
  const row = requireRow(db.get<ServiceRow>(`${SERVICE_SQL} WHERE sv.id = ?`, [id]), msg('This service'));
  return { ...mapListItem(row, revenue(db, id)), materials: serviceMaterials(db, id) };
}

function validateService(db: AppDatabase, input: ServiceInput) {
  const v = new Validator();
  const name = v.text('name', input.name, { label: 'Service name', required: true, max: 120 });
  const type = v.oneOf<ServiceType>('type', input.type, TYPE_VALUES, msg('Service type'));
  const category = v.text('category', input.category, { label: 'Category', max: 60 });
  const unit = v.text('unit', input.unit, { label: 'Unit', max: 30 });
  // "Sold per" is next to "Usual price" in the form: a number here is a price typed in the wrong box.
  if (unit && /^[\d\s.,'’]+$/.test(unit)) {
    v.fail('unit', tr('Write a word here, for example job, hour or piece. The price goes in “Usual price”.'));
  }
  const defaultPrice = v.money('defaultPrice', input.defaultPrice ?? 0, { label: 'Price' });
  const currencyId = validCurrency(db, v, 'currencyId', input.currencyId);
  const description = v.text('description', input.description, { label: 'Description', max: 2000 });
  const isActive = input.isActive === undefined ? true : input.isActive === true;
  const materials: { materialId: number; quantity: number }[] = [];
  if (type === 'normal' && Array.isArray(input.materials)) {
    const seen = new Set<number>();
    input.materials.forEach((line, i) => {
      const materialId = v.ref(db, `materials.${i}.materialId`, line?.materialId, 'materials', {
        label: 'Material',
        required: true,
      });
      const quantity = v.quantity(`materials.${i}.quantity`, line?.quantity, { label: 'Quantity' });
      if (materialId && seen.has(materialId)) v.fail(`materials.${i}.materialId`, tr('This material is already in the list.'));
      if (materialId) seen.add(materialId);
      if (materialId && quantity > 0) materials.push({ materialId, quantity });
    });
  }
  v.check();
  return { name: name as string, type, category, unit, defaultPrice, currencyId, description, isActive, materials };
}

function checkDuplicateName(db: AppDatabase, name: string, excludeId: number): void {
  const existing = db.get<{ id: number; name: string }>('SELECT id, name FROM services WHERE name_key = ? AND id != ?', [
    normalizeKey(name),
    excludeId,
  ]);
  if (existing) {
    throw new AppError(
      'DUPLICATE',
      tr('A service named "{name}" is already registered.', { name: existing.name }),
      { name: tr('This service already exists.') },
      [{ id: existing.id, label: existing.name }],
    );
  }
}

function saveMaterials(db: AppDatabase, serviceId: number, materials: { materialId: number; quantity: number }[]): void {
  db.run('DELETE FROM service_materials WHERE service_id = ?', [serviceId]);
  for (const m of materials) {
    db.run('INSERT INTO service_materials (service_id, material_id, quantity) VALUES (?, ?, ?)', [
      serviceId,
      m.materialId,
      m.quantity,
    ]);
  }
}

export function createService(db: AppDatabase, input: ServiceInput): Service {
  const s = validateService(db, input);
  checkDuplicateName(db, s.name, -1);
  const now = nowIso();
  const id = db.transaction(() => {
    const newId = db.run(
      `INSERT INTO services (name, name_key, type, category, unit, default_price, currency_id, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.name, normalizeKey(s.name), s.type, s.category, s.unit, s.defaultPrice, s.currencyId, s.description, s.isActive ? 1 : 0, now, now],
    ).lastInsertId;
    saveMaterials(db, newId, s.materials);
    return newId;
  });
  return readService(db, id);
}

export function updateService(db: AppDatabase, id: number, input: ServiceInput): Service {
  const existing = readService(db, id);
  const s = validateService(db, { ...input, currencyId: input.currencyId || existing.currencyId });
  checkDuplicateName(db, s.name, id);
  if (existing.type !== s.type) {
    const sales = Number(db.value('SELECT COUNT(*) FROM sales WHERE service_id = ?', [id]));
    const counts = Number(db.value('SELECT COUNT(*) FROM stock_counts WHERE service_id = ?', [id]));
    if (sales || counts) {
      throw new AppError(
        'CONFLICT',
        tr('The type of "{name}" cannot be changed because it already has records ({count}). Create a new service instead.', {
          name: existing.name,
          count: sales + counts,
        }),
        { type: tr('The type cannot be changed after sales are recorded.') },
      );
    }
  }
  db.transaction(() => {
    db.run(
      `UPDATE services SET name = ?, name_key = ?, type = ?, category = ?, unit = ?, default_price = ?, currency_id = ?, description = ?,
         is_active = ?, updated_at = ? WHERE id = ?`,
      [s.name, normalizeKey(s.name), s.type, s.category, s.unit, s.defaultPrice, s.currencyId, s.description, s.isActive ? 1 : 0, nowIso(), id],
    );
    saveMaterials(db, id, s.type === 'normal' ? s.materials : []);
  });
  return readService(db, id);
}

export function deleteService(db: AppDatabase, id: number): void {
  const service = readService(db, id);
  const sales = Number(db.value('SELECT COUNT(*) FROM sales WHERE service_id = ?', [id]));
  const counts = Number(db.value('SELECT COUNT(*) FROM stock_counts WHERE service_id = ?', [id]));
  if (sales || counts) {
    const parts = [sales ? tr('Sales: {count}', { count: sales }) : '', counts ? tr('Stock counts: {count}', { count: counts }) : ''].filter(Boolean);
    throw new AppError(
      'CONFLICT',
      tr('"{name}" cannot be deleted because it has history ({records}). You can turn off "Still offered" instead, which hides it from new sales.', {
        name: service.name,
        records: parts.join(', '),
      }),
    );
  }
  db.transaction(() => {
    db.run('DELETE FROM services WHERE id = ?', [id]);
  });
}
