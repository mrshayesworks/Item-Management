import { addDays, bucketKeys, bucketLabel, startOfMonth } from '../../shared/dates';
import type { DashboardMoney, DashboardSummary, OpenBill } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { today } from './common';
import { inMain } from './currencies';
import { restaurantFoodCost } from './foodcost';
import { openBills, outstandingTotals } from './payments';
import { listPurchases } from './purchases';
import { listSales } from './sales';

/** SQL: the sum of an amount in the main currency (0 when there is nothing). */
function sumMain(amount: string, rate = 'rate'): string {
  return `COALESCE(SUM(${inMain(amount, rate)}), 0)`;
}

/** The figures of the home page, in the main currency (each record at its own rate). */
function homeFigures(
  db: AppDatabase,
  t: string,
  monthFrom: string,
  outstanding: { receivable: number; payable: number },
): DashboardMoney {
  const month = db.get<{ cnt: number; revenue: number }>(
    `SELECT COUNT(*) AS cnt, ${sumMain('total')} AS revenue FROM sales WHERE sale_date >= ? AND sale_date <= ?`,
    [monthFrom, t],
  ) ?? { cnt: 0, revenue: 0 };
  // Materials used by the normal services' sales this month, and the restaurants' food cost (from their stock
  // counts: food ordered after the last count is not a cost yet).
  const normalCost = Number(
    db.value(
      `SELECT ${sumMain('s.material_cost', 's.rate')} FROM sales s JOIN services sv ON sv.id = s.service_id
       WHERE s.sale_date >= ? AND s.sale_date <= ? AND sv.type = 'normal'`,
      [monthFrom, t],
    ),
  );
  const restaurantIds = db.all<{ id: number }>("SELECT id FROM services WHERE type = 'restaurant'").map((r) => r.id);
  const materialCost = normalCost + restaurantIds.reduce((sum, id) => sum + restaurantFoodCost(db, id, monthFrom, t).cost, 0);

  const cash = (from: string, to: string) =>
    db.get<{ moneyIn: number; moneyOut: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN ${inMain('amount', 'rate')} ELSE 0 END), 0) AS moneyIn,
         COALESCE(SUM(CASE WHEN direction = 'out' THEN ${inMain('amount', 'rate')} ELSE 0 END), 0) AS moneyOut
       FROM payments WHERE payment_date >= ? AND payment_date <= ?`,
      [from, to],
    ) ?? { moneyIn: 0, moneyOut: 0 };
  const monthCash = cash(monthFrom, t);
  const todayCash = cash(t, t);
  const purchased = Number(
    db.value(`SELECT ${sumMain('total')} FROM purchases WHERE order_date >= ? AND order_date <= ?`, [monthFrom, t]),
  );
  const todaySales = db.get<{ cnt: number; revenue: number }>(
    `SELECT COUNT(*) AS cnt, ${sumMain('total')} AS revenue FROM sales WHERE sale_date = ?`,
    [t],
  ) ?? { cnt: 0, revenue: 0 };

  const seriesFrom = addDays(t, -29);
  const byDay = (sql: string) => new Map(db.all<{ d: string; v: number }>(sql, [seriesFrom, t]).map((r) => [r.d, r.v]));
  const revenueByDay = byDay(
    `SELECT sale_date AS d, ${sumMain('total')} AS v FROM sales WHERE sale_date >= ? AND sale_date <= ? GROUP BY sale_date`,
  );
  const purchasedByDay = byDay(
    `SELECT order_date AS d, ${sumMain('total')} AS v FROM purchases WHERE order_date >= ? AND order_date <= ? GROUP BY order_date`,
  );
  const series = bucketKeys(seriesFrom, t, 'day').map((key) => ({
    key,
    label: bucketLabel(key, 'day'),
    revenue: revenueByDay.get(key) ?? 0,
    purchased: purchasedByDay.get(key) ?? 0,
  }));

  return {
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
    receivable: outstanding.receivable,
    payable: outstanding.payable,
    series,
  };
}

export function dashboardSummary(db: AppDatabase): DashboardSummary {
  const t = today();
  const monthFrom = startOfMonth(t);
  const outstanding = outstandingTotals(db, t);

  const bills = openBills(db);
  const overdue: OpenBill[] = [...bills.receivables, ...bills.payables]
    .filter((b) => b.overdue)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 6);

  const count = (sql: string) => Number(db.value(sql));
  return {
    today: t,
    month: { from: monthFrom, to: t },
    money: homeFigures(db, t, monthFrom, outstanding),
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
