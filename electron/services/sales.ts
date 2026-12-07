import { PAYMENT_METHOD_VALUES, type PaymentMethod, type ServiceType } from '../../shared/constants';
import { convertAmount, formatQty, lineTotal, roundQty } from '../../shared/money';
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
  msg,
  notFound,
  nowIso,
  paging,
  paymentStatus,
  requireRow,
  statusCondition,
  today,
  tr,
} from './common';
import { currentLocale } from '../translate';
import { currencyRate, defaultCurrencyId, inMain, moneyIn, validCurrency, validRate } from './currencies';
import { stockOf } from './inventory';
import { priceAt } from './materials';
import { PAYMENT_COLUMNS, insertPurchase, materialCurrency, validatePurchaseFields, type PurchaseFields } from './purchases';

export const SALE_SELECT = `
SELECT s.id, s.service_id AS serviceId, sv.name AS serviceName, sv.type AS serviceType, s.sale_date AS saleDate,
  s.buyer_id AS buyerId, b.name AS buyerName, b.company AS buyerCompany, b.phone AS buyerPhone,
  s.seller_id AS sellerId, se.name AS sellerName, se.company AS sellerCompany,
  s.description, s.quantity, s.unit_price AS unitPrice, s.discount, s.total, s.material_cost AS materialCost, s.paid,
  s.currency_id AS currencyId, s.rate, s.payment_method AS paymentMethod, s.due_date AS dueDate, s.reference, s.notes, s.created_at AS createdAt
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

export function mapSales(rows: SaleRow[]): SaleListItem[] {
  const t = today();
  return rows.map((r) => mapSale(r, t));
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
  // Totals in the main currency, each sale at its own rate. Material cost and profit: normal services only.
  const normal = (amount: string) => `COALESCE(SUM(CASE WHEN sv.type = 'normal' THEN ${inMain(amount, 's.rate')} ELSE 0 END), 0)`;
  const summary = db.get<SaleList['summary']>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(${inMain('s.total', 's.rate')}), 0) AS total,
       COALESCE(SUM(${inMain('s.paid', 's.rate')}), 0) AS paid,
       COALESCE(SUM(${inMain('MAX(s.total - s.paid, 0)', 's.rate')}), 0) AS balance,
       ${normal('s.material_cost')} AS materialCost, ${normal('s.total - s.material_cost')} AS profit
     ${from} ${where}`,
    where.params,
  ) ?? { count: 0, total: 0, paid: 0, balance: 0, materialCost: 0, profit: 0 };

  const { limit, offset, page, pageSize } = paging(q);
  const rows = mapSales(
    db.all<SaleRow>(`${SALE_SELECT} ${where} ORDER BY s.sale_date DESC, s.id DESC LIMIT ? OFFSET ?`, [...where.params, limit, offset]),
  );
  return { rows, total: summary.count, page, pageSize, summary };
}

export function readSale(db: AppDatabase, id: number): SaleListItem {
  return mapSale(requireRow(db.get<SaleRow>(`${SALE_SELECT} WHERE s.id = ?`, [id]), msg('This sale')));
}

export function getSale(db: AppDatabase, id: number): SaleDetail {
  const sale = readSale(db, id);
  const materials = db.all<SaleMaterialLine>(
    `SELECT sm.id, sm.material_id AS materialId, m.name AS materialName, m.unit, sm.quantity, sm.unit_cost AS unitCost,
       sm.total_cost AS totalCost, sm.currency_id AS currencyId, sm.rate
     FROM sale_materials sm JOIN materials m ON m.id = sm.material_id WHERE sm.sale_id = ? ORDER BY sm.id`,
    [id],
  );
  const payments = db.all<Payment>(`SELECT ${PAYMENT_COLUMNS} FROM payments WHERE sale_id = ? ORDER BY payment_date, id`, [id]);
  return { ...sale, materials, payments };
}

export function saleDescriptions(db: AppDatabase, serviceId: number): SaleDescriptionHint[] {
  return db
    .all<SaleDescriptionHint & { lastId: number }>(
      `SELECT description, unit_price AS unitPrice, currency_id AS currencyId, COUNT(*) AS count, MAX(id) AS lastId
       FROM sales WHERE service_id = ? AND description IS NOT NULL AND description != ''
       GROUP BY ulower(description) ORDER BY count DESC, lastId DESC LIMIT 100`,
      [serviceId],
    )
    .map(({ description, unitPrice, currencyId, count }) => ({ description, unitPrice, currencyId, count }));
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
  /** The currency of the price, discount, total and payments. */
  currencyId: number;
  /** The exchange rate of the sale (1 in the main currency). */
  rate: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  dueDate: string | null;
  reference: string | null;
  notes: string | null;
  /**
   * `index` is the position of the line in the input, for the field errors. Each cost is in the currency the
   * material was bought in, which can be another one than the sale's, with the rate of that currency.
   */
  materials: {
    index: number;
    materialId: number;
    quantity: number;
    unitCost: number;
    totalCost: number;
    currencyId: number;
    rate: number;
    followPrice: boolean;
  }[];
  /** The cost of the materials in the currency of the sale (the other currencies converted). */
  materialCost: number;
}

/** What a sale had before a change: its currency and rate, and the rate of each material line. */
interface SaleBefore {
  currencyId: number;
  rate: number | null;
  /** By "materialId:currencyId". */
  lineRates: Map<string, number | null>;
}

/** The cost of the lines in the currency of the sale: lines bought in another currency are converted. */
function costInSaleCurrency(f: Pick<SaleFields, 'materials' | 'currencyId' | 'rate'>): number {
  return f.materials.reduce((sum, m) => sum + (m.currencyId === f.currencyId ? m.totalCost : convertAmount(m.totalCost, m.rate, f.rate)), 0);
}

/**
 * The rate of a material line: the sale's for a line in its currency, 1 in the main currency; otherwise the rate
 * the line already had (an edited sale keeps its costs), else the rate of the currency. null: no rate yet.
 */
function lineRate(db: AppDatabase, f: Pick<SaleFields, 'currencyId' | 'rate'>, currencyId: number, materialId: number, before?: SaleBefore): number | null {
  if (currencyId === f.currencyId) return f.rate;
  if (currencyId === defaultCurrencyId(db)) return 1;
  return before?.lineRates.get(`${materialId}:${currencyId}`) || currencyRate(db, currencyId);
}

function validateSale(db: AppDatabase, v: Validator, input: SaleInput, isCreate: boolean, before?: SaleBefore): SaleFields {
  const serviceId = v.ref(db, 'serviceId', input.serviceId, 'services', { label: 'Service', required: true });
  const serviceType = (serviceId
    ? db.value<string>('SELECT type FROM services WHERE id = ?', [serviceId])
    : 'normal') as ServiceType;
  const saleDate = v.date('saleDate', input.saleDate, { label: 'Date', required: true }) ?? today();
  // The currency of the sale (amounts are typed in it): by default the one of the service.
  const serviceCurrency = serviceId ? db.value<number>('SELECT currency_id FROM services WHERE id = ?', [serviceId]) : null;
  const currencyId = validCurrency(db, v, 'currencyId', input.currencyId, serviceCurrency);
  const rate = validRate(db, v, 'rate', input.rate, currencyId, before?.currencyId === currencyId ? before.rate : null);
  const show = (cents: number) => moneyIn(db, currencyId, cents);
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
    if (amountPaid > total) v.fail('amountPaid', tr('Amount received cannot be more than the total ({total}).', { total: show(total) }));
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
      // The cost is in the currency the material was bought in (its price on the sale date).
      const lineCurrency = validCurrency(
        db,
        v,
        `materials.${i}.currencyId`,
        line?.currencyId,
        materialId ? priceAt(db, materialId, saleDate)?.currencyId ?? currencyId : currencyId,
      );
      if (materialId && seen.has(materialId)) v.fail(`materials.${i}.materialId`, tr('This material is already in the list.'));
      if (materialId) seen.add(materialId);
      if (materialId && qty > 0) {
        const r = lineRate(db, { currencyId, rate }, lineCurrency, materialId, before);
        if (!r) {
          const code = db.value<string>('SELECT code FROM currencies WHERE id = ?', [lineCurrency]) ?? '';
          v.fail(`materials.${i}.unitCost`, tr('Set the exchange rate of {code} first.', { code }));
        }
        materials.push({
          index: i,
          materialId,
          quantity: qty,
          unitCost,
          totalCost: lineTotal(qty, unitCost),
          currencyId: lineCurrency,
          rate: r ?? 1,
          followPrice: line?.followPrice === true,
        });
      }
    });
  }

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
    currencyId,
    rate,
    paymentMethod,
    amountPaid,
    dueDate,
    reference,
    notes,
    materials,
    materialCost: costInSaleCurrency({ materials, currencyId, rate }),
  };
}

/** An order recorded together with the sale, for a material that is missing in stock. */
type RestockPlan =
  | { kind: 'add'; materialId: number; purchaseId: number; quantity: number; supplierId: number | null }
  | { kind: 'new'; materialId: number; fields: PurchaseFields };

/** Validates the orders sent with the sale (errors go to the fields "restock.<i>.<field>"). */
function validateRestock(db: AppDatabase, v: Validator, input: SaleInput, f: SaleFields): RestockPlan[] {
  const plans: RestockPlan[] = [];
  if (f.serviceType !== 'normal' || !Array.isArray(input.restock)) return plans;
  const seen = new Set<number>();
  input.restock.forEach((r, i) => {
    const p = `restock.${i}.`;
    const materialId = Number(r?.materialId);
    if (!f.materials.some((m) => m.materialId === materialId) || seen.has(materialId)) {
      v.fail(`${p}materialId`, tr('This material is not used in the sale.'));
      return;
    }
    seen.add(materialId);
    if (r.addToPurchaseId) {
      // Add to an existing order, at its price: what was paid stays paid, the rest is owed to the seller.
      const quantity = v.quantity(`${p}quantity`, r.quantity, { label: 'Quantity' });
      const order = db.get<{ materialId: number; supplierId: number | null; quantity: number; unitCost: number; paid: number }>(
        `SELECT material_id AS materialId, supplier_id AS supplierId, quantity, unit_cost AS unitCost, paid
         FROM purchases_v WHERE id = ?`,
        [r.addToPurchaseId],
      );
      if (!order || order.materialId !== materialId) {
        v.fail(`${p}addToPurchaseId`, notFound(msg('This material order')).message);
        return;
      }
      const supplierId = order.supplierId ?? v.ref(db, `${p}supplierId`, r.supplierId, 'contacts', { label: 'Seller' });
      const total = lineTotal(roundQty(order.quantity + quantity), order.unitCost);
      if (total > order.paid && !supplierId && !v.errors[`${p}supplierId`]) {
        v.fail(`${p}supplierId`, tr('Choose the seller. It is needed while part of this order is unpaid.'));
      }
      plans.push({ kind: 'add', materialId, purchaseId: r.addToPurchaseId, quantity, supplierId });
    } else {
      const fields = validatePurchaseFields(
        db,
        v,
        {
          supplierId: r.supplierId ?? null,
          serviceId: db.value<number>('SELECT default_service_id FROM materials WHERE id = ?', [materialId]),
          orderDate: r.orderDate ?? f.saleDate,
          quantity: r.quantity,
          unitCost: r.unitCost as number,
          currencyId: r.currencyId ?? materialCurrency(db, materialId),
          rate: r.rate ?? null,
          paymentMethod: r.paymentMethod as PaymentMethod,
          amountPaid: r.amountPaid ?? 0,
          dueDate: r.dueDate ?? null,
        },
        { prefix: p, isCreate: true, materialId },
      );
      plans.push({ kind: 'new', materialId, fields });
    }
  });
  return plans;
}

/** How much the orders sent with the sale add to the stock, by material. */
function restockedQty(plans: RestockPlan[]): Map<number, number> {
  const added = new Map<number, number>();
  for (const plan of plans) {
    const qty = plan.kind === 'add' ? plan.quantity : plan.fields.quantity;
    added.set(plan.materialId, (added.get(plan.materialId) ?? 0) + qty);
  }
  return added;
}

/** Saves the orders sent with the sale. Call inside the sale's transaction. */
function applyRestock(db: AppDatabase, plans: RestockPlan[]): void {
  const now = nowIso();
  for (const plan of plans) {
    if (plan.kind === 'new') {
      insertPurchase(db, plan.materialId, plan.fields);
      continue;
    }
    const order = db.get<{ quantity: number; unitCost: number }>('SELECT quantity, unit_cost AS unitCost FROM purchases WHERE id = ?', [
      plan.purchaseId,
    ]);
    if (!order) continue;
    const quantity = roundQty(order.quantity + plan.quantity);
    db.run('UPDATE purchases SET quantity = ?, total = ?, supplier_id = COALESCE(supplier_id, ?), updated_at = ? WHERE id = ?', [
      quantity,
      lineTotal(quantity, order.unitCost),
      plan.supplierId,
      now,
      plan.purchaseId,
    ]);
    if (plan.supplierId) {
      db.run('UPDATE materials SET default_supplier_id = ? WHERE id = ? AND default_supplier_id IS NULL', [plan.supplierId, plan.materialId]);
    }
  }
}

/**
 * A new order on or before the sale date can change the material's price on that date: the lines whose
 * cost follows the price take the new price (and the rate of that order). Call after applyRestock, inside the
 * transaction.
 */
function followNewPrices(db: AppDatabase, f: SaleFields, plans: RestockPlan[]): void {
  const orders = new Map(plans.flatMap((p) => (p.kind === 'new' ? [[p.materialId, p.fields] as const] : [])));
  if (!orders.size) return;
  for (const m of f.materials) {
    const order = orders.get(m.materialId);
    if (!m.followPrice || !order) continue;
    const price = priceAt(db, m.materialId, f.saleDate);
    if (!price) continue;
    m.unitCost = price.unitCost;
    m.currencyId = price.currencyId;
    m.totalCost = lineTotal(m.quantity, m.unitCost);
    m.rate =
      m.currencyId === f.currencyId ? f.rate : m.currencyId === order.currencyId ? order.rate : (lineRate(db, f, m.currencyId, m.materialId) ?? m.rate);
  }
  f.materialCost = costInSaleCurrency(f);
}

/**
 * A sale cannot use more of a material than the estimated stock. When a sale is edited, only what it
 * uses more than before is checked, so an old sale can always be corrected.
 * `previous`: what the sale used before the change; `added`: what the orders sent with the sale add.
 */
function checkStock(db: AppDatabase, f: SaleFields, previous = new Map<number, number>(), added = new Map<number, number>()): void {
  const more = f.materials.filter((m) => roundQty(m.quantity - (previous.get(m.materialId) ?? 0)) > 0);
  if (!more.length) return;
  const stock = stockOf(db, more.map((m) => m.materialId));
  const fields: Record<string, string> = {};
  const short: { name: string; qty: string }[] = [];
  for (const m of more) {
    const s = stock.get(m.materialId);
    if (!s) continue;
    // What this sale may use: the stock, plus what the sale already used before the change and what is bought with it.
    const available = roundQty(s.stock + (previous.get(m.materialId) ?? 0) + (added.get(m.materialId) ?? 0));
    if (roundQty(m.quantity - available) <= 0) continue;
    const qty = `${formatQty(available, currentLocale())} ${s.unit}`;
    fields[`materials.${m.index}.quantity`] = tr('Not enough in stock: {qty}', { qty });
    short.push({ name: s.name, qty });
  }
  if (!short.length) return;
  throw new AppError(
    'NOT_ENOUGH_STOCK',
    short.length === 1
      ? tr('Not enough “{name}” in stock: {qty}. Record the material order first, or lower the quantity.', short[0])
      : tr('Not enough in stock: {names}. Record the material orders first, or lower the quantities.', {
          names: short.map((x) => x.name).join(', '),
        }),
    fields,
  );
}

function insertMaterials(db: AppDatabase, saleId: number, f: SaleFields): void {
  for (const m of f.materials) {
    db.run(
      'INSERT INTO sale_materials (sale_id, material_id, quantity, unit_cost, total_cost, currency_id, rate) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [saleId, m.materialId, m.quantity, m.unitCost, m.totalCost, m.currencyId, m.rate],
    );
  }
}

export function createSale(db: AppDatabase, input: SaleInput): Sale {
  const v = new Validator();
  const f = validateSale(db, v, input, true);
  const restock = validateRestock(db, v, input, f);
  v.check();
  checkStock(db, f, new Map(), restockedQty(restock));
  if (!input.force && f.serviceType === 'normal') {
    const dup = db.get<{ id: number }>(
      `SELECT id FROM sales WHERE service_id = ? AND sale_date = ? AND COALESCE(buyer_id, 0) = COALESCE(?, 0)
         AND total = ? AND currency_id = ? AND COALESCE(description, '') = COALESCE(?, '')`,
      [f.serviceId, f.saleDate, f.buyerId, f.total, f.currencyId, f.description],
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
    applyRestock(db, restock);
    followNewPrices(db, f, restock);
    const saleId = db.run(
      `INSERT INTO sales (service_id, sale_date, buyer_id, seller_id, description, quantity, unit_price, discount, total,
         material_cost, payment_method, due_date, reference, notes, created_at, updated_at, currency_id, rate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        f.currencyId,
        f.rate,
      ],
    ).lastInsertId;
    insertMaterials(db, saleId, f);
    if (f.amountPaid > 0) {
      db.run(
        `INSERT INTO payments (direction, payment_date, amount, currency_id, rate, method, sale_id, created_at)
         VALUES ('in', ?, ?, ?, ?, ?, ?, ?)`,
        [f.saleDate, f.amountPaid, f.currencyId, f.rate, f.paymentMethod, saleId, now],
      );
    }
    return saleId;
  });
  return readSale(db, id);
}

export function updateSale(db: AppDatabase, id: number, input: SaleInput): Sale {
  const existing = readSale(db, id);
  const v = new Validator();
  // A sale keeps its currency and rate unless others are chosen (its payments follow it), and its material lines
  // keep their rates, so correcting an old sale does not change its costs.
  const lineRates = new Map(
    db
      .all<{ key: string; rate: number | null }>(
        "SELECT material_id || ':' || currency_id AS key, rate FROM sale_materials WHERE sale_id = ?",
        [id],
      )
      .map((r) => [r.key, r.rate]),
  );
  const f = validateSale(db, v, { ...input, currencyId: input.currencyId || existing.currencyId }, false, {
    currencyId: existing.currencyId,
    rate: existing.rate,
    lineRates,
  });
  const paidNow = existing.paid;
  const totalNow = f.total;
  if (v.ok && totalNow < paidNow) {
    v.fail(
      'unitPrice',
      tr('Payments of {paid} are already recorded, which is more than the new total ({total}). Delete a payment first.', {
        paid: moneyIn(db, f.currencyId, paidNow),
        total: moneyIn(db, f.currencyId, totalNow),
      }),
    );
  }
  if (v.ok && totalNow - paidNow > 0 && !f.buyerId) {
    v.fail('buyerId', tr('Choose the buyer. It is needed while part of this sale is unpaid.'));
  }
  const restock = validateRestock(db, v, input, f);
  v.check();
  const previous = new Map(
    db
      .all<{ materialId: number; quantity: number }>(
        'SELECT material_id AS materialId, SUM(quantity) AS quantity FROM sale_materials WHERE sale_id = ? GROUP BY material_id',
        [id],
      )
      .map((r) => [r.materialId, r.quantity]),
  );
  checkStock(db, f, previous, restockedQty(restock));
  db.transaction(() => {
    applyRestock(db, restock);
    followNewPrices(db, f, restock);
    db.run(
      `UPDATE sales SET service_id = ?, sale_date = ?, buyer_id = ?, seller_id = ?, description = ?, quantity = ?, unit_price = ?,
         discount = ?, total = ?, material_cost = ?, payment_method = ?, due_date = ?, reference = ?, notes = ?, updated_at = ?,
         currency_id = ?, rate = ?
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
        totalNow - paidNow > 0 ? f.dueDate : null,
        f.reference,
        f.notes,
        nowIso(),
        f.currencyId,
        f.rate,
        id,
      ],
    );
    // The payments of a sale are in its currency, at its rate.
    db.run('UPDATE payments SET currency_id = ?, rate = ? WHERE sale_id = ?', [f.currencyId, f.rate, id]);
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
