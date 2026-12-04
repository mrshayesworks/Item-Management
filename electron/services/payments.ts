import { PAYMENT_METHOD_VALUES, type PaymentMethod, type ServiceType } from '../../shared/constants';
import { bucketKey, bucketKeys, bucketLabel } from '../../shared/dates';
import { formatQty } from '../../shared/money';
import type {
  CashflowSummary,
  Direction,
  LedgerItem,
  LedgerList,
  LedgerQuery,
  OpenBill,
  OpenBills,
  Payment,
  PaymentInput,
  PeriodQuery,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { currentLocale } from '../translate';
import { AppError, Validator, Where, isOverdue, msg, nowIso, paging, requireRow, today, tr } from './common';
import { defaultCurrencyId, moneyIn, sortAmounts, validCurrency } from './currencies';
import { PAYMENT_COLUMNS } from './purchases';
import { validatePeriod } from './period';

const LEDGER_FROM = `
FROM payments p
LEFT JOIN sales s ON s.id = p.sale_id
LEFT JOIN purchases pu ON pu.id = p.purchase_id
LEFT JOIN materials m ON m.id = pu.material_id
LEFT JOIN contacts c ON c.id = COALESCE(s.buyer_id, pu.supplier_id, p.contact_id)
LEFT JOIN services sv ON sv.id = COALESCE(s.service_id, pu.service_id, p.service_id)`;

const LEDGER_SELECT = `
SELECT p.id, p.direction,
  CASE WHEN p.sale_id IS NOT NULL THEN 'sale' WHEN p.purchase_id IS NOT NULL THEN 'purchase' ELSE 'other' END AS kind,
  p.payment_date AS paymentDate, p.amount, p.currency_id AS currencyId, p.method, p.sale_id AS saleId, p.purchase_id AS purchaseId,
  c.id AS contactId, c.name AS contactName, c.company AS contactCompany, sv.id AS serviceId, sv.name AS serviceName, sv.type AS serviceType,
  p.category, p.note, p.created_at AS createdAt,
  s.description AS saleDescription, m.name AS materialName, m.unit AS materialUnit, pu.quantity AS purchaseQty
${LEDGER_FROM}`;

type LedgerRow = Omit<LedgerItem, 'description'> & {
  saleDescription: string | null;
  materialName: string | null;
  materialUnit: string | null;
  purchaseQty: number | null;
};

function mapLedger(row: LedgerRow): LedgerItem {
  const { saleDescription, materialName, materialUnit, purchaseQty, ...rest } = row;
  let description: string;
  if (row.kind === 'sale') {
    description = `${row.serviceName ?? tr('Sale')}${saleDescription ? ` — ${saleDescription}` : ''}`;
  } else if (row.kind === 'purchase') {
    description = `${materialName ?? tr('Material')} (${formatQty(purchaseQty, currentLocale())} ${materialUnit ?? ''})`.replace(' )', ')');
  } else {
    description = row.category || (row.direction === 'in' ? tr('Other income') : tr('Other expense'));
  }
  return { ...rest, description };
}

function ledgerWhere(q: LedgerQuery): Where {
  const where = new Where();
  if (q.from) where.add('p.payment_date >= ?', q.from);
  if (q.to) where.add('p.payment_date <= ?', q.to);
  if (q.direction && q.direction !== 'all') where.add('p.direction = ?', q.direction);
  if (q.kind === 'sale') where.add('p.sale_id IS NOT NULL');
  if (q.kind === 'purchase') where.add('p.purchase_id IS NOT NULL');
  if (q.kind === 'other') where.add('p.sale_id IS NULL AND p.purchase_id IS NULL');
  if (q.method && q.method !== 'all') where.add('p.method = ?', q.method);
  if (q.serviceId) where.add('sv.id = ?', q.serviceId);
  if (q.contactId) where.add('c.id = ?', q.contactId);
  where.search(['c.name', 'c.company', 'sv.name', 'm.name', 's.description', 'p.category', 'p.note'], q.search);
  return where;
}

export function listLedger(db: AppDatabase, q: LedgerQuery = {}): LedgerList {
  const where = ledgerWhere(q);
  const totals = sortAmounts(
    db,
    db
      .all<{ currencyId: number; count: number; moneyIn: number; moneyOut: number }>(
        `SELECT p.currency_id AS currencyId, COUNT(*) AS count,
           SUM(CASE WHEN p.direction = 'in' THEN p.amount ELSE 0 END) AS moneyIn,
           SUM(CASE WHEN p.direction = 'out' THEN p.amount ELSE 0 END) AS moneyOut
         ${LEDGER_FROM} ${where} GROUP BY p.currency_id`,
        where.params,
      )
      .map((r) => ({ ...r, net: r.moneyIn - r.moneyOut })),
  );
  const { limit, offset, page, pageSize } = paging(q);
  const rows = db
    .all<LedgerRow>(`${LEDGER_SELECT} ${where} ORDER BY p.payment_date DESC, p.id DESC LIMIT ? OFFSET ?`, [
      ...where.params,
      limit,
      offset,
    ])
    .map(mapLedger);
  return { rows, total: totals.reduce((n, r) => n + r.count, 0), page, pageSize, totals };
}

function readPayment(db: AppDatabase, id: number): Payment {
  return requireRow(db.get<Payment>(`SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = ?`, [id]), msg('This payment'));
}

interface BillRow {
  total: number;
  paid: number;
  currencyId: number;
}

function billBalance(db: AppDatabase, kind: 'sale' | 'purchase', id: number): BillRow {
  const row =
    kind === 'sale'
      ? db.get<BillRow>('SELECT total, paid, currency_id AS currencyId FROM sales_v WHERE id = ?', [id])
      : db.get<BillRow>('SELECT total, paid, currency_id AS currencyId FROM purchases_v WHERE id = ?', [id]);
  return requireRow(row, kind === 'sale' ? msg('This sale') : msg('This material order'));
}

function validatePayment(db: AppDatabase, input: PaymentInput, existing: Payment | null) {
  const v = new Validator();
  const paymentDate = v.date('paymentDate', input.paymentDate, { label: 'Date', required: true }) ?? today();
  const amount = v.money('amount', input.amount, { label: 'Amount', required: true, positive: true });
  const method = v.oneOf<PaymentMethod>('method', input.method, PAYMENT_METHOD_VALUES as PaymentMethod[], msg('Payment method'));
  const note = v.text('note', input.note, { label: 'Note', max: 500 });

  const saleId = existing ? existing.saleId : input.saleId ?? null;
  const purchaseId = existing ? existing.purchaseId : input.purchaseId ?? null;
  if (saleId && purchaseId) throw new AppError('VALIDATION', tr('A payment can belong to a sale or an order, not both.'));

  let direction: Direction;
  let contactId: number | null = null;
  let serviceId: number | null = null;
  let category: string | null = null;
  let currencyId: number;

  if (saleId || purchaseId) {
    // A payment of a sale or an order is in its currency.
    direction = saleId ? 'in' : 'out';
    const bill = billBalance(db, saleId ? 'sale' : 'purchase', (saleId ?? purchaseId) as number);
    currencyId = bill.currencyId;
    const remaining = bill.total - bill.paid + (existing ? existing.amount : 0);
    if (v.ok && remaining <= 0) {
      v.fail('amount', tr('This bill is already fully paid.'));
    } else if (v.ok && amount > remaining) {
      v.fail('amount', tr('This is more than what is still owed ({amount}).', { amount: moneyIn(db, currencyId, remaining) }));
    }
  } else {
    direction = v.oneOf<Direction>('direction', existing?.direction ?? input.direction, ['in', 'out'], msg('Type'));
    currencyId = validCurrency(db, v, 'currencyId', input.currencyId, existing?.currencyId);
    contactId = v.ref(db, 'contactId', input.contactId, 'contacts', { label: 'Contact' });
    serviceId = v.ref(db, 'serviceId', input.serviceId, 'services', { label: 'Service' });
    category = v.text('category', input.category, { label: 'Category', max: 60 });
    if (!category && !note) v.fail('category', tr('Please choose a category or write a note so you know what this was.'));
  }
  v.check();
  return { paymentDate, amount, currencyId, method, note, saleId, purchaseId, direction, contactId, serviceId, category };
}

export function createPayment(db: AppDatabase, input: PaymentInput): Payment {
  const p = validatePayment(db, input, null);
  const id = db.transaction(() => {
    const newId = db.run(
      `INSERT INTO payments (direction, payment_date, amount, currency_id, method, sale_id, purchase_id, contact_id, service_id, category,
         note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.direction,
        p.paymentDate,
        p.amount,
        p.currencyId,
        p.method,
        p.saleId,
        p.purchaseId,
        p.contactId,
        p.serviceId,
        p.category,
        p.note,
        nowIso(),
      ],
    ).lastInsertId;
    return newId;
  });
  return readPayment(db, id);
}

export function updatePayment(db: AppDatabase, id: number, input: PaymentInput): Payment {
  const existing = readPayment(db, id);
  const p = validatePayment(db, input, existing);
  db.transaction(() => {
    db.run(
      `UPDATE payments SET payment_date = ?, amount = ?, currency_id = ?, method = ?, contact_id = ?, service_id = ?, category = ?, note = ?
       WHERE id = ?`,
      [p.paymentDate, p.amount, p.currencyId, p.method, p.contactId, p.serviceId, p.category, p.note, id],
    );
  });
  return readPayment(db, id);
}

export function deletePayment(db: AppDatabase, id: number): void {
  readPayment(db, id);
  db.transaction(() => {
    db.run('DELETE FROM payments WHERE id = ?', [id]);
  });
}

// ---------------------------------------------------------------- summaries

export interface Outstanding {
  currencyId: number;
  receivable: number;
  overdueReceivable: number;
  payable: number;
  overduePayable: number;
}

/** What customers still owe and what is still owed to sellers, by currency, and the number of overdue bills. */
export function outstandingTotals(db: AppDatabase, todayDate = today()): { byCurrency: Outstanding[]; overdueCount: number } {
  const rows = db.all<{ kind: 'sale' | 'purchase'; currencyId: number; balance: number; overdue: number; overdueCount: number }>(
    `SELECT 'sale' AS kind, currency_id AS currencyId, SUM(total - paid) AS balance,
       SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? THEN total - paid ELSE 0 END) AS overdue,
       SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) AS overdueCount
     FROM sales_v WHERE total - paid > 0 GROUP BY currency_id
     UNION ALL
     SELECT 'purchase' AS kind, currency_id AS currencyId, SUM(total - paid) AS balance,
       SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? THEN total - paid ELSE 0 END) AS overdue,
       SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) AS overdueCount
     FROM purchases_v WHERE total - paid > 0 GROUP BY currency_id`,
    [todayDate, todayDate, todayDate, todayDate],
  );
  const map = new Map<number, Outstanding>();
  for (const r of rows) {
    let o = map.get(r.currencyId);
    if (!o) map.set(r.currencyId, (o = { currencyId: r.currencyId, receivable: 0, overdueReceivable: 0, payable: 0, overduePayable: 0 }));
    if (r.kind === 'sale') {
      o.receivable += r.balance;
      o.overdueReceivable += r.overdue;
    } else {
      o.payable += r.balance;
      o.overduePayable += r.overdue;
    }
  }
  return { byCurrency: sortAmounts(db, Array.from(map.values())), overdueCount: rows.reduce((n, r) => n + r.overdueCount, 0) };
}

/**
 * The currencies that have records in a period (sales, orders or payments) or open bills, the default currency
 * first: the currencies a report can be shown in.
 */
export function reportCurrencies(db: AppDatabase, from: string, to: string): number[] {
  const rows = db.all<{ currencyId: number }>(
    `SELECT currency_id AS currencyId FROM sales WHERE sale_date >= ? AND sale_date <= ?
     UNION SELECT currency_id FROM purchases WHERE order_date >= ? AND order_date <= ?
     UNION SELECT currency_id FROM payments WHERE payment_date >= ? AND payment_date <= ?
     UNION SELECT currency_id FROM sales_v WHERE total - paid > 0
     UNION SELECT currency_id FROM purchases_v WHERE total - paid > 0`,
    [from, to, from, to, from, to],
  );
  const ids = new Set([defaultCurrencyId(db), ...rows.map((r) => r.currencyId).filter((id) => id !== null)]);
  return sortAmounts(db, Array.from(ids, (currencyId) => ({ currencyId }))).map((r) => r.currencyId);
}

/** The currency a report is shown in: the one asked for, else the default currency. */
export function reportCurrency(db: AppDatabase, currencyId: unknown): number {
  return typeof currencyId === 'number' && Number.isInteger(currencyId) && db.value('SELECT 1 FROM currencies WHERE id = ?', [currencyId])
    ? currencyId
    : defaultCurrencyId(db);
}

export function cashflowSummary(db: AppDatabase, query: PeriodQuery): CashflowSummary {
  const { from, to, groupBy } = validatePeriod(query);
  // One currency at a time (no exchange rates).
  const currencyId = reportCurrency(db, query.currencyId);
  const range = [from, to, currencyId];
  const totals = db.get<CashflowSummary['totals']>(
    `SELECT
       COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS moneyIn,
       COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS moneyOut,
       0 AS net,
       COALESCE(SUM(CASE WHEN sale_id IS NOT NULL THEN amount ELSE 0 END), 0) AS salesIn,
       COALESCE(SUM(CASE WHEN purchase_id IS NOT NULL THEN amount ELSE 0 END), 0) AS purchasesOut,
       COALESCE(SUM(CASE WHEN sale_id IS NULL AND purchase_id IS NULL AND direction = 'in' THEN amount ELSE 0 END), 0) AS otherIn,
       COALESCE(SUM(CASE WHEN sale_id IS NULL AND purchase_id IS NULL AND direction = 'out' THEN amount ELSE 0 END), 0) AS otherOut
     FROM payments WHERE payment_date >= ? AND payment_date <= ? AND currency_id = ?`,
    range,
  ) as CashflowSummary['totals'];
  totals.net = totals.moneyIn - totals.moneyOut;

  const byMethod = db.all<{ method: PaymentMethod; moneyIn: number; moneyOut: number }>(
    `SELECT method,
       COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS moneyIn,
       COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS moneyOut
     FROM payments WHERE payment_date >= ? AND payment_date <= ? AND currency_id = ? GROUP BY method ORDER BY SUM(amount) DESC`,
    range,
  );

  const byService = db
    .all<{ serviceId: number | null; serviceName: string | null; serviceType: ServiceType | null; moneyIn: number; moneyOut: number }>(
      `SELECT sv.id AS serviceId, sv.name AS serviceName, sv.type AS serviceType,
         COALESCE(SUM(CASE WHEN p.direction = 'in' THEN p.amount ELSE 0 END), 0) AS moneyIn,
         COALESCE(SUM(CASE WHEN p.direction = 'out' THEN p.amount ELSE 0 END), 0) AS moneyOut
       ${LEDGER_FROM}
       WHERE p.payment_date >= ? AND p.payment_date <= ? AND p.currency_id = ?
       GROUP BY sv.id ORDER BY (sv.id IS NULL), SUM(p.amount) DESC`,
      range,
    )
    .map((r) => ({ ...r, serviceName: r.serviceName ?? tr('Not linked to a service') }));

  const byCategory = db
    .all<{ category: string | null; direction: Direction; amount: number }>(
      `SELECT category, direction, SUM(amount) AS amount FROM payments
       WHERE sale_id IS NULL AND purchase_id IS NULL AND payment_date >= ? AND payment_date <= ? AND currency_id = ?
       GROUP BY category, direction ORDER BY SUM(amount) DESC`,
      range,
    )
    .map((r) => ({ ...r, category: r.category ?? (r.direction === 'in' ? tr('Other income') : tr('Other expense')) }));

  const keys = bucketKeys(from, to, groupBy);
  const buckets = new Map(keys.map((k) => [k, { moneyIn: 0, moneyOut: 0 }]));
  const daily = db.all<{ d: string; moneyIn: number; moneyOut: number }>(
    `SELECT payment_date AS d,
       SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END) AS moneyIn,
       SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END) AS moneyOut
     FROM payments WHERE payment_date >= ? AND payment_date <= ? AND currency_id = ? GROUP BY payment_date`,
    range,
  );
  for (const row of daily) {
    const b = buckets.get(bucketKey(row.d, groupBy));
    if (b) {
      b.moneyIn += row.moneyIn;
      b.moneyOut += row.moneyOut;
    }
  }
  const series = keys.map((key) => {
    const b = buckets.get(key) ?? { moneyIn: 0, moneyOut: 0 };
    return { key, label: bucketLabel(key, groupBy), moneyIn: b.moneyIn, moneyOut: b.moneyOut, net: b.moneyIn - b.moneyOut };
  });

  const o = outstandingTotals(db).byCurrency.find((x) => x.currencyId === currencyId);
  return {
    currencyId,
    currencies: reportCurrencies(db, from, to),
    totals,
    byMethod,
    byService,
    byCategory,
    series,
    receivable: o?.receivable ?? 0,
    payable: o?.payable ?? 0,
    overdueReceivable: o?.overdueReceivable ?? 0,
    overduePayable: o?.overduePayable ?? 0,
  };
}

export function openBills(db: AppDatabase): OpenBills {
  const t = today();
  const receivables = db
    .all<Omit<OpenBill, 'overdue' | 'balance' | 'kind'> & { saleDescription: string | null }>(
      `SELECT s.id, s.sale_date AS date, s.due_date AS dueDate, sv.name AS serviceName, s.description AS saleDescription,
         b.id AS contactId, b.name AS contactName, b.company AS contactCompany, b.phone AS contactPhone, s.total, s.paid,
         s.currency_id AS currencyId, '' AS description
       FROM sales_v s JOIN services sv ON sv.id = s.service_id LEFT JOIN contacts b ON b.id = s.buyer_id
       WHERE s.total - s.paid > 0
       ORDER BY COALESCE(s.due_date, s.sale_date), s.id`,
    )
    .map(({ saleDescription, ...r }) => {
      const balance = r.total - r.paid;
      return {
        ...r,
        kind: 'sale' as const,
        description: `${r.serviceName ?? tr('Sale')}${saleDescription ? ` — ${saleDescription}` : ''}`,
        balance,
        overdue: isOverdue(balance, r.dueDate, t),
      };
    });
  const payables = db
    .all<Omit<OpenBill, 'overdue' | 'balance' | 'kind'> & { materialName: string; unit: string; quantity: number }>(
      `SELECT p.id, p.order_date AS date, p.due_date AS dueDate, sv.name AS serviceName, m.name AS materialName, m.unit,
         p.quantity, c.id AS contactId, c.name AS contactName, c.company AS contactCompany, c.phone AS contactPhone, p.total, p.paid,
         p.currency_id AS currencyId, '' AS description
       FROM purchases_v p JOIN materials m ON m.id = p.material_id
       LEFT JOIN contacts c ON c.id = p.supplier_id LEFT JOIN services sv ON sv.id = p.service_id
       WHERE p.total - p.paid > 0
       ORDER BY COALESCE(p.due_date, p.order_date), p.id`,
    )
    .map(({ materialName, unit, quantity, ...r }) => {
      const balance = r.total - r.paid;
      return {
        ...r,
        kind: 'purchase' as const,
        description: `${materialName} (${formatQty(quantity, currentLocale())} ${unit})`,
        balance,
        overdue: isOverdue(balance, r.dueDate, t),
      };
    });
  return { receivables, payables };
}
