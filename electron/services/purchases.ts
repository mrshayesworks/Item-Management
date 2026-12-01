import { PAYMENT_METHOD_VALUES, type PaymentMethod } from '../../shared/constants';
import { formatQty, lineTotal } from '../../shared/money';
import type {
  FirstPurchaseInput,
  Payment,
  Purchase,
  PurchaseDetail,
  PurchaseInput,
  PurchaseList,
  PurchaseListItem,
  PurchaseQuery,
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
import { currentLocale } from '../translate';

export const PURCHASE_SELECT = `
SELECT p.id, p.material_id AS materialId, m.name AS materialName, m.unit AS unit,
  p.supplier_id AS supplierId, c.name AS supplierName, c.company AS supplierCompany, c.phone AS supplierPhone,
  p.service_id AS serviceId, sv.name AS serviceName, sv.type AS serviceType,
  p.order_date AS orderDate, p.quantity, p.unit_cost AS unitCost, p.total, p.paid,
  p.payment_method AS paymentMethod, p.due_date AS dueDate, p.reference, p.notes, p.created_at AS createdAt
FROM purchases_v p
JOIN materials m ON m.id = p.material_id
LEFT JOIN contacts c ON c.id = p.supplier_id
LEFT JOIN services sv ON sv.id = p.service_id`;

type PurchaseRow = Omit<PurchaseListItem, 'balance' | 'status' | 'overdue'>;

export function mapPurchase(row: PurchaseRow, todayDate = today()): PurchaseListItem {
  const balance = Math.max(0, row.total - row.paid);
  return {
    ...row,
    balance,
    status: paymentStatus(row.total, row.paid),
    overdue: isOverdue(balance, row.dueDate, todayDate),
  };
}

export const PAYMENT_COLUMNS = `id, direction, payment_date AS paymentDate, amount, method, sale_id AS saleId,
  purchase_id AS purchaseId, contact_id AS contactId, service_id AS serviceId, category, note, created_at AS createdAt`;

export function listPurchases(db: AppDatabase, q: PurchaseQuery = {}): PurchaseList {
  const where = new Where();
  if (q.from) where.add('p.order_date >= ?', q.from);
  if (q.to) where.add('p.order_date <= ?', q.to);
  if (q.materialId) where.add('p.material_id = ?', q.materialId);
  if (q.supplierId) where.add('p.supplier_id = ?', q.supplierId);
  if (q.serviceId) where.add('p.service_id = ?', q.serviceId);
  where.add(statusCondition('p', q.status));
  where.search(['m.name', 'm.category', 'c.name', 'c.company', 'c.phone', 'sv.name', 'p.reference', 'p.notes'], q.search);

  const from = `FROM purchases_v p JOIN materials m ON m.id = p.material_id
    LEFT JOIN contacts c ON c.id = p.supplier_id LEFT JOIN services sv ON sv.id = p.service_id`;
  const summary = db.get<{ count: number; total: number; paid: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(p.total), 0) AS total, COALESCE(SUM(p.paid), 0) AS paid ${from} ${where}`,
    where.params,
  ) ?? { count: 0, total: 0, paid: 0 };

  const { limit, offset, page, pageSize } = paging(q);
  const t = today();
  const rows = db
    .all<PurchaseRow>(`${PURCHASE_SELECT} ${where} ORDER BY p.order_date DESC, p.id DESC LIMIT ? OFFSET ?`, [
      ...where.params,
      limit,
      offset,
    ])
    .map((r) => mapPurchase(r, t));

  return {
    rows,
    total: summary.count,
    page,
    pageSize,
    summary: { ...summary, balance: Math.max(0, summary.total - summary.paid) },
  };
}

export function readPurchase(db: AppDatabase, id: number): PurchaseListItem {
  return mapPurchase(requireRow(db.get<PurchaseRow>(`${PURCHASE_SELECT} WHERE p.id = ?`, [id]), msg('This material order')));
}

export function getPurchase(db: AppDatabase, id: number): PurchaseDetail {
  const purchase = readPurchase(db, id);
  const payments = db.all<Payment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE purchase_id = ? ORDER BY payment_date, id`,
    [id],
  );
  return { ...purchase, payments };
}

export interface PurchaseFields {
  supplierId: number | null;
  serviceId: number | null;
  orderDate: string;
  quantity: number;
  unitCost: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  dueDate: string | null;
  reference: string | null;
  notes: string | null;
}

/**
 * Validates the order fields (shared by "new order" and "new material + first order").
 * `prefix` is put in front of field names so errors land on the right form fields.
 */
export function validatePurchaseFields(
  db: AppDatabase,
  v: Validator,
  input: Omit<FirstPurchaseInput, 'amountPaid'> & { amountPaid?: number; notes?: string | null },
  opts: { prefix?: string; isCreate: boolean },
): PurchaseFields {
  const p = opts.prefix ?? '';
  const supplierId = v.ref(db, `${p}supplierId`, input.supplierId, 'contacts', { label: 'Seller' });
  const serviceId = v.ref(db, `${p}serviceId`, input.serviceId, 'services', { label: 'Service' });
  const orderDate = v.date(`${p}orderDate`, input.orderDate, { label: 'Order date', required: true }) ?? today();
  const quantity = v.quantity(`${p}quantity`, input.quantity, { label: 'Quantity' });
  const unitCost = v.money(`${p}unitCost`, input.unitCost, { label: 'Price per unit', required: true });
  const total = lineTotal(quantity, unitCost);
  const paymentMethod = v.oneOf<PaymentMethod>(
    `${p}paymentMethod`,
    input.paymentMethod,
    PAYMENT_METHOD_VALUES as PaymentMethod[],
    msg('Payment method'),
  );
  let amountPaid = 0;
  if (opts.isCreate) {
    amountPaid = v.money(`${p}amountPaid`, input.amountPaid ?? 0, { label: 'Amount paid' });
    if (amountPaid > total) v.fail(`${p}amountPaid`, tr('Amount paid cannot be more than the total ({total}).', { total: money(db, total) }));
  }
  const dueDate = v.date(`${p}dueDate`, input.dueDate, { label: 'Pay-by date' });
  if (dueDate && dueDate < orderDate) v.fail(`${p}dueDate`, tr('The pay-by date cannot be before the order date.'));
  const reference = v.text(`${p}reference`, input.reference, { label: 'Invoice / reference no.', max: 60 });
  const notes = v.text(`${p}notes`, input.notes, { label: 'Notes', max: 2000 });
  if (opts.isCreate && amountPaid < total && !supplierId && !v.errors[`${p}supplierId`]) {
    v.fail(`${p}supplierId`, tr('Choose the seller. It is needed when you pay later, so you know whom you owe.'));
  }
  return {
    supplierId,
    serviceId,
    orderDate,
    quantity,
    unitCost,
    total,
    paymentMethod,
    amountPaid,
    dueDate: amountPaid >= total ? null : dueDate,
    reference,
    notes,
  };
}

/** Inserts an order with its price-history entry and the first payment. Call inside a transaction. */
export function insertPurchase(db: AppDatabase, materialId: number, f: PurchaseFields): number {
  const now = nowIso();
  const id = db.run(
    `INSERT INTO purchases (material_id, supplier_id, service_id, order_date, quantity, unit_cost, total, payment_method,
       due_date, reference, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      materialId,
      f.supplierId,
      f.serviceId,
      f.orderDate,
      f.quantity,
      f.unitCost,
      f.total,
      f.paymentMethod,
      f.dueDate,
      f.reference,
      f.notes,
      now,
      now,
    ],
  ).lastInsertId;
  db.run(
    `INSERT INTO material_prices (material_id, effective_date, unit_cost, source, purchase_id, created_at)
     VALUES (?, ?, ?, 'purchase', ?, ?)`,
    [materialId, f.orderDate, f.unitCost, id, now],
  );
  if (f.amountPaid > 0) {
    db.run(
      `INSERT INTO payments (direction, payment_date, amount, method, purchase_id, created_at)
       VALUES ('out', ?, ?, ?, ?, ?)`,
      [f.orderDate, f.amountPaid, f.paymentMethod, id, now],
    );
  }
  // Remember the seller on the material the first time it is ordered.
  if (f.supplierId) {
    db.run('UPDATE materials SET default_supplier_id = ? WHERE id = ? AND default_supplier_id IS NULL', [
      f.supplierId,
      materialId,
    ]);
  }
  return id;
}

function findDuplicatePurchase(db: AppDatabase, materialId: number, f: PurchaseFields, excludeId = -1) {
  return db.get<{ id: number; name: string }>(
    `SELECT p.id, m.name FROM purchases p JOIN materials m ON m.id = p.material_id
     WHERE p.material_id = ? AND p.order_date = ? AND p.quantity = ? AND p.unit_cost = ?
       AND COALESCE(p.supplier_id, 0) = COALESCE(?, 0) AND p.id != ?`,
    [materialId, f.orderDate, f.quantity, f.unitCost, f.supplierId, excludeId],
  );
}

export function createPurchase(db: AppDatabase, input: PurchaseInput): Purchase {
  const v = new Validator();
  const materialId = v.ref(db, 'materialId', input.materialId, 'materials', { label: 'Material', required: true });
  const f = validatePurchaseFields(db, v, input, { isCreate: true });
  v.check();
  if (!input.force) {
    const dup = findDuplicatePurchase(db, materialId as number, f);
    if (dup) {
      throw new AppError(
        'POSSIBLE_DUPLICATE',
        tr('An order of {qty} × "{name}" at the same price, date and seller is already saved. Save it again anyway?', {
          qty: formatQty(f.quantity, currentLocale()),
          name: dup.name,
        }),
        undefined,
        [{ id: dup.id, label: dup.name }],
      );
    }
  }
  const id = db.transaction(() => insertPurchase(db, materialId as number, f));
  return readPurchase(db, id);
}

export function updatePurchase(db: AppDatabase, id: number, input: PurchaseInput): Purchase {
  const existing = readPurchase(db, id);
  const v = new Validator();
  const materialId = v.ref(db, 'materialId', input.materialId, 'materials', { label: 'Material', required: true });
  const f = validatePurchaseFields(db, v, input, { isCreate: false });
  if (v.ok && f.total < existing.paid) {
    v.fail(
      'unitCost',
      tr('Payments of {paid} are already recorded, which is more than the new total ({total}). Delete a payment first.', {
        paid: money(db, existing.paid),
        total: money(db, f.total),
      }),
    );
  }
  if (v.ok && f.total - existing.paid > 0 && !f.supplierId) {
    v.fail('supplierId', tr('Choose the seller. It is needed while part of this order is unpaid.'));
  }
  v.check();
  const now = nowIso();
  db.transaction(() => {
    db.run(
      `UPDATE purchases SET material_id = ?, supplier_id = ?, service_id = ?, order_date = ?, quantity = ?, unit_cost = ?,
         total = ?, payment_method = ?, due_date = ?, reference = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        materialId,
        f.supplierId,
        f.serviceId,
        f.orderDate,
        f.quantity,
        f.unitCost,
        f.total,
        f.paymentMethod,
        f.total - existing.paid > 0 ? f.dueDate : null,
        f.reference,
        f.notes,
        now,
        id,
      ],
    );
    const updated = db.run(
      'UPDATE material_prices SET material_id = ?, effective_date = ?, unit_cost = ? WHERE purchase_id = ?',
      [materialId, f.orderDate, f.unitCost, id],
    );
    if (updated.changes === 0) {
      db.run(
        `INSERT INTO material_prices (material_id, effective_date, unit_cost, source, purchase_id, created_at)
         VALUES (?, ?, ?, 'purchase', ?, ?)`,
        [materialId, f.orderDate, f.unitCost, id, now],
      );
    }
  });
  return readPurchase(db, id);
}

export function deletePurchase(db: AppDatabase, id: number): void {
  readPurchase(db, id);
  db.transaction(() => {
    db.run('DELETE FROM purchases WHERE id = ?', [id]);
  });
}
