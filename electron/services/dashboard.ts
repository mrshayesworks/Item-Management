import { addDays, bucketKeys, bucketLabel, startOfMonth } from '../../shared/dates';
import type { DashboardSummary, OpenBill } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { restaurantCost } from './analysis';
import { today } from './common';
import { openBills, outstandingTotals } from './payments';
import { listPurchases } from './purchases';
import { listSales } from './sales';

export function dashboardSummary(db: AppDatabase): DashboardSummary {
  const t = today();
  const monthFrom = startOfMonth(t);

  const month = db.get<{ cnt: number; revenue: number; normalCost: number }>(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(s.total), 0) AS revenue,
       COALESCE(SUM(CASE WHEN sv.type = 'normal' THEN s.material_cost ELSE 0 END), 0) AS normalCost
     FROM sales s JOIN services sv ON sv.id = s.service_id WHERE s.sale_date >= ? AND s.sale_date <= ?`,
    [monthFrom, t],
  ) ?? { cnt: 0, revenue: 0, normalCost: 0 };

  const restaurantIds = db.all<{ id: number }>("SELECT id FROM services WHERE type = 'restaurant'");
  const restaurantCostTotal = restaurantIds.reduce((sum, r) => sum + restaurantCost(db, r.id, monthFrom, t).cogs, 0);
  const materialCost = month.normalCost + restaurantCostTotal;

  const cash = (from: string, to: string) =>
    db.get<{ moneyIn: number; moneyOut: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) AS moneyIn,
         COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) AS moneyOut
       FROM payments WHERE payment_date >= ? AND payment_date <= ?`,
      [from, to],
    ) ?? { moneyIn: 0, moneyOut: 0 };
  const monthCash = cash(monthFrom, t);
  const todayCash = cash(t, t);
  const purchased = Number(
    db.value('SELECT COALESCE(SUM(total), 0) FROM purchases WHERE order_date >= ? AND order_date <= ?', [monthFrom, t]),
  );
  const todaySales = db.get<{ cnt: number; revenue: number }>(
    'SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS revenue FROM sales WHERE sale_date = ?',
    [t],
  ) ?? { cnt: 0, revenue: 0 };

  const seriesFrom = addDays(t, -29);
  const keys = bucketKeys(seriesFrom, t, 'day');
  const revenueByDay = new Map(
    db
      .all<{ d: string; v: number }>(
        'SELECT sale_date AS d, SUM(total) AS v FROM sales WHERE sale_date >= ? AND sale_date <= ? GROUP BY sale_date',
        [seriesFrom, t],
      )
      .map((r) => [r.d, r.v]),
  );
  const purchasedByDay = new Map(
    db
      .all<{ d: string; v: number }>(
        'SELECT order_date AS d, SUM(total) AS v FROM purchases WHERE order_date >= ? AND order_date <= ? GROUP BY order_date',
        [seriesFrom, t],
      )
      .map((r) => [r.d, r.v]),
  );
  const series = keys.map((key) => ({
    key,
    label: bucketLabel(key, 'day'),
    revenue: revenueByDay.get(key) ?? 0,
    purchased: purchasedByDay.get(key) ?? 0,
  }));

  const bills = openBills(db);
  const overdue: OpenBill[] = [...bills.receivables, ...bills.payables]
    .filter((b) => b.overdue)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 6);
  const outstanding = outstandingTotals(db, t);

  const count = (sql: string) => Number(db.value(sql));
  return {
    today: t,
    month: {
      from: monthFrom,
      to: t,
      revenue: month.revenue,
      materialCost,
      grossProfit: month.revenue - materialCost,
      moneyIn: monthCash.moneyIn,
      moneyOut: monthCash.moneyOut,
      salesCount: month.cnt,
      purchased,
    },
    todayStats: { revenue: todaySales.revenue, moneyIn: todayCash.moneyIn, moneyOut: todayCash.moneyOut, salesCount: todaySales.cnt },
    receivable: outstanding.receivable,
    payable: outstanding.payable,
    overdueCount: outstanding.overdueCount,
    series,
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
