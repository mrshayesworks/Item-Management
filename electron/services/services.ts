import { SERVICE_TYPES, type ServiceType } from '../../shared/constants';
import { endOfMonth, startOfMonth } from '../../shared/dates';
import type {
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

const TYPE_VALUES = SERVICE_TYPES.map((t) => t.value);

const SERVICE_SQL = `
SELECT sv.id, sv.name, sv.type, sv.category, sv.unit, sv.default_price AS defaultPrice, sv.description,
  sv.is_active AS isActive, sv.created_at AS createdAt, sv.updated_at AS updatedAt,
  COALESCE(st.cnt, 0) AS salesCount, COALESCE(st.total, 0) AS revenueTotal, st.last_date AS lastSaleDate,
  COALESCE((SELECT SUM(s2.total) FROM sales s2 WHERE s2.service_id = sv.id AND s2.sale_date >= ? AND s2.sale_date <= ?), 0) AS monthRevenue,
  (SELECT COUNT(*) FROM service_materials x WHERE x.service_id = sv.id) AS materialsCount
FROM services sv
LEFT JOIN (
  SELECT service_id, COUNT(*) AS cnt, SUM(total) AS total, MAX(sale_date) AS last_date FROM sales GROUP BY service_id
) st ON st.service_id = sv.id`;

type ServiceRow = Omit<ServiceListItem, 'isActive'> & { isActive: number };

function mapService<T extends { isActive: unknown }>(row: T): Omit<T, 'isActive'> & { isActive: boolean } {
  return Object.assign({}, row, { isActive: toBool(row.isActive) });
}

function monthParams(): [string, string] {
  const t = today();
  return [startOfMonth(t), endOfMonth(t)];
}

export function listServices(db: AppDatabase, q: ServiceQuery = {}): ServiceListItem[] {
  const where = new Where();
  if (q.type && q.type !== 'all') where.add('sv.type = ?', q.type);
  if (!q.includeInactive) where.add('sv.is_active = 1');
  where.search(['sv.name', 'sv.category', 'sv.description'], q.search);
  return db
    .all<ServiceRow>(`${SERVICE_SQL} ${where} ORDER BY sv.is_active DESC, sv.name COLLATE NOCASE`, [
      ...monthParams(),
      ...where.params,
    ])
    .map(mapService);
}

export function serviceOptions(db: AppDatabase): ServiceOption[] {
  return db
    .all<Omit<ServiceOption, 'isActive'> & { isActive: number }>(
      `SELECT id, name, type, default_price AS defaultPrice, unit, is_active AS isActive
       FROM services ORDER BY is_active DESC, name COLLATE NOCASE`,
    )
    .map(mapService);
}

function readService(db: AppDatabase, id: number): Service {
  const row = requireRow(
    db.get<Omit<Service, 'isActive'> & { isActive: number }>(
      `SELECT id, name, type, category, unit, default_price AS defaultPrice, description, is_active AS isActive,
         created_at AS createdAt, updated_at AS updatedAt FROM services WHERE id = ?`,
      [id],
    ),
    msg('This service'),
  );
  return mapService(row);
}

export function serviceMaterials(db: AppDatabase, serviceId: number): ServiceMaterial[] {
  return db.all<ServiceMaterial>(
    `SELECT x.material_id AS materialId, m.name AS materialName, m.unit, x.quantity,
       (SELECT mp.unit_cost FROM material_prices mp WHERE mp.material_id = m.id
         ORDER BY mp.effective_date DESC, mp.id DESC LIMIT 1) AS currentPrice
     FROM service_materials x JOIN materials m ON m.id = x.material_id
     WHERE x.service_id = ? ORDER BY m.name COLLATE NOCASE`,
    [serviceId],
  );
}

export function getService(db: AppDatabase, id: number): ServiceDetail {
  const row = requireRow(db.get<ServiceRow>(`${SERVICE_SQL} WHERE sv.id = ?`, [...monthParams(), id]), msg('This service'));
  return { ...mapService(row), materials: serviceMaterials(db, id) };
}

function validateService(db: AppDatabase, input: ServiceInput) {
  const v = new Validator();
  const name = v.text('name', input.name, { label: 'Service name', required: true, max: 120 });
  const type = v.oneOf<ServiceType>('type', input.type, TYPE_VALUES, msg('Service type'));
  const category = v.text('category', input.category, { label: 'Category', max: 60 });
  const unit = v.text('unit', input.unit, { label: 'Unit', max: 30 });
  const defaultPrice = v.money('defaultPrice', input.defaultPrice ?? 0, { label: 'Price' });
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
  return { name: name as string, type, category, unit, defaultPrice, description, isActive, materials };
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
      `INSERT INTO services (name, name_key, type, category, unit, default_price, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.name, normalizeKey(s.name), s.type, s.category, s.unit, s.defaultPrice, s.description, s.isActive ? 1 : 0, now, now],
    ).lastInsertId;
    saveMaterials(db, newId, s.materials);
    return newId;
  });
  return readService(db, id);
}

export function updateService(db: AppDatabase, id: number, input: ServiceInput): Service {
  const existing = readService(db, id);
  const s = validateService(db, input);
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
      `UPDATE services SET name = ?, name_key = ?, type = ?, category = ?, unit = ?, default_price = ?, description = ?,
         is_active = ?, updated_at = ? WHERE id = ?`,
      [s.name, normalizeKey(s.name), s.type, s.category, s.unit, s.defaultPrice, s.description, s.isActive ? 1 : 0, nowIso(), id],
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
