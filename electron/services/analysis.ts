import type { PaymentMethod, ServiceType } from '../../shared/constants';
import { WEEKDAYS, bucketKey, bucketKeys, bucketLabel, weekdayIndex } from '../../shared/dates';
import type { AnalysisOverview, CostMethod, PeriodQuery, RestaurantAnalysis, ServiceAnalysisRow } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, msg, requireRow, toBool, tr } from './common';
import { inMain } from './currencies';
import { dailyFoodCostOf, foodCostLedger, foodCostOf } from './foodcost';
import { validatePeriod } from './period';
import { listStockCounts } from './stock';

// Every report is in the main currency: each sale, order, payment and stock count line is converted at the rate
// it was made at (amounts whose currency has no rate yet are left out until it is set). The material cost of a
// sale is its cost in the sale's currency (materials bought in another currency converted), at the sale's rate.

/** SQL: the sum of an amount in the main currency (0 when there is nothing). */
function sumMain(amount: string, rate = 'rate'): string {
  return `COALESCE(SUM(${inMain(amount, rate)}), 0)`;
}

/** SQL: the sum of the payments in (or out) in the main currency. */
function sumPaid(direction: 'in' | 'out', alias = ''): string {
  return `COALESCE(SUM(CASE WHEN ${alias}direction = '${direction}' THEN ${inMain(`${alias}amount`, `${alias}rate`)} ELSE 0 END), 0)`;
}

function byId<T extends { serviceId: number | null }>(rows: T[]): Map<number | null, T> {
  return new Map(rows.map((r) => [r.serviceId, r]));
}

export function analysisOverview(db: AppDatabase, query: PeriodQuery): AnalysisOverview {
  const { from, to, groupBy, days } = validatePeriod(query);
  const range = [from, to];

  const services = db.all<{ id: number; name: string; type: ServiceType; isActive: number }>(
    'SELECT id, name, type, is_active AS isActive FROM services ORDER BY name COLLATE NOCASE',
  );
  const sales = byId(
    db.all<{ serviceId: number; cnt: number; revenue: number; cost: number }>(
      `SELECT service_id AS serviceId, COUNT(*) AS cnt, ${sumMain('total')} AS revenue, ${sumMain('material_cost')} AS cost
       FROM sales WHERE sale_date >= ? AND sale_date <= ? GROUP BY service_id`,
      range,
    ),
  );
  const outstanding = byId(
    db.all<{ serviceId: number; amount: number }>(
      `SELECT service_id AS serviceId, ${sumMain('total - paid')} AS amount FROM sales_v
       WHERE sale_date >= ? AND sale_date <= ? AND total - paid > 0 GROUP BY service_id`,
      range,
    ),
  );
  const received = byId(
    db.all<{ serviceId: number; amount: number }>(
      `SELECT s.service_id AS serviceId, ${sumMain('p.amount', 'p.rate')} AS amount FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE p.payment_date >= ? AND p.payment_date <= ? GROUP BY s.service_id`,
      range,
    ),
  );
  const purchasedRows = db.all<{ serviceId: number | null; amount: number }>(
    `SELECT service_id AS serviceId, ${sumMain('total')} AS amount FROM purchases
     WHERE order_date >= ? AND order_date <= ? GROUP BY service_id`,
    range,
  );
  const purchased = byId(purchasedRows);
  const otherRows = db.all<{ serviceId: number | null; income: number; expenses: number }>(
    `SELECT service_id AS serviceId, ${sumPaid('in')} AS income, ${sumPaid('out')} AS expenses
     FROM payments WHERE sale_id IS NULL AND purchase_id IS NULL AND payment_date >= ? AND payment_date <= ?
     GROUP BY service_id`,
    range,
  );
  const other = byId(otherRows);

  const rows: ServiceAnalysisRow[] = [];
  // The food cost of each restaurant by day, for the chart.
  const restaurantDays: Map<string, number>[] = [];
  for (const sv of services) {
    const s = sales.get(sv.id);
    const revenue = s?.revenue ?? 0;
    let materialCost: number;
    let costMethod: CostMethod;
    if (sv.type === 'restaurant') {
      const ledger = foodCostLedger(db, sv.id);
      const fc = foodCostOf(ledger, from, to);
      materialCost = fc.cost;
      costMethod = fc.method;
      restaurantDays.push(dailyFoodCostOf(ledger, from, to));
    } else {
      materialCost = s?.cost ?? 0;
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
    `SELECT ${sumPaid('in')} AS moneyIn, ${sumPaid('out')} AS moneyOut FROM payments WHERE payment_date >= ? AND payment_date <= ?`,
    range,
  ) ?? { moneyIn: 0, moneyOut: 0 };

  const byType = (['normal', 'restaurant'] as ServiceType[]).map((type) => {
    const list = rows.filter((r) => r.serviceType === type);
    const rev = sum(list, 'revenue');
    const cost = sum(list, 'materialCost');
    return { type, revenue: rev, materialCost: cost, grossProfit: rev - cost, salesCount: sum(list, 'salesCount'), purchased: sum(list, 'purchased') };
  });

  // Chart series. A restaurant's food cost is shared out over the days of each count period by their sales
  // (electron/services/foodcost.ts), so a big order does not show as a loss on the day it was bought.
  const keys = bucketKeys(from, to, groupBy);
  const buckets = new Map(keys.map((k) => [k, { revenue: 0, materialCost: 0, purchased: 0 }]));
  const salesDaily = db.all<{ d: string; revenue: number; cost: number }>(
    `SELECT s.sale_date AS d, ${sumMain('s.total', 's.rate')} AS revenue,
       COALESCE(SUM(CASE WHEN sv.type = 'normal' THEN ${inMain('s.material_cost', 's.rate')} ELSE 0 END), 0) AS cost
     FROM sales s JOIN services sv ON sv.id = s.service_id
     WHERE s.sale_date >= ? AND s.sale_date <= ? GROUP BY s.sale_date`,
    range,
  );
  for (const r of salesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) {
      b.revenue += r.revenue;
      b.materialCost += r.cost;
    }
  }
  const purchasesDaily = db.all<{ d: string; purchased: number }>(
    `SELECT order_date AS d, ${sumMain('total')} AS purchased FROM purchases
     WHERE order_date >= ? AND order_date <= ? GROUP BY order_date`,
    range,
  );
  for (const r of purchasesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.purchased += r.purchased;
  }
  for (const days of restaurantDays) {
    for (const [d, cost] of days) {
      const b = buckets.get(bucketKey(d, groupBy));
      if (b) b.materialCost += cost;
    }
  }
  const series = keys.map((key) => {
    const b = buckets.get(key) ?? { revenue: 0, materialCost: 0, purchased: 0 };
    const materialCost = Math.round(b.materialCost);
    return { key, label: bucketLabel(key, groupBy), ...b, materialCost, grossProfit: b.revenue - materialCost };
  });

  const topMaterials = db
    .all<{ materialId: number; materialName: string; unit: string; quantity: number; amount: number }>(
      `SELECT p.material_id AS materialId, m.name AS materialName, m.unit, SUM(p.quantity) AS quantity,
         ${sumMain('p.total', 'p.rate')} AS amount
       FROM purchases p JOIN materials m ON m.id = p.material_id
       WHERE p.order_date >= ? AND p.order_date <= ? GROUP BY p.material_id ORDER BY amount DESC LIMIT 10`,
      range,
    )
    .map((r) => ({ ...r, share: purchasedTotal ? r.amount / purchasedTotal : 0 }));

  return {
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
  const range = [id, from, to];

  const s = db.get<{ cnt: number; total: number; activeDays: number }>(
    `SELECT COUNT(*) AS cnt, ${sumMain('total')} AS total, COUNT(DISTINCT sale_date) AS activeDays
     FROM sales WHERE service_id = ? AND sale_date >= ? AND sale_date <= ?`,
    range,
  ) ?? { cnt: 0, total: 0, activeDays: 0 };
  const ledger = foodCostLedger(db, id);
  const fc = foodCostOf(ledger, from, to);
  const other = db.get<{ income: number; expenses: number }>(
    `SELECT ${sumPaid('in')} AS income, ${sumPaid('out')} AS expenses
     FROM payments WHERE sale_id IS NULL AND purchase_id IS NULL AND service_id = ? AND payment_date >= ? AND payment_date <= ?`,
    range,
  ) ?? { income: 0, expenses: 0 };
  const received = Number(
    db.value(
      `SELECT ${sumMain('p.amount', 'p.rate')} FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.service_id = ? AND p.payment_date >= ? AND p.payment_date <= ?`,
      range,
    ),
  );
  const outstanding = Number(
    db.value(
      `SELECT ${sumMain('total - paid')} FROM sales_v
       WHERE service_id = ? AND sale_date >= ? AND sale_date <= ? AND total - paid > 0`,
      range,
    ),
  );
  const byMethod = db.all<{ method: PaymentMethod; amount: number }>(
    `SELECT p.method, ${sumMain('p.amount', 'p.rate')} AS amount FROM payments p JOIN sales s ON s.id = p.sale_id
     WHERE s.service_id = ? AND p.payment_date >= ? AND p.payment_date <= ? GROUP BY p.method ORDER BY amount DESC`,
    range,
  );

  const keys = bucketKeys(from, to, groupBy);
  const buckets = new Map(keys.map((k) => [k, { sales: 0, foodCost: 0, purchases: 0 }]));
  const salesDaily = db.all<{ d: string; total: number }>(
    `SELECT sale_date AS d, ${sumMain('total')} AS total FROM sales
     WHERE service_id = ? AND sale_date >= ? AND sale_date <= ? GROUP BY sale_date`,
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
    `SELECT order_date AS d, ${sumMain('total')} AS total FROM purchases
     WHERE service_id = ? AND order_date >= ? AND order_date <= ? GROUP BY order_date`,
    range,
  );
  for (const r of purchasesDaily) {
    const b = buckets.get(bucketKey(r.d, groupBy));
    if (b) b.purchases += r.total;
  }
  for (const [d, cost] of dailyFoodCostOf(ledger, from, to)) {
    const b = buckets.get(bucketKey(d, groupBy));
    if (b) b.foodCost += cost;
  }
  const series = keys.map((key) => {
    const b = buckets.get(key) ?? { sales: 0, foodCost: 0, purchases: 0 };
    const foodCost = Math.round(b.foodCost);
    return { key, label: bucketLabel(key, groupBy), ...b, foodCost, costPct: b.sales ? foodCost / b.sales : null };
  });

  const topMaterials = db
    .all<{ materialId: number; materialName: string; unit: string; quantity: number; amount: number }>(
      `SELECT p.material_id AS materialId, m.name AS materialName, m.unit, SUM(p.quantity) AS quantity,
         ${sumMain('p.total', 'p.rate')} AS amount
       FROM purchases p JOIN materials m ON m.id = p.material_id
       WHERE p.service_id = ? AND p.order_date >= ? AND p.order_date <= ?
       GROUP BY p.material_id ORDER BY amount DESC LIMIT 10`,
      range,
    )
    .map((r) => ({ ...r, share: fc.purchases ? r.amount / fc.purchases : 0 }));

  const grossProfit = s.total - fc.cost;
  return {
    service: { id, name: service.name },
    period: { from, to, groupBy, days },
    sales: s.total,
    salesCount: s.cnt,
    avgSale: s.cnt ? Math.round(s.total / s.cnt) : 0,
    activeDays: s.activeDays,
    avgDailySales: s.activeDays ? Math.round(s.total / s.activeDays) : 0,
    purchases: fc.purchases,
    costMethod: fc.method,
    countPeriods: fc.periods,
    uncounted: fc.uncounted,
    cogs: fc.cost,
    foodCostPct: s.total ? fc.cost / s.total : null,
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
