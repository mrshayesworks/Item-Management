import type { PaymentMethod, ServiceType } from '../../shared/constants';
import { WEEKDAYS, addDays, bucketKey, bucketKeys, bucketLabel, weekdayIndex } from '../../shared/dates';
import type { AnalysisOverview, CostMethod, PeriodQuery, RestaurantAnalysis, ServiceAnalysisRow } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, msg, requireRow, toBool, tr } from './common';
import { reportCurrencies, reportCurrency } from './payments';
import { validatePeriod } from './period';
import { listStockCounts } from './stock';

// Every report is in one currency: amounts in different currencies are never added together (no exchange rates).
// A sale counts in the currency it was made in; the cost of its materials in the currencies they were bought in.

export interface RestaurantCost {
  method: 'inventory' | 'purchases';
  purchases: number;
  opening: { date: string; value: number } | null;
  closing: { date: string; value: number } | null;
  cogs: number;
}

/**
 * Cost of food sold for a restaurant service, following the periodic-inventory method used in
 * restaurant accounting (Uniform System of Accounts for Restaurants):
 *
 *   Cost of food sold = Opening stock + Purchases − Closing stock
 *
 * Opening stock = the last stock count before the period; closing stock = the last count inside it.
 * Without both counts the cost falls back to the purchases made for the service in the period.
 * All in one currency: the orders made in it, and the counted materials bought in it.
 */
export function restaurantCost(db: AppDatabase, serviceId: number, from: string, to: string, currencyId: number): RestaurantCost {
  const purchases = Number(
    db.value(
      'SELECT COALESCE(SUM(total), 0) FROM purchases WHERE service_id = ? AND order_date >= ? AND order_date <= ? AND currency_id = ?',
      [serviceId, from, to, currencyId],
    ),
  );
  const countValue = `(SELECT COALESCE(SUM(l.value), 0) FROM stock_count_lines l WHERE l.stock_count_id = c.id AND l.currency_id = ?)`;
  let opening =
    db.get<{ date: string; value: number }>(
      `SELECT c.count_date AS date, ${countValue} AS value FROM stock_counts c
       WHERE c.service_id = ? AND c.count_date < ? ORDER BY c.count_date DESC, c.id DESC LIMIT 1`,
      [currencyId, serviceId, from],
    ) ?? null;
  const closing =
    db.get<{ date: string; value: number }>(
      `SELECT c.count_date AS date, ${countValue} AS value FROM stock_counts c
       WHERE c.service_id = ? AND c.count_date >= ? AND c.count_date <= ? ORDER BY c.count_date DESC, c.id DESC LIMIT 1`,
      [currencyId, serviceId, from, to],
    ) ?? null;
  if (!opening && closing) {
    // Nothing was ever bought before the period, so the opening stock was empty.
    const earlier = db.value('SELECT 1 FROM purchases WHERE service_id = ? AND order_date < ? AND currency_id = ? LIMIT 1', [
      serviceId,
      from,
      currencyId,
    ]);
    if (!earlier) opening = { date: addDays(from, -1), value: 0 };
  }
  if (opening && closing) {
    return { method: 'inventory', purchases, opening, closing, cogs: opening.value + purchases - closing.value };
  }
  return { method: 'purchases', purchases, opening, closing, cogs: purchases };
}

function byId<T extends { serviceId: number | null }>(rows: T[]): Map<number | null, T> {
  return new Map(rows.map((r) => [r.serviceId, r]));
}

export function analysisOverview(db: AppDatabase, query: PeriodQuery): AnalysisOverview {
  const { from, to, groupBy, days } = validatePeriod(query);
  const currencyId = reportCurrency(db, query.currencyId);
  const range = [from, to, currencyId];

  const services = db.all<{ id: number; name: string; type: ServiceType; isActive: number }>(
    'SELECT id, name, type, is_active AS isActive FROM services ORDER BY name COLLATE NOCASE',
  );
  const sales = byId(
    db.all<{ serviceId: number; cnt: number; revenue: number }>(
      `SELECT service_id AS serviceId, COUNT(*) AS cnt, SUM(total) AS revenue
       FROM sales WHERE sale_date >= ? AND sale_date <= ? AND currency_id = ? GROUP BY service_id`,
      range,
    ),
  );
  // Materials used by the sales of the period that were bought in this currency (whatever the currency of the sale).
  const costs = byId(
    db.all<{ serviceId: number; cost: number }>(
      `SELECT s.service_id AS serviceId, SUM(sm.total_cost) AS cost FROM sale_materials sm JOIN sales s ON s.id = sm.sale_id
       WHERE s.sale_date >= ? AND s.sale_date <= ? AND sm.currency_id = ? GROUP BY s.service_id`,
      range,
    ),
  );
  const outstanding = byId(
    db.all<{ serviceId: number; amount: number }>(
      `SELECT service_id AS serviceId, SUM(total - paid) AS amount FROM sales_v
       WHERE sale_date >= ? AND sale_date <= ? AND currency_id = ? AND total - paid > 0 GROUP BY service_id`,
      range,
    ),
  );
  const received = byId(
    db.all<{ serviceId: number; amount: number }>(
      `SELECT s.service_id AS serviceId, SUM(p.amount) AS amount FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE p.payment_date >= ? AND p.payment_date <= ? AND p.currency_id = ? GROUP BY s.service_id`,
      range,
    ),
  );
  const purchasedRows = db.all<{ serviceId: number | null; amount: number }>(
    `SELECT service_id AS serviceId, SUM(total) AS amount FROM purchases
     WHERE order_date >= ? AND order_date <= ? AND currency_id = ? GROUP BY service_id`,
    range,
  );
  const purchased = byId(purchasedRows);
  const otherRows = db.all<{ serviceId: number | null; income: number; expenses: number }>(
    `SELECT service_id AS serviceId,
       SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END) AS income,
       SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END) AS expenses
     FROM payments WHERE sale_id IS NULL AND purchase_id IS NULL AND payment_date >= ? AND payment_date <= ? AND currency_id = ?
     GROUP BY service_id`,
    range,
  );
  const other = byId(otherRows);

  const rows: ServiceAnalysisRow[] = [];
  for (const sv of services) {
    const s = sales.get(sv.id);
    const revenue = s?.revenue ?? 0;
    let materialCost: number;
    let costMethod: CostMethod;
    if (sv.type === 'restaurant') {
      const rc = restaurantCost(db, sv.id, from, to, currencyId);
      materialCost = rc.cogs;
      costMethod = rc.method;
    } else {
      materialCost = costs.get(sv.id)?.cost ?? 0;
      costMethod = 'usage';
    }
    const o = other.get(sv.id);
    const row: ServiceAnalysisRow = {
      serviceId: sv.id,
      serviceName: sv.name,
      serviceType: sv.type,
      isActive: toBool(sv.isActive),
      salesCount: s?.cnt ?? 0,
      revenue,
      materialCost,
      costMethod,
      grossProfit: revenue - materialCost,
      margin: revenue ? (revenue - materialCost) / revenue : null,
      costPct: revenue ? materialCost / revenue : null,
      purchased: purchased.get(sv.id)?.amount ?? 0,
      otherIncome: o?.income ?? 0,
      otherExpenses: o?.expenses ?? 0,
      netProfit: revenue - materialCost + (o?.income ?? 0) - (o?.expenses ?? 0),
      received: received.get(sv.id)?.amount ?? 0,
      outstanding: outstanding.get(sv.id)?.amount ?? 0,
    };
    const hasActivity = row.salesCount || row.materialCost || row.purchased || row.otherIncome || row.otherExpenses || row.received;
    if (row.isActive || hasActivity) rows.push(row);
  }
  rows.sort((a, b) => b.revenue - a.revenue || a.serviceName.localeCompare(b.serviceName));

  const sum = (list: ServiceAnalysisRow[], key: keyof ServiceAnalysisRow) =>
    list.reduce((acc, r) => acc + (r[key] as number), 0);
  const revenue = sum(rows, 'revenue');
  const materialCost = sum(rows, 'materialCost');
  const otherIncome = otherRows.reduce((a, r) => a + r.income, 0);
  const otherExpenses = otherRows.reduce((a, r) => a + r.expenses, 0);
  const purchasedTotal = purchasedRows.reduce((a, r) => a + r.amount, 0);
  const cash = db.get<{ moneyIn: number; moneyOut: number }>(
    `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS moneyIn,
       COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS moneyOut
     FROM payments WHERE payment_date >= ? AND payment_date <= ? AND currency_id = ?`,
    range,
  ) ?? { moneyIn: 0, moneyOut: 0 };

  const byType = (['normal', 'restaurant'] as ServiceType[]).map((type) => {
    const list = rows.filter((r) => r.serviceType === type);
    const rev = sum(list, 'revenue');
    const cost = sum(list, 'materialCost');
    return { type, revenue: rev, materialCost: cost, grossProfit: rev - cost, salesCount: sum(list, 'salesCount'), purchased: sum(list, 'purchased') };
  });

  // Chart series. Restaurant costs per period use purchases (stock counts rarely line up with every bar).
  const keys = bucketKeys(from, to, groupBy);
  const buckets = new Map(keys.map((k) => [k, { revenue: 0, materialCost: 0, purchased: 0 }]));
  const salesDaily = db.all<{ d: string; revenue: number }>(
    'SELECT sale_date AS d, SUM(total) AS revenue FROM sales WHERE sale_date >= ? AND sale_date <= ? AND currency_id = ? GROUP BY sale_date',
    range,
  );
  for (const r of salesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.revenue += r.revenue;
  }
  const costDaily = db.all<{ d: string; cost: number }>(
    `SELECT s.sale_date AS d, SUM(sm.total_cost) AS cost FROM sale_materials sm JOIN sales s ON s.id = sm.sale_id
       JOIN services sv ON sv.id = s.service_id
     WHERE s.sale_date >= ? AND s.sale_date <= ? AND sm.currency_id = ? AND sv.type = 'normal' GROUP BY s.sale_date`,
    range,
  );
  for (const r of costDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.materialCost += r.cost;
  }
  const purchasesDaily = db.all<{ d: string; purchased: number; restaurant: number }>(
    `SELECT p.order_date AS d, SUM(p.total) AS purchased,
       SUM(CASE WHEN sv.type = 'restaurant' THEN p.total ELSE 0 END) AS restaurant
     FROM purchases p LEFT JOIN services sv ON sv.id = p.service_id
     WHERE p.order_date >= ? AND p.order_date <= ? AND p.currency_id = ? GROUP BY p.order_date`,
    range,
  );
  for (const r of purchasesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) {
      b.purchased += r.purchased;
      b.materialCost += r.restaurant;
    }
  }
  const series = keys.map((key) => {
    const b = buckets.get(key) ?? { revenue: 0, materialCost: 0, purchased: 0 };
    return { key, label: bucketLabel(key, groupBy), ...b, grossProfit: b.revenue - b.materialCost };
  });

  const topMaterials = db
    .all<{ materialId: number; materialName: string; unit: string; quantity: number; amount: number }>(
      `SELECT p.material_id AS materialId, m.name AS materialName, m.unit, SUM(p.quantity) AS quantity, SUM(p.total) AS amount
       FROM purchases p JOIN materials m ON m.id = p.material_id
       WHERE p.order_date >= ? AND p.order_date <= ? AND p.currency_id = ? GROUP BY p.material_id ORDER BY amount DESC LIMIT 10`,
      range,
    )
    .map((r) => ({ ...r, share: purchasedTotal ? r.amount / purchasedTotal : 0 }));

  return {
    currencyId,
    currencies: reportCurrencies(db, from, to),
    period: { from, to, groupBy, days },
    totals: {
      revenue,
      materialCost,
      grossProfit: revenue - materialCost,
      margin: revenue ? (revenue - materialCost) / revenue : null,
      otherIncome,
      otherExpenses,
      netProfit: revenue - materialCost + otherIncome - otherExpenses,
      purchased: purchasedTotal,
      purchasedUnassigned: purchased.get(null)?.amount ?? 0,
      moneyIn: cash.moneyIn,
      moneyOut: cash.moneyOut,
      salesCount: sum(rows, 'salesCount'),
    },
    byType,
    services: rows,
    series,
    topMaterials,
  };
}

export function restaurantAnalysis(db: AppDatabase, args: PeriodQuery & { serviceId: number }): RestaurantAnalysis {
  const { from, to, groupBy, days } = validatePeriod(args);
  const service = requireRow(
    db.get<{ id: number; name: string; type: string }>('SELECT id, name, type FROM services WHERE id = ?', [args.serviceId]),
    msg('This service'),
  );
  if (service.type !== 'restaurant') throw new AppError('VALIDATION', tr('This report is only for restaurant services.'));
  const id = service.id;
  const currencyId = reportCurrency(db, args.currencyId);
  const range = [id, from, to, currencyId];

  const s = db.get<{ cnt: number; total: number; activeDays: number }>(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS total, COUNT(DISTINCT sale_date) AS activeDays
     FROM sales WHERE service_id = ? AND sale_date >= ? AND sale_date <= ? AND currency_id = ?`,
    range,
  ) ?? { cnt: 0, total: 0, activeDays: 0 };
  const rc = restaurantCost(db, id, from, to, currencyId);
  const other = db.get<{ income: number; expenses: number }>(
    `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS income,
       COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS expenses
     FROM payments WHERE sale_id IS NULL AND purchase_id IS NULL AND service_id = ? AND payment_date >= ? AND payment_date <= ?
       AND currency_id = ?`,
    range,
  ) ?? { income: 0, expenses: 0 };
  const received = Number(
    db.value(
      `SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.service_id = ? AND p.payment_date >= ? AND p.payment_date <= ? AND p.currency_id = ?`,
      range,
    ),
  );
  const outstanding = Number(
    db.value(
      `SELECT COALESCE(SUM(total - paid), 0) FROM sales_v
       WHERE service_id = ? AND sale_date >= ? AND sale_date <= ? AND currency_id = ? AND total - paid > 0`,
      range,
    ),
  );
  const byMethod = db.all<{ method: PaymentMethod; amount: number }>(
    `SELECT p.method, SUM(p.amount) AS amount FROM payments p JOIN sales s ON s.id = p.sale_id
     WHERE s.service_id = ? AND p.payment_date >= ? AND p.payment_date <= ? AND p.currency_id = ? GROUP BY p.method ORDER BY amount DESC`,
    range,
  );

  const keys = bucketKeys(from, to, groupBy);
  const buckets = new Map(keys.map((k) => [k, { sales: 0, purchases: 0 }]));
  const salesDaily = db.all<{ d: string; total: number }>(
    `SELECT sale_date AS d, SUM(total) AS total FROM sales
     WHERE service_id = ? AND sale_date >= ? AND sale_date <= ? AND currency_id = ? GROUP BY sale_date`,
    range,
  );
  const weekday = WEEKDAYS.map((label, day) => ({ day, label, sales: 0, days: 0, average: 0 }));
  for (const r of salesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.sales += r.total;
    const w = weekday[weekdayIndex(r.d)];
    w.sales += r.total;
    w.days += 1;
  }
  for (const w of weekday) w.average = w.days ? Math.round(w.sales / w.days) : 0;
  const purchasesDaily = db.all<{ d: string; total: number }>(
    `SELECT order_date AS d, SUM(total) AS total FROM purchases
     WHERE service_id = ? AND order_date >= ? AND order_date <= ? AND currency_id = ? GROUP BY order_date`,
    range,
  );
  for (const r of purchasesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.purchases += r.total;
  }
  const series = keys.map((key) => {
    const b = buckets.get(key) ?? { sales: 0, purchases: 0 };
    return { key, label: bucketLabel(key, groupBy), ...b, costPct: b.sales ? b.purchases / b.sales : null };
  });

  const topMaterials = db
    .all<{ materialId: number; materialName: string; unit: string; quantity: number; amount: number }>(
      `SELECT p.material_id AS materialId, m.name AS materialName, m.unit, SUM(p.quantity) AS quantity, SUM(p.total) AS amount
       FROM purchases p JOIN materials m ON m.id = p.material_id
       WHERE p.service_id = ? AND p.order_date >= ? AND p.order_date <= ? AND p.currency_id = ?
       GROUP BY p.material_id ORDER BY amount DESC LIMIT 10`,
      range,
    )
    .map((r) => ({ ...r, share: rc.purchases ? r.amount / rc.purchases : 0 }));

  const grossProfit = s.total - rc.cogs;
  return {
    currencyId,
    currencies: reportCurrencies(db, from, to),
    service: { id, name: service.name },
    period: { from, to, groupBy, days },
    sales: s.total,
    salesCount: s.cnt,
    avgSale: s.cnt ? Math.round(s.total / s.cnt) : 0,
    activeDays: s.activeDays,
    avgDailySales: s.activeDays ? Math.round(s.total / s.activeDays) : 0,
    purchases: rc.purchases,
    costMethod: rc.method,
    openingStock: rc.opening,
    closingStock: rc.closing,
    cogs: rc.cogs,
    foodCostPct: s.total ? rc.cogs / s.total : null,
    grossProfit,
    otherIncome: other.income,
    otherExpenses: other.expenses,
    netProfit: grossProfit + other.income - other.expenses,
    received,
    outstanding,
    byMethod,
    series,
    byWeekday: weekday,
    topMaterials,
    stockCounts: listStockCounts(db, { serviceId: id }),
  };
}
