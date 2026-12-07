import { beforeEach, describe, expect, it } from 'vitest';
import { loadSqlJs, openMemoryDatabase, type AppDatabase } from '../electron/db/database';
import { currentVersion, migrate } from '../electron/db/migrations';
import { analysisOverview, restaurantAnalysis } from '../electron/services/analysis';
import { createContact, getContact } from '../electron/services/contacts';
import {
  createCurrency,
  defaultCurrencyId,
  deleteCurrency,
  listCurrencies,
  makeDefaultCurrency,
  moneyIn,
  readCurrency,
  setCurrencyRates,
  updateCurrency,
} from '../electron/services/currencies';
import { dashboardSummary } from '../electron/services/dashboard';
import { createMaterial, getMaterial, listMaterials, priceAt } from '../electron/services/materials';
import { cashflowSummary, createPayment, listLedger, openBills, updatePayment } from '../electron/services/payments';
import { createPurchase, getPurchase, listPurchases, updatePurchase } from '../electron/services/purchases';
import { createSale, getSale, listSales, updateSale } from '../electron/services/sales';
import { createService, getService, listServices } from '../electron/services/services';
import { createStockCount, getStockCount, listStockCounts } from '../electron/services/stock';
import { WASM, cents, expectAppError, newDb } from './helpers';

let db: AppDatabase;

beforeEach(async () => {
  db = await newDb();
});

/** The example of the shop owner: a bus bought in rubles (1 ₽ = $0.01), sold in rubles; other things in dollars. */
function setup() {
  const usd = defaultCurrencyId(db);
  const rub = createCurrency(db, { code: 'RUB', symbol: '₽', position: 'after', decimals: 2, rate: 0.01 }).id;
  const seller = createContact(db, { name: 'Ivan Petrov', role: 'seller', company: 'Avto Trade' });
  const buyer = createContact(db, { name: 'Olga Smirnova', role: 'buyer' });
  const bus = createMaterial(db, { name: 'Bus', unit: 'pcs' }).id;
  const tyre = createMaterial(db, { name: 'Tyre', unit: 'pcs' }).id;
  createPurchase(db, {
    materialId: bus,
    supplierId: seller.id,
    orderDate: '2026-12-01',
    quantity: 2,
    unitCost: cents(70000),
    currencyId: rub,
    paymentMethod: 'cash',
    amountPaid: cents(140000),
  });
  createPurchase(db, { materialId: tyre, orderDate: '2026-12-01', quantity: 8, unitCost: cents(50), paymentMethod: 'cash', amountPaid: cents(400) });
  const wholeSale = createService(db, {
    name: 'Whole Sale',
    type: 'normal',
    unit: 'bus',
    defaultPrice: cents(150000),
    currencyId: rub,
    materials: [{ materialId: bus, quantity: 1 }],
  }).id;
  const repair = createService(db, { name: 'Repair', type: 'normal', defaultPrice: cents(300) }).id;
  return { usd, rub, seller, buyer, bus, tyre, wholeSale, repair };
}

const december = { from: '2026-12-01', to: '2026-12-31', groupBy: 'day' as const };

describe('currencies', () => {
  it('need an exchange rate when added, and every record keeps its currency and its rate', () => {
    const usd = defaultCurrencyId(db);
    const missing = expectAppError(() => createCurrency(db, { code: 'EUR', symbol: '€' }), 'VALIDATION');
    expect(missing.fields?.rate).toBe('Enter the exchange rate: the value of 1 EUR in USD.');
    expectAppError(() => createCurrency(db, { code: 'EUR', symbol: '€', rate: 0 }), 'VALIDATION');

    const { rub, seller, bus, wholeSale } = setup();
    expect(listCurrencies(db).map((c) => [c.code, c.rate, c.isDefault])).toEqual([
      ['USD', 1, true],
      ['RUB', 0.01, false],
    ]);
    const order = listPurchases(db, { materialId: bus }).rows[0];
    expect(order).toMatchObject({ currencyId: rub, rate: 0.01, total: cents(140000), paid: cents(140000) });
    expect(getPurchase(db, order.id).payments.map((p) => [p.currencyId, p.rate])).toEqual([[rub, 0.01]]);
    expect(priceAt(db, bus, '2026-12-04')).toEqual({ unitCost: cents(70000), currencyId: rub });
    expect(getService(db, wholeSale)).toMatchObject({ defaultPrice: cents(150000), currencyId: rub });
    // Totals are in dollars: the buses 140 000 ₽ = $1 400, the tyres $400.
    expect(getMaterial(db, bus)).toMatchObject({ currentPrice: cents(70000), currencyId: rub, purchasesTotal: cents(1400), unpaidTotal: 0 });
    expect(listPurchases(db, {}).summary).toEqual({ count: 2, total: cents(1800), paid: cents(1800), balance: 0 });

    // A new order without a currency: the currency the material was last bought in. A rate typed for it is kept.
    const again = createPurchase(db, {
      materialId: bus,
      supplierId: seller.id,
      orderDate: '2026-12-02',
      quantity: 1,
      unitCost: cents(71000),
      rate: 0.0105,
      paymentMethod: 'cash',
      amountPaid: 0,
    });
    expect(again).toMatchObject({ currencyId: rub, rate: 0.0105 });
    expect(listPurchases(db, {}).summary).toMatchObject({ total: cents(1800 + 745.5), balance: cents(745.5) });
    // An order in the main currency is always at 1, whatever is typed.
    expect(createPurchase(db, { materialId: bus, orderDate: '2026-12-02', quantity: 1, unitCost: cents(700), currencyId: usd, rate: 3, paymentMethod: 'cash', amountPaid: cents(700) }).rate).toBe(1);
    const bad = expectAppError(
      () => createPurchase(db, { materialId: bus, supplierId: seller.id, orderDate: '2026-12-02', quantity: 1, unitCost: cents(1), currencyId: rub, rate: -1, paymentMethod: 'cash', amountPaid: 0 }),
      'VALIDATION',
    );
    expect(bad.fields?.rate).toBe('Enter the exchange rate: a number above 0.');
    expect(moneyIn(db, rub, cents(1500))).toBe('1,500.00 ₽');
  });

  it('sell at the rate of the sale, with the material cost converted into the currency of the sale', () => {
    const { usd, rub, seller, buyer, bus, tyre, wholeSale } = setup();
    createPurchase(db, { materialId: bus, supplierId: seller.id, orderDate: '2026-12-02', quantity: 2, unitCost: cents(70000), paymentMethod: 'cash', amountPaid: cents(140000) });
    const sale = createSale(db, {
      serviceId: wholeSale,
      saleDate: '2026-12-04',
      buyerId: buyer.id,
      quantity: 2,
      unitPrice: cents(150000),
      paymentMethod: 'cash',
      amountPaid: cents(100000),
      materials: [{ materialId: bus, quantity: 2, unitCost: cents(70000) }],
    });
    expect(sale).toMatchObject({ currencyId: rub, rate: 0.01, total: cents(300000), materialCost: cents(140000), profit: cents(160000) });
    expect(getSale(db, sale.id).payments.map((p) => [p.amount, p.currencyId, p.rate])).toEqual([[cents(100000), rub, 0.01]]);
    // The rest is paid in rubles, at the rate of the sale; the message about what is owed is in rubles too.
    const err = expectAppError(
      () => createPayment(db, { saleId: sale.id, paymentDate: '2026-12-05', amount: cents(250000), method: 'cash' }),
      'VALIDATION',
    );
    expect(err.message).toContain('200,000.00 ₽');
    createPayment(db, { saleId: sale.id, paymentDate: '2026-12-05', amount: cents(200000), method: 'phone', rate: 0.5 });
    expect(getSale(db, sale.id)).toMatchObject({ status: 'paid', balance: 0 });
    expect(getSale(db, sale.id).payments.map((p) => p.rate)).toEqual([0.01, 0.01]);

    // The bus (bought in rubles) sold for dollars: its cost is converted at the rate of rubles (70 000 ₽ = $700).
    const inUsd = createSale(db, {
      serviceId: wholeSale,
      saleDate: '2026-12-04',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(2000),
      currencyId: usd,
      paymentMethod: 'cash',
      amountPaid: cents(2000),
      materials: [{ materialId: bus, quantity: 1, unitCost: cents(70000) }],
    });
    expect(inUsd).toMatchObject({ currencyId: usd, rate: 1, total: cents(2000), materialCost: cents(700), profit: cents(1300) });
    expect(getSale(db, inUsd.id).materials[0]).toMatchObject({ currencyId: rub, rate: 0.01, totalCost: cents(70000) });

    // A sale in rubles at a rate typed for it. The tyres, bought in dollars, cost $100 / 0.0125 = 8 000 ₽.
    const typed = createSale(db, {
      serviceId: wholeSale,
      saleDate: '2026-12-06',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(160000),
      rate: 0.0125,
      paymentMethod: 'bill',
      amountPaid: 0,
      materials: [
        { materialId: bus, quantity: 1, unitCost: cents(70000) },
        { materialId: tyre, quantity: 2, unitCost: cents(50) },
      ],
    });
    expect(typed).toMatchObject({ currencyId: rub, rate: 0.0125, materialCost: cents(78000), profit: cents(82000) });
    expect(getSale(db, typed.id).materials.map((m) => [m.currencyId, m.rate])).toEqual([
      [rub, 0.0125],
      [usd, 1],
    ]);

    // Totals in dollars, each sale at its own rate: $3 000 + $2 000 + $2 000.
    expect(listSales(db, {}).summary).toEqual({
      count: 3,
      total: cents(7000),
      paid: cents(5000),
      balance: cents(2000),
      materialCost: cents(1400 + 700 + 975),
      profit: cents(7000 - 3075),
    });
    const a = analysisOverview(db, december);
    expect(a.totals).toMatchObject({ revenue: cents(7000), materialCost: cents(3075), grossProfit: cents(3925), purchased: cents(3200), moneyIn: cents(5000) });
    expect(a.services.find((s) => s.serviceId === wholeSale)).toMatchObject({ salesCount: 3, received: cents(5000), outstanding: cents(2000) });
    expect(a.series.reduce((sum, b) => sum + b.revenue, 0)).toBe(cents(7000));
    expect(dashboardSummary(db).money.receivable).toBe(cents(2000));
  });

  it('use a new rate for new records only; an edit keeps the rate unless the currency changes or a rate is typed', () => {
    const { usd, rub, seller, buyer, bus, repair, wholeSale } = setup();
    const order = listPurchases(db, { materialId: bus }).rows[0];
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.02 });
    expect(readCurrency(db, rub).rate).toBe(0.02);
    const edit = { materialId: bus, supplierId: seller.id, orderDate: order.orderDate, quantity: 2, unitCost: cents(72000), paymentMethod: 'cash' as const };
    expect(updatePurchase(db, order.id, edit)).toMatchObject({ currencyId: rub, rate: 0.01, total: cents(144000) });
    // A typed rate replaces it, and the payments of the order follow.
    expect(updatePurchase(db, order.id, { ...edit, rate: 0.011 }).rate).toBe(0.011);
    expect(getPurchase(db, order.id).payments.map((p) => p.rate)).toEqual([0.011]);
    expect(createPurchase(db, { materialId: bus, supplierId: seller.id, orderDate: '2026-12-03', quantity: 1, unitCost: cents(70000), paymentMethod: 'cash', amountPaid: 0 }).rate).toBe(0.02);

    // A sale changed to another currency takes that currency's rate; its payments follow.
    const sale = createSale(db, { serviceId: repair, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(300), paymentMethod: 'cash', amountPaid: cents(100) });
    expect(sale).toMatchObject({ currencyId: usd, rate: 1 });
    const saleEdit = { serviceId: repair, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(30000), paymentMethod: 'cash' as const };
    expect(updateSale(db, sale.id, { ...saleEdit, currencyId: rub })).toMatchObject({ currencyId: rub, rate: 0.02, total: cents(30000) });
    expect(getSale(db, sale.id).payments.map((p) => [p.currencyId, p.rate])).toEqual([[rub, 0.02]]);
    // Without a currency and a rate, an edit keeps both, even after the rate of the currency changed.
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.03 });
    expect(updateSale(db, sale.id, saleEdit)).toMatchObject({ currencyId: rub, rate: 0.02 });

    // An edited sale keeps the rates of its materials (so its cost); a new sale uses the new rate.
    const withBus = { serviceId: wholeSale, saleDate: '2026-12-05', buyerId: buyer.id, quantity: 1, unitPrice: cents(2000), currencyId: usd, paymentMethod: 'cash' as const };
    const s2 = createSale(db, { ...withBus, amountPaid: 0, materials: [{ materialId: bus, quantity: 1, unitCost: cents(70000) }] });
    expect(s2.materialCost).toBe(cents(2100)); // 70 000 ₽ × 0.03
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.04 });
    expect(updateSale(db, s2.id, { ...withBus, unitPrice: cents(2500), materials: [{ materialId: bus, quantity: 1, unitCost: cents(70000) }] }).materialCost).toBe(cents(2100));
    expect(createSale(db, { ...withBus, amountPaid: 0, materials: [{ materialId: bus, quantity: 1, unitCost: cents(70000) }] }).materialCost).toBe(cents(2800));
  });

  it('record other income and expenses at a rate; ledger, cash flow, contacts and lists add up in the main currency', () => {
    const { usd, rub, seller, buyer, wholeSale } = setup();
    const transport = createPayment(db, { direction: 'out', paymentDate: '2026-12-03', amount: cents(5000), currencyId: rub, method: 'cash', category: 'Transport', contactId: seller.id });
    expect(transport).toMatchObject({ currencyId: rub, rate: 0.01 });
    const changed = updatePayment(db, transport.id, { direction: 'out', paymentDate: '2026-12-03', amount: cents(5000), currencyId: rub, rate: 0.012, method: 'cash', category: 'Transport', contactId: seller.id });
    expect(changed.rate).toBe(0.012);
    createPayment(db, { direction: 'out', paymentDate: '2026-12-03', amount: cents(20), method: 'bank', category: 'Bank charges' });
    createSale(db, { serviceId: wholeSale, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(150000), paymentMethod: 'bill', amountPaid: 0, dueDate: '2026-12-10' });

    // Out: the buses $1 400, the tyres $400, transport 5 000 ₽ × 0.012 = $60, bank charges $20.
    expect(listLedger(db, {}).totals).toEqual({ count: 4, moneyIn: 0, moneyOut: cents(1880), net: -cents(1880) });
    expect(openBills(db).receivables.map((b) => [b.currencyId, b.rate, b.balance])).toEqual([[rub, 0.01, cents(150000)]]);
    const cash = cashflowSummary(db, { ...december, groupBy: 'week' });
    expect(cash.receivable).toBe(cents(1500));
    expect(cash.totals).toMatchObject({ moneyOut: cents(1880), purchasesOut: cents(1800), otherOut: cents(80) });
    expect(cash.byMethod.find((m) => m.method === 'bank')?.moneyOut).toBe(cents(20));
    expect(getContact(db, seller.id).balance).toMatchObject({ purchasesTotal: cents(1400), paid: cents(1400), payable: 0, otherOut: cents(60) });
    expect(getContact(db, buyer.id).balance).toMatchObject({ salesTotal: cents(1500), received: 0, receivable: cents(1500) });
    expect(listServices(db, {}).find((s) => s.id === wholeSale)?.revenueTotal).toBe(cents(1500));
    expect(listMaterials(db, {}).find((m) => m.name === 'Tyre')).toMatchObject({ currencyId: usd, purchasesTotal: cents(400), unpaidTotal: 0 });
  });

  it('value stock counts at the rate of the count and analyse a restaurant in the main currency', () => {
    const rub = createCurrency(db, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.01 }).id;
    const cafe = createService(db, { name: 'Café', type: 'restaurant', defaultPrice: 0, currencyId: rub }).id;
    const flour = createMaterial(db, { name: 'Flour', unit: 'kg', defaultServiceId: cafe }).id;
    const coffee = createMaterial(db, { name: 'Coffee', unit: 'kg', defaultServiceId: cafe }).id;
    createPurchase(db, { materialId: flour, serviceId: cafe, orderDate: '2026-11-02', quantity: 10, unitCost: cents(60), currencyId: rub, paymentMethod: 'cash', amountPaid: cents(600) });
    createPurchase(db, { materialId: coffee, serviceId: cafe, orderDate: '2026-11-02', quantity: 2, unitCost: cents(20), paymentMethod: 'cash', amountPaid: cents(40) });
    createSale(db, { serviceId: cafe, saleDate: '2026-11-10', quantity: 1, unitPrice: cents(2000), paymentMethod: 'cash', amountPaid: cents(2000) });
    const count = createStockCount(db, {
      serviceId: cafe,
      countDate: '2026-11-30',
      lines: [
        { materialId: flour, quantity: 4 },
        { materialId: coffee, quantity: 1 },
      ],
    });
    // 4 kg × 60 ₽ = 240 ₽ = $2.40, and 1 kg of coffee $20.
    expect(count.value).toBe(cents(22.4));
    expect(getStockCount(db, count.id).lines.map((l) => [l.materialName, l.currencyId, l.rate])).toEqual([
      ['Coffee', defaultCurrencyId(db), 1],
      ['Flour', rub, 0.01],
    ]);
    // A later rate does not change the count.
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.02 });
    expect(listStockCounts(db, { serviceId: cafe })[0].value).toBe(cents(22.4));
    // Nothing was bought before November → opening 0; 0 + $46 − $22.40 = $23.60 of food cost for $20 of sales.
    const r = restaurantAnalysis(db, { serviceId: cafe, from: '2026-11-01', to: '2026-11-30', groupBy: 'week' });
    expect(r).toMatchObject({ sales: cents(20), purchases: cents(46), cogs: cents(23.6), costMethod: 'inventory' });
  });

  it('can make another currency the main one: rates and records are converted, the business stays the same', () => {
    const { usd, rub, buyer, bus, tyre, wholeSale } = setup();
    const sale = createSale(db, {
      serviceId: wholeSale,
      saleDate: '2026-12-04',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(150000),
      paymentMethod: 'cash',
      amountPaid: cents(150000),
      materials: [{ materialId: bus, quantity: 1, unitCost: cents(70000) }],
    });
    createCurrency(db, { code: 'EUR', symbol: '€', rate: 1.25 });
    const before = analysisOverview(db, december).totals;
    expect(before).toMatchObject({ revenue: cents(1500), materialCost: cents(700), purchased: cents(1800) });

    expect(makeDefaultCurrency(db, rub)).toMatchObject({ code: 'RUB', isDefault: true, rate: 1 });
    expect(defaultCurrencyId(db)).toBe(rub);
    const rates = Object.fromEntries(listCurrencies(db).map((c) => [c.code, c.rate]));
    expect(rates.RUB).toBe(1);
    expect(rates.USD).toBeCloseTo(100, 9);
    expect(rates.EUR).toBeCloseTo(125, 9);
    // Records in rubles are worth their amount; those in dollars 100 ₽ for $1.
    expect(getSale(db, sale.id)).toMatchObject({ rate: 1, materialCost: cents(70000) });
    expect(listPurchases(db, { materialId: tyre }).rows[0].rate).toBeCloseTo(100, 9);
    const after = analysisOverview(db, december).totals;
    expect(after).toMatchObject({ revenue: before.revenue * 100, materialCost: before.materialCost * 100, purchased: before.purchased * 100 });

    // Back to dollars from the currency form (1 $ = 100 ₽).
    updateCurrency(db, usd, { code: 'USD', symbol: '$', rate: 100, isDefault: true });
    expect(defaultCurrencyId(db)).toBe(usd);
    expect(readCurrency(db, rub).rate).toBeCloseTo(0.01, 12);
    expect(analysisOverview(db, december).totals).toMatchObject({ revenue: before.revenue, materialCost: before.materialCost, purchased: before.purchased });
  });

  it('can be added, changed, hidden and deleted when unused; the default one stays and is worth 1', () => {
    const { usd, rub } = setup();
    expectAppError(() => createCurrency(db, { code: 'rub', rate: 0.01 }), 'DUPLICATE');
    expectAppError(() => createCurrency(db, { code: '', rate: 1 }), 'VALIDATION');
    const krw = createCurrency(db, { code: 'krw', symbol: '₩', decimals: 0, rate: 0.00075 });
    expect(krw).toMatchObject({ code: 'KRW', symbol: '₩', decimals: 0, rate: 0.00075, isActive: true, isDefault: false, useCount: 0 });
    expectAppError(() => updateCurrency(db, krw.id, { code: 'KRW', symbol: '₩', decimals: 0 }), 'VALIDATION');
    expect(updateCurrency(db, krw.id, { code: 'KRW', symbol: '₩', decimals: 0, rate: 0.0007, isActive: false })).toMatchObject({ isActive: false, rate: 0.0007 });
    deleteCurrency(db, krw.id);
    // Used by orders: cannot be deleted. The default currency can be neither deleted nor hidden.
    expectAppError(() => deleteCurrency(db, rub), 'CONFLICT');
    expectAppError(() => deleteCurrency(db, usd), 'CONFLICT');
    expectAppError(() => updateCurrency(db, usd, { code: 'USD', symbol: '$', isActive: false }), 'VALIDATION');
    expect(updateCurrency(db, usd, { code: 'USD', symbol: 'US$', rate: 5 })).toMatchObject({ symbol: 'US$', rate: 1 });
    // Another default currency, with its rate in the old one.
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', rate: 0.01, isDefault: true });
    expect(defaultCurrencyId(db)).toBe(rub);
    expect(listCurrencies(db)[0]).toMatchObject({ code: 'RUB', isDefault: true, rate: 1 });
    expect(createService(db, { name: 'Delivery', type: 'normal', defaultPrice: cents(10) }).currencyId).toBe(rub);
  });
});

describe('upgrading a database of version 4 (currencies without rates)', () => {
  it('keeps the main currency at 1, asks for the other rates, and maps the payment methods to the four ways', async () => {
    const SQL = await loadSqlJs(WASM);
    const old = openMemoryDatabase(SQL);
    migrate(old, 4);
    const now = '2026-12-01T10:00:00.000Z';
    const usd = Number(old.value('SELECT id FROM currencies'));
    old.exec(`
      INSERT INTO currencies (id, code, code_key, symbol, position, decimals, is_active, created_at, updated_at)
        VALUES (7, 'RUB', 'rub', '₽', 'after', 2, 1, '${now}', '${now}');
      INSERT INTO services (id, name, name_key, type, default_price, currency_id, created_at, updated_at)
        VALUES (1, 'Whole Sale', 'whole sale', 'normal', 0, 7, '${now}', '${now}');
      INSERT INTO materials (id, name, name_key, unit, created_at, updated_at) VALUES (1, 'Bus', 'bus', 'pcs', '${now}', '${now}');
      INSERT INTO purchases (id, material_id, order_date, quantity, unit_cost, total, payment_method, currency_id, created_at, updated_at)
        VALUES (1, 1, '2026-11-01', 1, 7000000, 7000000, 'card', 7, '${now}', '${now}');
      INSERT INTO material_prices (material_id, effective_date, unit_cost, source, purchase_id, currency_id, created_at)
        VALUES (1, '2026-11-01', 7000000, 'purchase', 1, 7, '${now}');
      -- A sale in rubles, and a sale in dollars of a bus bought in rubles (its cost was kept apart in version 4).
      INSERT INTO sales (id, service_id, sale_date, quantity, unit_price, discount, total, material_cost, payment_method, currency_id, created_at, updated_at)
        VALUES (1, 1, '2026-11-05', 1, 15000000, 0, 15000000, 7000000, 'mobile', 7, '${now}', '${now}'),
               (2, 1, '2026-11-06', 1, 200000, 0, 200000, 0, 'check', ${usd}, '${now}', '${now}');
      INSERT INTO sale_materials (sale_id, material_id, quantity, unit_cost, total_cost, currency_id)
        VALUES (1, 1, 1, 7000000, 7000000, 7), (2, 1, 1, 7000000, 7000000, 7);
      INSERT INTO payments (direction, payment_date, amount, method, purchase_id, currency_id, created_at)
        VALUES ('out', '2026-11-01', 7000000, 'card', 1, 7, '${now}');
      INSERT INTO payments (direction, payment_date, amount, method, sale_id, currency_id, created_at)
        VALUES ('in', '2026-11-05', 15000000, 'mobile', 1, 7, '${now}'), ('in', '2026-11-06', 200000, 'check', 2, ${usd}, '${now}');
      INSERT INTO payments (direction, payment_date, amount, method, category, currency_id, created_at)
        VALUES ('out', '2026-11-07', 500000, 'other', 'Rent', 7, '${now}');
    `);
    migrate(old);
    expect(currentVersion(old)).toBe(5);
    db = old;

    expect(listCurrencies(db).map((c) => [c.code, c.rate, c.isDefault])).toEqual([
      ['USD', 1, true],
      ['RUB', null, false],
    ]);
    expect(db.all('SELECT DISTINCT method FROM payments ORDER BY method')).toEqual([{ method: 'bank' }, { method: 'cash' }, { method: 'phone' }]);
    expect(getSale(db, 1)).toMatchObject({ paymentMethod: 'phone', rate: null });
    expect(getSale(db, 2)).toMatchObject({ paymentMethod: 'bank', rate: 1, materialCost: 0 });
    expect(getPurchase(db, 1)).toMatchObject({ paymentMethod: 'bank', rate: null });
    // Until the rate is known, records in rubles are left out of the totals.
    const nov = { from: '2026-11-01', to: '2026-11-30', groupBy: 'day' as const };
    expect(analysisOverview(db, nov).totals).toMatchObject({ revenue: 200000, materialCost: 0, purchased: 0, moneyIn: 200000, moneyOut: 0 });
    const err = expectAppError(() => makeDefaultCurrency(db, 7), 'VALIDATION');
    expect(err.message).toBe('Set the exchange rate of RUB first.');
    expectAppError(() => setCurrencyRates(db, [{ currencyId: 7, rate: 0 }]), 'VALIDATION');

    // The rate typed after the login: every record in rubles takes it, and the cost of the dollar sale is known.
    expect(setCurrencyRates(db, [{ currencyId: 7, rate: 0.01 }]).map((c) => c.rate)).toEqual([1, 0.01]);
    expect(Number(db.value('SELECT COUNT(*) FROM payments WHERE rate IS NULL'))).toBe(0);
    expect(getSale(db, 1)).toMatchObject({ rate: 0.01, materialCost: 7000000 });
    expect(getSale(db, 2)).toMatchObject({ materialCost: 70000, profit: 130000 });
    expect(analysisOverview(db, nov).totals).toMatchObject({
      revenue: 150000 + 200000,
      materialCost: 70000 + 70000,
      purchased: 70000,
      moneyIn: 350000,
      moneyOut: 70000 + 5000,
    });
  });
});

describe('upgrading a database of version 3 (sales in other currencies at a rate)', () => {
  it('keeps the rates of version 3 for each currency and each sale', async () => {
    const SQL = await loadSqlJs(WASM);
    const old = openMemoryDatabase(SQL);
    migrate(old, 3);
    const now = '2026-12-01T10:00:00.000Z';
    old.exec(`
      INSERT INTO settings (key, value) VALUES ('currencySymbol', '"₽"'), ('currencyPosition', '"after"'), ('currencyDecimals', '0');
      INSERT INTO currencies (id, code, code_key, symbol, position, decimals, rate, is_active, created_at, updated_at)
        VALUES (1, 'EUR', 'eur', '€', 'before', 2, 100, 1, '${now}', '${now}');
      INSERT INTO contacts (id, name, name_key, role, created_at, updated_at) VALUES (1, 'Anna', 'anna', 'buyer', '${now}', '${now}');
      INSERT INTO services (id, name, name_key, type, default_price, created_at, updated_at) VALUES (1, 'Tour', 'tour', 'normal', 500000, '${now}', '${now}');
      INSERT INTO materials (id, name, name_key, unit, created_at, updated_at) VALUES (1, 'Ticket', 'ticket', 'pcs', '${now}', '${now}');
      INSERT INTO purchases (id, material_id, order_date, quantity, unit_cost, total, payment_method, created_at, updated_at)
        VALUES (1, 1, '2026-11-01', 2, 100000, 200000, 'cash', '${now}', '${now}');
      INSERT INTO material_prices (material_id, effective_date, unit_cost, source, purchase_id, created_at) VALUES (1, '2026-11-01', 100000, 'purchase', 1, '${now}');
      -- A sale in rubles, and a sale in euros at 100 ₽ for 1 € (2 × €60 = €120 = 12 000 ₽).
      INSERT INTO sales (id, service_id, sale_date, buyer_id, quantity, unit_price, discount, total, material_cost, payment_method, created_at, updated_at)
        VALUES (1, 1, '2026-11-05', 1, 1, 500000, 0, 500000, 100000, 'card', '${now}', '${now}');
      INSERT INTO sales (id, service_id, sale_date, buyer_id, quantity, unit_price, discount, total, material_cost, payment_method, created_at, updated_at,
          currency_id, fx_rate, fx_unit_price, fx_discount, fx_total)
        VALUES (2, 1, '2026-11-06', 1, 2, 600000, 0, 1200000, 100000, 'bank', '${now}', '${now}', 1, 100, 6000, 0, 12000);
      INSERT INTO sale_materials (sale_id, material_id, quantity, unit_cost, total_cost) VALUES (1, 1, 1, 100000, 100000), (2, 1, 1, 100000, 100000);
      INSERT INTO payments (direction, payment_date, amount, method, sale_id, created_at) VALUES ('in', '2026-11-05', 500000, 'card', 1, '${now}');
      INSERT INTO payments (direction, payment_date, amount, method, sale_id, created_at, fx_amount) VALUES ('in', '2026-11-06', 500000, 'bank', 2, '${now}', 5000);
      INSERT INTO payments (direction, payment_date, amount, method, category, created_at) VALUES ('out', '2026-11-07', 30000, 'cash', 'Rent', '${now}');
    `);
    migrate(old);
    expect(currentVersion(old)).toBe(5);
    db = old;
    const [rub, eur] = listCurrencies(db);
    expect(rub).toMatchObject({ code: 'RUB', symbol: '₽', position: 'after', decimals: 0, isDefault: true, rate: 1 });
    expect(eur).toMatchObject({ code: 'EUR', isDefault: false, rate: 100 });
    expect(db.all("SELECT key FROM settings WHERE key LIKE 'currency%'")).toEqual([]);
    expect(db.all("SELECT name FROM pragma_table_info('sales') WHERE name LIKE 'fx_%'")).toEqual([]);
    expect(db.all("SELECT name FROM sqlite_master WHERE name = 'v3_rates'")).toEqual([]);

    expect(getSale(db, 1)).toMatchObject({ currencyId: rub.id, rate: 1, total: 500000, materialCost: 100000, profit: 400000, status: 'paid', paymentMethod: 'bank' });
    // The euro sale keeps what was typed in euros and its rate; the ticket, bought in rubles, cost €10 at that rate.
    const euroSale = getSale(db, 2);
    expect(euroSale).toMatchObject({ currencyId: eur.id, rate: 100, unitPrice: 6000, total: 12000, paid: 5000, balance: 7000, materialCost: 1000, profit: 11000 });
    expect(euroSale.payments.map((p) => [p.amount, p.currencyId, p.rate])).toEqual([[5000, eur.id, 100]]);
    // Totals in rubles again: 5 000 ₽ + €50 × 100 in, 300 ₽ out. No rate is missing, so nothing is asked.
    expect(listLedger(db, {}).totals).toMatchObject({ moneyIn: 1000000, moneyOut: 30000 });
    expect(listCurrencies(db).filter((c) => !c.rate)).toEqual([]);
    expect(priceAt(db, 1, '2026-11-10')).toEqual({ unitCost: 100000, currencyId: rub.id });
    expect(getService(db, 1).currencyId).toBe(rub.id);
  });
});
