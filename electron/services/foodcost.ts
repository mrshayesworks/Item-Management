import { addDays, diffDays, maxDate, minDate } from '../../shared/dates';
import type { FoodCostPeriod, FoodCostUncounted } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { inMain } from './currencies';

/*
 * The food cost of a restaurant service, from its stock counts (the periodic-inventory method of restaurant
 * accounting). A count period runs from one stock count to the next:
 *
 *   Food used = stock at the first count + food ordered in between − stock at the next count
 *
 * - The food used in a count period belongs to the sales made in it. When a report period cuts a count period, its
 *   food used is shared out by the sales on each side (by the days when it had no sales).
 * - Food ordered after the last count is not a cost yet: it is in stock until the next count shows how much of it
 *   was used. The sales after the last count get an estimated food cost: their amount × the food cost % of the
 *   last count periods (at least 4 weeks of them, when there are). The next count replaces the estimate with the
 *   food really used. Without any food cost % yet, their food cost stays unknown (0) until the next count.
 * - Before the first count the stock is taken as empty before the first order, so the first count period runs from
 *   the first order to the first count. When nothing was ordered before the first count, or the first count holds
 *   more than everything ordered before it (there was food before the first order), the first count is the
 *   starting stock instead, and sales before it are estimated like the sales after the last count.
 * - Without any stock count, the food cost is the food ordered for the restaurant (by order date).
 *
 * In the main currency: each order and sale at its own rate, each counted material at the rate of the count.
 * The day of a count belongs to the period it ends: the count is made after closing, and the food ordered that day
 * is in it.
 */

/** Amounts by day, oldest first: [date, amount in the main currency]. */
type Days = [string, number][];

/** What the food cost of one restaurant is calculated from. */
export interface FoodCostLedger {
  /** The stock counts, oldest first, with their value. */
  counts: { date: string; value: number }[];
  orders: Days;
  sales: Days;
}

interface Period {
  start: { date: string; value: number } | null;
  end: { date: string; value: number };
  firstDay: string;
  orders: number;
  sales: number;
  used: number;
}

/** A food cost % and the days it was measured on. */
interface Rate {
  rate: number;
  from: string;
  to: string;
}

/** The time of a restaurant cut into count periods, and the days no count period covers. */
interface Timeline {
  periods: Period[];
  /** Days up to `last` are before the first count period; their sales are estimated at `rate`. */
  before: { last: string; countDate: string; rate: Rate | null };
  /** Days from `first` on are after the last count; their sales are estimated at `rate`. */
  after: { first: string; countDate: string; rate: Rate | null };
}

export interface FoodCost {
  method: 'inventory' | 'estimate' | 'purchases';
  /** The food cost of the report period. */
  cost: number;
  periods: FoodCostPeriod[];
  uncounted: FoodCostUncounted[];
  /** The food ordered in the report period. */
  purchases: number;
}

/** The food cost % is measured on the last count periods covering at least this many days. */
const RATE_DAYS = 28;

export function foodCostLedger(db: AppDatabase, serviceId: number): FoodCostLedger {
  const counts = db.all<{ date: string; value: number }>(
    `SELECT c.count_date AS date,
       (SELECT COALESCE(SUM(${inMain('l.value', 'l.rate')}), 0) FROM stock_count_lines l WHERE l.stock_count_id = c.id) AS value
     FROM stock_counts c WHERE c.service_id = ? ORDER BY c.count_date, c.id`,
    [serviceId],
  );
  const byDay = (table: 'purchases' | 'sales', day: 'order_date' | 'sale_date'): Days =>
    db
      .all<{ d: string; v: number }>(
        `SELECT ${day} AS d, COALESCE(SUM(${inMain('total', 'rate')}), 0) AS v FROM ${table}
         WHERE service_id = ? GROUP BY ${day} ORDER BY ${day}`,
        [serviceId],
      )
      .map((r) => [r.d, r.v]);
  return {
    // One count a day (the program allows no more; the last one if there ever were two).
    counts: counts.filter((c, i) => counts[i + 1]?.date !== c.date),
    orders: byDay('purchases', 'order_date'),
    sales: byDay('sales', 'sale_date'),
  };
}

/** The sum of the amounts from `first` to `last` (both included; null: no limit). */
function sumDays(days: Days, first: string | null, last: string | null): number {
  let sum = 0;
  for (const [d, v] of days) {
    if (last !== null && d > last) break;
    if (first === null || d >= first) sum += v;
  }
  return sum;
}

function length(first: string, last: string): number {
  return diffDays(first, last) + 1;
}

/** The food cost % of the count periods nearest to one end (at least RATE_DAYS of them, with sales). */
function rateNear(periods: Period[], end: 'first' | 'last'): Rate | null {
  const list = end === 'last' ? [...periods].reverse() : periods;
  let used = 0;
  let sales = 0;
  let days = 0;
  let from = '';
  let to = '';
  for (const p of list) {
    used += p.used;
    sales += p.sales;
    days += length(p.firstDay, p.end.date);
    if (!to || p.end.date > to) to = p.end.date;
    if (!from || p.firstDay < from) from = p.firstDay;
    if (days >= RATE_DAYS && sales > 0) break;
  }
  return sales > 0 ? { rate: Math.max(0, used / sales), from, to } : null;
}

function timeline(l: FoodCostLedger): Timeline | null {
  const { counts, orders, sales } = l;
  if (!counts.length) return null;
  const periods: Period[] = [];
  const first = counts[0];
  const firstOrder = orders[0]?.[0];
  if (firstOrder !== undefined && firstOrder < first.date) {
    const ordered = sumDays(orders, null, first.date);
    if (ordered >= first.value) {
      periods.push({ start: null, end: first, firstDay: firstOrder, orders: ordered, sales: sumDays(sales, firstOrder, first.date), used: ordered - first.value });
    }
  }
  for (let k = 1; k < counts.length; k++) {
    const start = counts[k - 1];
    const end = counts[k];
    const firstDay = addDays(start.date, 1);
    const ordered = sumDays(orders, firstDay, end.date);
    periods.push({ start, end, firstDay, orders: ordered, sales: sumDays(sales, firstDay, end.date), used: start.value + ordered - end.value });
  }
  const last = counts[counts.length - 1];
  return {
    periods,
    before: { last: periods.length ? addDays(periods[0].firstDay, -1) : first.date, countDate: first.date, rate: rateNear(periods, 'first') },
    after: { first: addDays(last.date, 1), countDate: last.date, rate: rateNear(periods, 'last') },
  };
}

/** The food cost of a restaurant from `from` to `to`, and how it was found. */
export function foodCostOf(l: FoodCostLedger, from: string, to: string): FoodCost {
  const purchases = sumDays(l.orders, from, to);
  const time = timeline(l);
  if (!time) return { method: 'purchases', cost: purchases, periods: [], uncounted: [], purchases };
  let cost = 0;
  const periods: FoodCostPeriod[] = [];
  for (const p of time.periods) {
    const a = maxDate(from, p.firstDay);
    const b = minDate(to, p.end.date);
    if (a > b) continue;
    const partial = a !== p.firstDay || b !== p.end.date;
    const salesInReport = partial ? sumDays(l.sales, a, b) : p.sales;
    const share = !partial ? 1 : p.sales > 0 ? salesInReport / p.sales : length(a, b) / length(p.firstDay, p.end.date);
    const usedInReport = Math.round(p.used * share);
    cost += usedInReport;
    periods.push({ ...p, usedInReport, salesInReport, partial });
  }
  const uncounted: FoodCost['uncounted'] = [];
  const estimate = (side: 'before' | 'after', countDate: string, a: string, b: string, rate: Rate | null) => {
    if (a > b) return;
    const sales = sumDays(l.sales, a, b);
    const orders = sumDays(l.orders, a, b);
    // Food ordered before the first count is in it; food ordered after the last count waits for the next count.
    if (!sales && (side === 'before' || !orders)) return;
    const part = rate ? Math.round(sales * rate.rate) : 0;
    cost += part;
    uncounted.push({ side, countDate, sales, orders, rate: rate?.rate ?? null, cost: part, rateFrom: rate?.from ?? null, rateTo: rate?.to ?? null });
  };
  estimate('before', time.before.countDate, from, minDate(to, time.before.last), time.before.rate);
  estimate('after', time.after.countDate, maxDate(from, time.after.first), to, time.after.rate);
  return { method: uncounted.some((u) => u.sales) ? 'estimate' : 'inventory', cost, periods, uncounted, purchases };
}

/** The food cost of each day from `from` to `to` (days without food cost are left out), for charts. */
export function dailyFoodCostOf(l: FoodCostLedger, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  const put = (day: string, amount: number) => {
    if (amount) out.set(day, (out.get(day) ?? 0) + amount);
  };
  const time = timeline(l);
  if (!time) {
    for (const [d, v] of l.orders) if (d >= from && d <= to) put(d, v);
    return out;
  }
  for (const p of time.periods) {
    const a = maxDate(from, p.firstDay);
    const b = minDate(to, p.end.date);
    if (a > b) continue;
    if (p.sales > 0) {
      for (const [d, v] of l.sales) if (d >= a && d <= b) put(d, (p.used * v) / p.sales);
    } else {
      const perDay = p.used / length(p.firstDay, p.end.date);
      for (let d = a; d <= b; d = addDays(d, 1)) put(d, perDay);
    }
  }
  const estimate = (a: string, b: string, rate: Rate | null) => {
    if (rate) for (const [d, v] of l.sales) if (d >= a && d <= b) put(d, v * rate.rate);
  };
  estimate(from, minDate(to, time.before.last), time.before.rate);
  estimate(maxDate(from, time.after.first), to, time.after.rate);
  return out;
}

/** The food cost of a restaurant service from `from` to `to`. */
export function restaurantFoodCost(db: AppDatabase, serviceId: number, from: string, to: string): FoodCost {
  return foodCostOf(foodCostLedger(db, serviceId), from, to);
}
