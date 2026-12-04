import { addDays, bucketKeys, bucketLabel, startOfMonth } from '../../shared/dates';
import type { DashboardMoney, DashboardSummary, OpenBill } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { restaurantCost } from './analysis';
import { today } from './common';
import { defaultCurrencyId, sortAmounts } from './currencies';
import { openBills, outstandingTotals } from './payments';
import { listPurchases } from './purchases';
import { listSales } from './sales';

/** The figures of the home page in one currency (no exchange rates: each currency has its own). */
function figuresIn(
  db: AppDatabase,
  currencyId: number,
  t: string,
  monthFrom: string,
  outstanding: { receivable: number; payable: number } | undefined,
  restaurantIds: number[],
): DashboardMoney {
  const month = db.get<{ cnt: number; revenue: number }>(
    'SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS revenue FROM sales WHERE sale_date >= ? AND sale_date <= ? AND currency_id = ?',
    [monthFrom, t, currencyId],
  ) ?? { cnt: 0, revenue: 0 };
  // Materials of normal services used this month and bought in this currency, and the restaurants' food cost in it.
  const normalCost = Number(
    db.value(
      `SELECT COALESCE(SUM(sm.total_cost), 0) FROM sale_materials sm JOIN sales s ON s.id = sm.sale_id
         JOIN services sv ON sv.id = s.service_id
       WHERE s.sale_date >= ? AND s.sale_date <= ? AND sm.currency_id = ? AND sv.type = 'normal'`,
      [monthFrom, t, currencyId],
    ),
  );
  const materialCost = normalCost + restaurantIds.reduce((sum, id) => sum + restaurantCost(db, id, monthFrom, t, currencyId).cogs, 0);

  const cash = (from: string, to: string) =>
    db.get<{ moneyIn: number; moneyOut: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS moneyIn,
         COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS moneyOut
       FROM payments WHERE payment_date >= ? AND payment_date <= ? AND currency_id = ?`,
      [from, to, currencyId],
    ) ?? { moneyIn: 0, moneyOut: 0 };
  const monthCash = cash(monthFrom, t);
  const todayCash = cash(t, t);
  const purchased = Number(
    db.value('SELECT COALESCE(SUM(total), 0) FROM purchases WHERE order_date >= ? AND order_date <= ? AND currency_id = ?', [
      monthFrom,
      t,
      currencyId,
    ]),
  );
  const todaySales = db.get<{ cnt: number; revenue: number }>(
    'SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS revenue FROM sales WHERE sale_date = ? AND currency_id = ?',
    [t, currencyId],
  ) ?? { cnt: 0, revenue: 0 };

  const seriesFrom = addDays(t, -29);
  const byDay = (sql: string) =>
    new Map(db.all<{ d: string; v: number }>(sql, [seriesFrom, t, currencyId]).map((r) => [r.d, r.v]));
  const revenueByDay = byDay(
    'SELECT sale_date AS d, SUM(total) AS v FROM sales WHERE sale_date >= ? AND sale_date <= ? AND currency_id = ? GROUP BY sale_date',
  );
  const purchasedByDay = byDay(
    'SELECT order_date AS d, SUM(total) AS v FROM purchases WHERE order_date >= ? AND order_date <= ? AND currency_id = ? GROUP BY order_date',
  );
  const series = bucketKeys(seriesFrom, t, 'day').map((key) => ({
    key,
    label: bucketLabel(key, 'day'),
    revenue: revenueByDay.get(key) ?? 0,
    purchased: purchasedByDay.get(key) ?? 0,
  }));

  return {
    currencyId,
    month: {
      revenue: month.revenue,
      materialCost,
      grossProfit: month.revenue - materialCost,
      moneyIn: monthCash.moneyIn,
      moneyOut: monthCash.moneyOut,
      salesCount: month.cnt,
      purchased,
    },
    todayStats: { revenue: todaySales.revenue, moneyIn: todayCash.moneyIn, moneyOut: todayCash.moneyOut, salesCount: todaySales.cnt },
    receivable: outstanding?.receivable ?? 0,
    payable: outstanding?.payable ?? 0,
    series,
  };
}

export function dashboardSummary(db: AppDatabase): DashboardSummary {
  const t = today();
  const monthFrom = startOfMonth(t);
  const outstanding = outstandingTotals(db, t);
  const restaurantIds = db.all<{ id: number }>("SELECT id FROM services WHERE type = 'restaurant'").map((r) => r.id);

  // The default currency, and every other currency used this month or with open bills.
  const used = db.all<{ currencyId: number }>(
    `SELECT currency_id AS currencyId FROM sales WHERE sale_date >= ? AND sale_date <= ?
     UNION SELECT currency_id FROM purchases WHERE order_date >= ? AND order_date <= ?
     UNION SELECT currency_id FROM payments WHERE payment_date >= ? AND payment_date <= ?`,
    [monthFrom, t, monthFrom, t, monthFrom, t],
  );
  const ids = new Set([defaultCurrencyId(db), ...used.map((r) => r.currencyId), ...outstanding.byCurrency.map((o) => o.currencyId)]);
  const money = sortAmounts(
    db,
    Array.from(ids, (currencyId) => ({ currencyId })),
  ).map(({ currencyId }) =>
    figuresIn(db, currencyId, t, monthFrom, outstanding.byCurrency.find((o) => o.currencyId === currencyId), restaurantIds),
  );

  const bills = openBills(db);
  const overdue: OpenBill[] = [...bills.receivables, ...bills.payables]
    .filter((b) => b.overdue)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 6);

  const count = (sql: string) => Number(db.value(sql));
  return {
    today: t,
    month: { from: monthFrom, to: t },
    money,
    overdueCount: outstanding.overdueCount,
    recentSales: listSales(db, { pageSize: 6 }).rows,
    recentPurchases: listPurchases(db, { pageSize: 6 }).rows,
    overdue,
    counts: {
      materials: count('SELECT COUNT(*) FROM materials'),
      services: count('SELECT COUNT(*) FROM services'),
      contacts: count('SELECT COUNT(*) FROM contacts'),
      sales: count('SELECT COUNT(*) FROM sales'),
    },
    restaurants: db.all<{ id: number; name: string }>(
      "SELECT id, name FROM services WHERE type = 'restaurant' AND is_active = 1 ORDER BY name COLLATE NOCASE",
    ),
  };
}
