import { PAYMENT_METHOD_VALUES, type PaymentMethod, type ServiceType } from '../../shared/constants';
import { lineTotal } from '../../shared/money';
import type {
  Payment,
  Sale,
  SaleDescriptionHint,
  SaleDetail,
  SaleInput,
  SaleList,
  SaleListItem,
  SaleMaterialLine,
  SaleQuery,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import {
  AppError,
  Validator,
  Where,
  isOverdue,
  money,
  msg,
  nowIso,
  paging,
  paymentStatus,
  requireRow,
  statusCondition,
  today,
  tr,
} from './common';
import { PAYMENT_COLUMNS } from './purchases';

export const SALE_SELECT = `
SELECT s.id, s.service_id AS serviceId, sv.name AS serviceName, sv.type AS serviceType, s.sale_date AS saleDate,
  s.buyer_id AS buyerId, b.name AS buyerName, b.company AS buyerCompany, b.phone AS buyerPhone,
  s.seller_id AS sellerId, se.name AS sellerName, se.company AS sellerCompany,
  s.description, s.quantity, s.unit_price AS unitPrice, s.discount, s.total, s.material_cost AS materialCost, s.paid,
  s.payment_method AS paymentMethod, s.due_date AS dueDate, s.reference, s.notes, s.created_at AS createdAt
FROM sales_v s
JOIN services sv ON sv.id = s.service_id
LEFT JOIN contacts b ON b.id = s.buyer_id
LEFT JOIN contacts se ON se.id = s.seller_id`;

type SaleRow = Omit<SaleListItem, 'balance' | 'status' | 'overdue' | 'profit'>;

export function mapSale(row: SaleRow, todayDate = today()): SaleListItem {
  const balance = Math.max(0, row.total - row.paid);
  return {
    ...row,
    // Per-sale profit is only meaningful for normal services (restaurant costs are analysed per period).
    profit: row.serviceType === 'normal' ? row.total - row.materialCost : 0,
    balance,
    status: paymentStatus(row.total, row.paid),
    overdue: isOverdue(balance, row.dueDate, todayDate),
  };
}

export function listSales(db: AppDatabase, q: SaleQuery = {}): SaleList {
  const where = new Where();
  if (q.from) where.add('s.sale_date >= ?', q.from);
  if (q.to) where.add('s.sale_date <= ?', q.to);
  if (q.serviceId) where.add('s.service_id = ?', q.serviceId);
  if (q.serviceType && q.serviceType !== 'all') where.add('sv.type = ?', q.serviceType);
  if (q.buyerId) where.add('s.buyer_id = ?', q.buyerId);
  if (q.contactId) where.add('(s.buyer_id = ? OR s.seller_id = ?)', q.contactId, q.contactId);
  where.add(statusCondition('s', q.status));
  where.search(['sv.name', 's.description', 'b.name', 'b.company', 'b.phone', 'se.name', 's.reference', 's.notes'], q.search);

  const from = `FROM sales_v s JOIN services sv ON sv.id = s.service_id
    LEFT JOIN contacts b ON b.id = s.buyer_id LEFT JOIN contacts se ON se.id = s.seller_id`;
  const summary = db.get<{ count: number; total: number; paid: number; materialCost: number; normalTotal: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(s.total), 0) AS total, COALESCE(SUM(s.paid), 0) AS paid,
       COALESCE(SUM(CASE WHEN sv.type = 'normal' THEN s.material_cost ELSE 0 END), 0) AS materialCost,
       COALESCE(SUM(CASE WHEN sv.type = 'normal' THEN s.total ELSE 0 END), 0) AS normalTotal
     ${from} ${where}`,
    where.params,
  ) ?? { count: 0, total: 0, paid: 0, materialCost: 0, normalTotal: 0 };

  const { limit, offset, page, pageSize } = paging(q);
  const t = today();
  const rows = db
    .all<SaleRow>(`${SALE_SELECT} ${where} ORDER BY s.sale_date DESC, s.id DESC LIMIT ? OFFSET ?`, [
      ...where.params,
      limit,
      offset,
    ])
    .map((r) => mapSale(r, t));

  return {
    rows,
    total: summary.count,
    page,
    pageSize,
    summary: {
      count: summary.count,
      total: summary.total,
      paid: summary.paid,
      balance: Math.max(0, summary.total - summary.paid),
      materialCost: summary.materialCost,
      profit: summary.normalTotal - summary.materialCost,
    },
  };
}

export function readSale(db: AppDatabase, id: number): SaleListItem {
  return mapSale(requireRow(db.get<SaleRow>(`${SALE_SELECT} WHERE s.id = ?`, [id]), msg('This sale')));
}

export function getSale(db: AppDatabase, id: number): SaleDetail {
  const sale = readSale(db, id);
  const materials = db.all<SaleMaterialLine>(
    `SELECT sm.id, sm.material_id AS materialId, m.name AS materialName, m.unit, sm.quantity, sm.unit_cost AS unitCost,
       sm.total_cost AS totalCost
     FROM sale_materials sm JOIN materials m ON m.id = sm.material_id WHERE sm.sale_id = ? ORDER BY sm.id`,
    [id],
  );
  const payments = db.all<Payment>(`SELECT ${PAYMENT_COLUMNS} FROM payments WHERE sale_id = ? ORDER BY payment_date, id`, [id]);
  return { ...sale, materials, payments };
}

export function saleDescriptions(db: AppDatabase, serviceId: number): SaleDescriptionHint[] {
  return db
    .all<SaleDescriptionHint & { lastId: number }>(
      `SELECT description, unit_price AS unitPrice, COUNT(*) AS count, MAX(id) AS lastId
       FROM sales WHERE service_id = ? AND description IS NOT NULL AND description != ''
       GROUP BY ulower(description) ORDER BY count DESC, lastId DESC LIMIT 100`,
      [serviceId],
    )
    .map(({ description, unitPrice, count }) => ({ description, unitPrice, count }));
}

interface SaleFields {
  serviceId: number;
  serviceType: ServiceType;
  saleDate: string;
  buyerId: number | null;
  sellerId: number | null;
  description: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  dueDate: string | null;
  reference: string | null;
  notes: string | null;
  materials: { materialId: number; quantity: number; unitCost: number; totalCost: number }[];
  materialCost: number;
}

function validateSale(db: AppDatabase, v: Validator, input: SaleInput, isCreate: boolean): SaleFields {
  const serviceId = v.ref(db, 'serviceId', input.serviceId, 'services', { label: 'Service', required: true });
  const serviceType = (serviceId
    ? db.value<string>('SELECT type FROM services WHERE id = ?', [serviceId])
    : 'normal') as ServiceType;
  const saleDate = v.date('saleDate', input.saleDate, { label: 'Date', required: true }) ?? today();
  const buyerId = v.ref(db, 'buyerId', input.buyerId, 'contacts', { label: 'Buyer' });
  const sellerId = v.ref(db, 'sellerId', input.sellerId, 'contacts', { label: 'Seller / provider' });
  const description = v.text('description', input.description, { label: 'Description', max: 200 });
  const quantity = v.quantity('quantity', input.quantity, { label: 'Quantity' });
  const unitPrice = v.money('unitPrice', input.unitPrice, { label: 'Price', required: true });
  const gross = lineTotal(quantity, unitPrice);
  const discount = v.money('discount', input.discount ?? 0, { label: 'Discount' });
  if (discount > gross) v.fail('discount', tr('The discount cannot be more than the price.'));
  const total = Math.max(0, gross - discount);
  const paymentMethod = v.oneOf<PaymentMethod>(
    'paymentMethod',
    input.paymentMethod,
    PAYMENT_METHOD_VALUES as PaymentMethod[],
    msg('Payment method'),
  );
  let amountPaid = 0;
  if (isCreate) {
    amountPaid = v.money('amountPaid', input.amountPaid ?? 0, { label: 'Amount received' });
    if (amountPaid > total) v.fail('amountPaid', tr('Amount received cannot be more than the total ({total}).', { total: money(db, total) }));
  }
  const dueDate = v.date('dueDate', input.dueDate, { label: 'Pay-by date' });
  if (dueDate && dueDate < saleDate) v.fail('dueDate', tr('The pay-by date cannot be before the sale date.'));
  const reference = v.text('reference', input.reference, { label: 'Receipt / reference no.', max: 60 });
  const notes = v.text('notes', input.notes, { label: 'Notes', max: 2000 });

  // Materials are tracked per sale only for normal services.
  const materials: SaleFields['materials'] = [];
  if (serviceType === 'normal' && Array.isArray(input.materials)) {
    const seen = new Set<number>();
    input.materials.forEach((line, i) => {
      const materialId = v.ref(db, `materials.${i}.materialId`, line?.materialId, 'materials', {
        label: 'Material',
        required: true,
      });
      const qty = v.quantity(`materials.${i}.quantity`, line?.quantity, { label: 'Quantity' });
      const unitCost = v.money(`materials.${i}.unitCost`, line?.unitCost ?? 0, { label: 'Cost per unit' });
      if (materialId && seen.has(materialId)) v.fail(`materials.${i}.materialId`, tr('This material is already in the list.'));
      if (materialId) seen.add(materialId);
      if (materialId && qty > 0) materials.push({ materialId, quantity: qty, unitCost, totalCost: lineTotal(qty, unitCost) });
    });
  }
  const materialCost = materials.reduce((sum, m) => sum + m.totalCost, 0);

  if (isCreate && amountPaid < total && !buyerId && !v.errors.buyerId) {
    v.fail('buyerId', tr('Choose the buyer. It is needed when the customer pays later, so you know who owes you.'));
  }
  return {
    serviceId: serviceId as number,
    serviceType,
    saleDate,
    buyerId,
    sellerId,
    description,
    quantity,
    unitPrice,
    discount,
    total,
    paymentMethod,
    amountPaid,
    dueDate,
    reference,
    notes,
    materials,
    materialCost,
  };
}

function insertMaterials(db: AppDatabase, saleId: number, f: SaleFields): void {
  for (const m of f.materials) {
    db.run('INSERT INTO sale_materials (sale_id, material_id, quantity, unit_cost, total_cost) VALUES (?, ?, ?, ?, ?)', [
      saleId,
      m.materialId,
      m.quantity,
      m.unitCost,
      m.totalCost,
    ]);
  }
}

export function createSale(db: AppDatabase, input: SaleInput): Sale {
  const v = new Validator();
  const f = validateSale(db, v, input, true);
  v.check();
  if (!input.force && f.serviceType === 'normal') {
    const dup = db.get<{ id: number }>(
      `SELECT id FROM sales WHERE service_id = ? AND sale_date = ? AND COALESCE(buyer_id, 0) = COALESCE(?, 0)
         AND total = ? AND COALESCE(description, '') = COALESCE(?, '')`,
      [f.serviceId, f.saleDate, f.buyerId, f.total, f.description],
    );
    if (dup) {
      throw new AppError(
        'POSSIBLE_DUPLICATE',
        tr('A sale of this service with the same date, buyer and amount is already saved. Save it again anyway?'),
        undefined,
        [{ id: dup.id, label: tr('Sale #{id}', { id: dup.id }) }],
      );
    }
  }
  const now = nowIso();
  const id = db.transaction(() => {
    const saleId = db.run(
      `INSERT INTO sales (service_id, sale_date, buyer_id, seller_id, description, quantity, unit_price, discount, total,
         material_cost, payment_method, due_date, reference, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        f.serviceId,
        f.saleDate,
        f.buyerId,
        f.sellerId,
        f.description,
        f.quantity,
        f.unitPrice,
        f.discount,
        f.total,
        f.materialCost,
        f.paymentMethod,
        f.amountPaid >= f.total ? null : f.dueDate,
        f.reference,
        f.notes,
        now,
        now,
      ],
    ).lastInsertId;
    insertMaterials(db, saleId, f);
    if (f.amountPaid > 0) {
      db.run(
        `INSERT INTO payments (direction, payment_date, amount, method, sale_id, created_at) VALUES ('in', ?, ?, ?, ?, ?)`,
        [f.saleDate, f.amountPaid, f.paymentMethod, saleId, now],
      );
    }
    return saleId;
  });
  return readSale(db, id);
}

export function updateSale(db: AppDatabase, id: number, input: SaleInput): Sale {
  const existing = readSale(db, id);
  const v = new Validator();
  const f = validateSale(db, v, input, false);
  if (v.ok && f.total < existing.paid) {
    v.fail(
      'unitPrice',
      tr('Payments of {paid} are already recorded, which is more than the new total ({total}). Delete a payment first.', {
        paid: money(db, existing.paid),
        total: money(db, f.total),
      }),
    );
  }
  if (v.ok && f.total - existing.paid > 0 && !f.buyerId) {
    v.fail('buyerId', tr('Choose the buyer. It is needed while part of this sale is unpaid.'));
  }
  v.check();
  db.transaction(() => {
    db.run(
      `UPDATE sales SET service_id = ?, sale_date = ?, buyer_id = ?, seller_id = ?, description = ?, quantity = ?, unit_price = ?,
         discount = ?, total = ?, material_cost = ?, payment_method = ?, due_date = ?, reference = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        f.serviceId,
        f.saleDate,
        f.buyerId,
        f.sellerId,
        f.description,
        f.quantity,
        f.unitPrice,
        f.discount,
        f.total,
        f.materialCost,
        f.paymentMethod,
        f.total - existing.paid > 0 ? f.dueDate : null,
        f.reference,
        f.notes,
        nowIso(),
        id,
      ],
    );
    db.run('DELETE FROM sale_materials WHERE sale_id = ?', [id]);
    insertMaterials(db, id, f);
  });
  return readSale(db, id);
}

export function deleteSale(db: AppDatabase, id: number): void {
  readSale(db, id);
  db.transaction(() => {
    db.run('DELETE FROM sales WHERE id = ?', [id]);
  });
}
