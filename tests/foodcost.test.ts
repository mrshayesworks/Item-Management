import { beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../electron/db/database';
import { analysisOverview, restaurantAnalysis } from '../electron/services/analysis';
import { dailyFoodCostOf, foodCostLedger, restaurantFoodCost } from '../electron/services/foodcost';
import { createMaterial } from '../electron/services/materials';
import { createPurchase } from '../electron/services/purchases';
import { createSale } from '../electron/services/sales';
import { createService } from '../electron/services/services';
import { createStockCount, getStockCount, prepareStockCount } from '../electron/services/stock';
import { quantityUsed } from '../shared/money';
import { cents, newDb } from './helpers';

let db: AppDatabase;
let cafe: number;
let chicken: number;

beforeEach(async () => {
  db = await newDb();
  cafe = createService(db, { name: 'Café', type: 'restaurant', defaultPrice: 0 }).id;
  chicken = createMaterial(db, { name: 'Chicken', unit: 'kg', defaultServiceId: cafe }).id;
});

/** Chicken ordered for the café, at 5.00 a kg (so a count of 4 kg is worth 20.00). */
function buy(date: string, kg: number) {
  createPurchase(db, { materialId: chicken, serviceId: cafe, orderDate: date, quantity: kg, unitCost: cents(5), paymentMethod: 'cash', amountPaid: kg * cents(5) });
}
function sell(date: string, amount: number) {
  createSale(db, { serviceId: cafe, saleDate: date, quantity: 1, unitPrice: cents(amount), paymentMethod: 'cash', amountPaid: cents(amount) });
}
function count(date: string, kg: number) {
  return createStockCount(db, { serviceId: cafe, countDate: date, lines: [{ materialId: chicken, quantity: kg }] });
}
const foodCost = (from: string, to: string) => restaurantFoodCost(db, cafe, from, to);

describe('restaurant food cost from stock counts', () => {
  it('counts food bought after the last count at the next count, and estimates the sales after it', () => {
    buy('2026-01-02', 20); // 100.00
    sell('2026-01-10', 400);
    count('2026-01-31', 4); // 20.00 left: 100 − 20 = 80 used
    buy('2026-02-05', 10); // 50.00
    sell('2026-02-10', 300);
    count('2026-02-15', 6); // 30.00 left: 20 + 50 − 30 = 40 used
    buy('2026-02-20', 30); // 150.00 after the last count: still in stock as far as anyone knows
    sell('2026-02-25', 200);

    let feb = foodCost('2026-02-01', '2026-02-28');
    expect(feb).toMatchObject({ method: 'estimate', purchases: cents(200) });
    expect(feb.periods).toEqual([
      expect.objectContaining({ start: { date: '2026-01-31', value: cents(20) }, end: { date: '2026-02-15', value: cents(30) }, orders: cents(50), used: cents(40), sales: cents(300), partial: false }),
    ]);
    // The sales after the count at the food cost % of the last 4 weeks (or more) of counts: (80 + 40) ÷ (400 + 300).
    const rate = cents(120) / cents(700);
    expect(feb.uncounted).toEqual([
      { side: 'after', countDate: '2026-02-15', sales: cents(200), orders: cents(150), rate, rateFrom: '2026-01-02', rateTo: '2026-02-15', cost: Math.round(cents(200) * rate) },
    ]);
    // 40.00 + 34.29, not 20 + 200 − 30 = 190.00 as if all the food bought on 20 Feb had been used.
    expect(feb.cost).toBe(cents(40) + 3429);
    const report = restaurantAnalysis(db, { serviceId: cafe, from: '2026-02-01', to: '2026-02-28', groupBy: 'week' });
    expect(report).toMatchObject({ sales: cents(500), cogs: cents(74.29), grossProfit: cents(425.71), costMethod: 'estimate' });

    // The next count shows what was really used: 30 + 150 − 125 = 55.
    count('2026-02-28', 25);
    feb = foodCost('2026-02-01', '2026-02-28');
    expect(feb).toMatchObject({ method: 'inventory', cost: cents(95), uncounted: [] });
    expect(feb.periods.map((p) => [p.end.date, p.used, p.sales])).toEqual([
      ['2026-02-15', cents(40), cents(300)],
      ['2026-02-28', cents(55), cents(200)],
    ]);
    expect(restaurantAnalysis(db, { serviceId: cafe, from: '2026-02-01', to: '2026-02-28', groupBy: 'week' })).toMatchObject({
      cogs: cents(95),
      grossProfit: cents(405),
    });
  });

  it('shares the food used of a count period out by its sales when a report period cuts it', () => {
    buy('2026-02-27', 20);
    count('2026-02-28', 20); // nothing used yet
    sell('2026-03-05', 100);
    sell('2026-03-20', 300);
    count('2026-03-31', 4); // 100 − 20 = 80 used for 400 of sales

    expect(foodCost('2026-03-01', '2026-03-31').cost).toBe(cents(80));
    const firstHalf = foodCost('2026-03-01', '2026-03-14');
    expect(firstHalf.cost).toBe(cents(20));
    expect(firstHalf.periods).toEqual([expect.objectContaining({ used: cents(80), usedInReport: cents(20), salesInReport: cents(100), partial: true })]);
    // Before, the count of 28 Feb was the opening stock of any report starting in March: 100 − 20 = 80 for 300 of sales.
    expect(foodCost('2026-03-15', '2026-03-31').cost).toBe(cents(60));
    // No sales on the day of the count: no food cost that day.
    expect(foodCost('2026-03-31', '2026-03-31').cost).toBe(0);

    // A count period without sales (food thrown away) is shared out by its days.
    buy('2026-04-10', 10);
    count('2026-04-30', 10); // 20 + 50 − 50 = 20 used
    expect(foodCost('2026-04-01', '2026-04-15').cost).toBe(cents(10));
    expect(foodCost('2026-04-16', '2026-04-30').cost).toBe(cents(10));
  });

  it('takes the first count as the starting stock when nothing was bought before it', () => {
    buy('2026-05-01', 4); // bought on the day of the count: in it
    count('2026-05-01', 10); // 50.00: 6 kg were already there
    sell('2026-05-10', 500);
    buy('2026-05-12', 10);

    // One count only: the food cost of the sales after it is not known until the next count.
    expect(foodCost('2026-05-01', '2026-05-20')).toMatchObject({
      method: 'estimate',
      cost: 0,
      periods: [],
      uncounted: [{ side: 'after', countDate: '2026-05-01', sales: cents(500), orders: cents(50), rate: null, rateFrom: null, rateTo: null, cost: 0 }],
    });

    count('2026-05-31', 8); // 50 + 50 − 40 = 60 used (before: 0 + 70 − 40 = 30, the food already there left out)
    expect(foodCost('2026-05-01', '2026-05-31')).toMatchObject({ method: 'inventory', cost: cents(60), uncounted: [] });
  });

  it('takes the first count as the starting stock when it holds more than was bought before it, and estimates the sales before it', () => {
    buy('2026-06-03', 2); // 10.00
    sell('2026-06-05', 100);
    count('2026-06-10', 6); // 30.00: more than the 10.00 bought, so food was there before the first order
    sell('2026-06-15', 200);
    count('2026-06-30', 2); // 30 − 10 = 20 used for 200 of sales: 10 %
    const june = foodCost('2026-06-01', '2026-06-30');
    expect(june.periods.map((p) => [p.start?.date, p.end.date, p.used])).toEqual([['2026-06-10', '2026-06-30', cents(20)]]);
    expect(june.uncounted).toEqual([
      { side: 'before', countDate: '2026-06-10', sales: cents(100), orders: cents(10), rate: 0.1, rateFrom: '2026-06-11', rateTo: '2026-06-30', cost: cents(10) },
    ]);
    expect(june).toMatchObject({ method: 'estimate', cost: cents(30) });
  });

  it('uses the food bought while there is no stock count at all', () => {
    buy('2026-07-02', 10);
    sell('2026-07-03', 200);
    expect(foodCost('2026-07-01', '2026-07-31')).toEqual({ method: 'purchases', cost: cents(50), periods: [], uncounted: [], purchases: cents(50) });
  });

  it('shows the food cost by day in the charts, not the food bought', () => {
    buy('2026-01-02', 20);
    sell('2026-01-10', 400);
    count('2026-01-31', 4);
    buy('2026-02-05', 10);
    sell('2026-02-10', 300);
    count('2026-02-15', 6);
    buy('2026-02-20', 30);
    sell('2026-02-25', 200);

    let days = dailyFoodCostOf(foodCostLedger(db, cafe), '2026-02-01', '2026-02-28');
    expect([...days.keys()]).toEqual(['2026-02-10', '2026-02-25']);
    expect(days.get('2026-02-10')).toBeCloseTo(cents(40));
    expect(days.get('2026-02-25')).toBeCloseTo((cents(200) * cents(120)) / cents(700));

    const overview = analysisOverview(db, { from: '2026-02-01', to: '2026-02-28', groupBy: 'day' });
    expect(overview.services.find((s) => s.serviceId === cafe)).toMatchObject({ materialCost: cents(74.29), costMethod: 'estimate', purchased: cents(200) });
    const day = (d: string) => overview.series.find((s) => s.key === d);
    expect(day('2026-02-20')).toMatchObject({ purchased: cents(150), materialCost: 0, grossProfit: 0 });
    expect(day('2026-02-25')).toMatchObject({ revenue: cents(200), materialCost: 3429 });
    expect(overview.series.reduce((sum, s) => sum + s.materialCost, 0)).toBe(overview.totals.materialCost);

    count('2026-02-28', 25);
    days = dailyFoodCostOf(foodCostLedger(db, cafe), '2026-02-01', '2026-02-28');
    expect(days.get('2026-02-25')).toBeCloseTo(cents(55));
    const report = restaurantAnalysis(db, { serviceId: cafe, from: '2026-02-01', to: '2026-02-28', groupBy: 'week' });
    expect(report.series.reduce((sum, s) => sum + s.foodCost, 0)).toBe(report.cogs);
    expect(report.series.reduce((sum, s) => sum + s.purchases, 0)).toBe(report.purchases);
  });
});

describe('material used between two counts', () => {
  it('is the last count + bought since − counted now', () => {
    expect(quantityUsed(3.8, 3, 5)).toBe(1.8);
    // More than the last count and the orders: an order is missing (or the count is wrong).
    expect(quantityUsed(3.8, 0, 5)).toBe(-1.2);
    // First count of a material: what was bought before it − what is left.
    expect(quantityUsed(null, 10000, 9500)).toBe(500);
    // A first count holding more than was bought: food that was already there, nothing to tell.
    expect(quantityUsed(null, 0, 5)).toBeNull();
    expect(quantityUsed(2, 1, null)).toBeNull();
  });

  it('shows the last count and what was bought since for each counted material', () => {
    buy('2026-01-02', 20);
    count('2026-01-31', 4);
    buy('2026-02-05', 10);
    buy('2026-02-15', 2); // on the day of the count: in it
    const feb = count('2026-02-15', 6);
    buy('2026-02-16', 5); // after it
    expect(getStockCount(db, feb.id).lines).toEqual([
      expect.objectContaining({ materialName: 'Chicken', quantity: 6, lastCountQty: 4, lastCountDate: '2026-01-31', purchasedSince: 12 }),
    ]);
    expect(quantityUsed(4, 12, 6)).toBe(10);
    expect(prepareStockCount(db, { serviceId: cafe, date: '2026-02-28' })).toEqual([
      expect.objectContaining({ lastCountQty: 6, lastCountDate: '2026-02-15', purchasedSince: 5 }),
    ]);
  });
});
