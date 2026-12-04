import { beforeEach, describe, expect, it } from 'vitest';
import { loadSqlJs, openMemoryDatabase, type AppDatabase } from '../electron/db/database';
import { currentVersion, migrate } from '../electron/db/migrations';
import { analysisOverview, restaurantAnalysis } from '../electron/services/analysis';
import { createContact, getContact } from '../electron/services/contacts';
import { createCurrency, defaultCurrencyId, deleteCurrency, listCurrencies, moneyIn, updateCurrency } from '../electron/services/currencies';
import { dashboardSummary } from '../electron/services/dashboard';
import { createMaterial, getMaterial, listMaterials, priceAt } from '../electron/services/materials';
import { cashflowSummary, createPayment, listLedger, openBills } from '../electron/services/payments';
import { createPurchase, getPurchase, listPurchases, updatePurchase } from '../electron/services/purchases';
import { createSale, getSale, listSales, updateSale } from '../electron/services/sales';
import { createService, getService, listServices } from '../electron/services/services';
import { createStockCount, listStockCounts } from '../electron/services/stock';
import { WASM, cents, expectAppError, newDb } from './helpers';

let db: AppDatabase;

beforeEach(async () => {
  db = await newDb();
});

/** The example of the shop owner: a bus bought in rubles, sold in rubles; other things in dollars. */
function setup() {
  const usd = defaultCurrencyId(db);
  const rub = createCurrency(db, { code: 'RUB', symbol: '₽', position: 'after', decimals: 2 }).id;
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

describe('currencies', () => {
  it('start with the main currency of the settings and keep each record in its own currency', () => {
    const { usd, rub, bus, wholeSale } = setup();
    expect(listCurrencies(db).map((c) => [c.code, c.isDefault])).toEqual([
      ['USD', true],
      ['RUB', false],
    ]);
    // The order, the price of the material and the service are in rubles.
    expect(listPurchases(db, { materialId: bus }).rows[0]).toMatchObject({ currencyId: rub, total: cents(140000), paid: cents(140000) });
    expect(priceAt(db, bus, '2026-12-04')).toEqual({ unitCost: cents(70000), currencyId: rub });
    expect(getMaterial(db, bus)).toMatchObject({ currentPrice: cents(70000), currencyId: rub, purchasesTotal: [{ currencyId: rub, amount: cents(140000) }] });
    expect(getService(db, wholeSale)).toMatchObject({ defaultPrice: cents(150000), currencyId: rub });
    // A new material order without a currency: the currency the material was last bought in.
    const again = createPurchase(db, { materialId: bus, orderDate: '2026-12-02', quantity: 1, unitCost: cents(71000), paymentMethod: 'cash', amountPaid: cents(71000) });
    expect(again.currencyId).toBe(rub);
    // Other orders: the default currency. Totals of a list stay by currency.
    expect(listPurchases(db, {}).summary.map((s) => [s.currencyId, s.total])).toEqual([
      [usd, cents(400)],
      [rub, cents(211000)],
    ]);
    expect(moneyIn(db, rub, cents(1500))).toBe('1,500.00 ₽');
  });

  it('sells in the currency of the service, with the cost of the materials in the same currency', () => {
    const { rub, buyer, bus, wholeSale } = setup();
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
    expect(sale).toMatchObject({ currencyId: rub, total: cents(300000), materialCost: cents(140000), otherCosts: [], profit: cents(160000) });
    expect(getSale(db, sale.id).payments.map((p) => [p.amount, p.currencyId])).toEqual([[cents(100000), rub]]);
    // The rest is paid in rubles; the message about what is owed is in rubles too.
    const err = expectAppError(
      () => createPayment(db, { saleId: sale.id, paymentDate: '2026-12-05', amount: cents(250000), method: 'cash' }),
      'VALIDATION',
    );
    expect(err.message).toContain('200,000.00 ₽');
    createPayment(db, { saleId: sale.id, paymentDate: '2026-12-05', amount: cents(200000), method: 'cash' });
    expect(getSale(db, sale.id)).toMatchObject({ status: 'paid', balance: 0 });
  });

  it('keeps the cost of materials bought in another currency apart (no exchange rates)', () => {
    const { usd, rub, buyer, bus, wholeSale } = setup();
    // The bus (bought in rubles) is sold for dollars this time.
    const sale = createSale(db, {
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
    expect(sale).toMatchObject({ currencyId: usd, total: cents(2000), materialCost: 0, profit: cents(2000) });
    expect(sale.otherCosts).toEqual([{ currencyId: rub, amount: cents(70000) }]);
    expect(getSale(db, sale.id).materials[0]).toMatchObject({ currencyId: rub, totalCost: cents(70000) });

    // Totals of the sales list, by currency: dollars sold, rubles spent on the bus.
    expect(listSales(db, {}).summary).toEqual([
      { currencyId: usd, count: 1, total: cents(2000), paid: cents(2000), balance: 0, materialCost: 0, profit: cents(2000) },
      { currencyId: rub, count: 0, total: 0, paid: 0, balance: 0, materialCost: cents(70000), profit: -cents(70000) },
    ]);

    // The analysis is shown one currency at a time.
    const period = { from: '2026-12-01', to: '2026-12-31', groupBy: 'day' as const };
    const inUsd = analysisOverview(db, period);
    expect(inUsd.currencyId).toBe(usd);
    expect(inUsd.currencies).toEqual([usd, rub]);
    expect(inUsd.totals).toMatchObject({ revenue: cents(2000), materialCost: 0, purchased: cents(400) });
    const inRub = analysisOverview(db, { ...period, currencyId: rub });
    expect(inRub.totals).toMatchObject({ revenue: 0, materialCost: cents(70000), grossProfit: -cents(70000), purchased: cents(140000) });
    expect(inRub.services.find((s) => s.serviceId === wholeSale)).toMatchObject({ revenue: 0, materialCost: cents(70000), salesCount: 0 });
    expect(inUsd.services.find((s) => s.serviceId === wholeSale)).toMatchObject({ revenue: cents(2000), materialCost: 0, salesCount: 1 });

    // The home page has the figures of each currency.
    const home = dashboardSummary(db);
    expect(home.money.map((m) => m.currencyId)).toEqual([usd, rub]);
  });

  it('changes the currency of a sale or an order together with its payments', () => {
    const { usd, rub, seller, buyer, tyre, repair } = setup();
    const sale = createSale(db, {
      serviceId: repair,
      saleDate: '2026-12-04',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(300),
      paymentMethod: 'cash',
      amountPaid: cents(100),
    });
    expect(sale.currencyId).toBe(usd);
    const edited = updateSale(db, sale.id, { serviceId: repair, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(30000), currencyId: rub, paymentMethod: 'cash' });
    expect(edited).toMatchObject({ currencyId: rub, total: cents(30000), paid: cents(100) });
    expect(getSale(db, sale.id).payments.map((p) => p.currencyId)).toEqual([rub]);
    // Without a currency, an edit keeps the currency of the sale.
    expect(updateSale(db, sale.id, { serviceId: repair, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(30000), paymentMethod: 'cash' }).currencyId).toBe(rub);

    const order = listPurchases(db, { materialId: tyre }).rows[0];
    updatePurchase(db, order.id, {
      materialId: tyre,
      supplierId: seller.id,
      orderDate: order.orderDate,
      quantity: 8,
      unitCost: cents(4000),
      currencyId: rub,
      paymentMethod: 'cash',
    });
    const detail = getPurchase(db, order.id);
    expect(detail).toMatchObject({ currencyId: rub, total: cents(32000) });
    expect(detail.payments.map((p) => p.currencyId)).toEqual([rub]);
    expect(priceAt(db, tyre, '2026-12-04')).toEqual({ unitCost: cents(4000), currencyId: rub });
  });

  it('records other income and expenses in a currency, and totals money by currency', () => {
    const { usd, rub, seller, buyer, wholeSale } = setup();
    createPayment(db, { direction: 'out', paymentDate: '2026-12-03', amount: cents(5000), currencyId: rub, method: 'cash', category: 'Transport', contactId: seller.id });
    createPayment(db, { direction: 'out', paymentDate: '2026-12-03', amount: cents(20), method: 'cash', category: 'Bank charges' });
    createSale(db, { serviceId: wholeSale, saleDate: '2026-12-04', buyerId: buyer.id, quantity: 1, unitPrice: cents(150000), paymentMethod: 'bill', amountPaid: 0, dueDate: '2026-12-10' });

    const ledger = listLedger(db, {});
    expect(ledger.totals).toEqual([
      { currencyId: usd, count: 2, moneyIn: 0, moneyOut: cents(420), net: -cents(420) },
      { currencyId: rub, count: 2, moneyIn: 0, moneyOut: cents(145000), net: -cents(145000) },
    ]);
    expect(openBills(db).receivables.map((b) => [b.currencyId, b.balance])).toEqual([[rub, cents(150000)]]);
    const cash = cashflowSummary(db, { from: '2026-12-01', to: '2026-12-31', groupBy: 'week', currencyId: rub });
    expect(cash).toMatchObject({ currencyId: rub, receivable: cents(150000) });
    expect(cash.totals).toMatchObject({ moneyOut: cents(145000), purchasesOut: cents(140000), otherOut: cents(5000) });
    expect(getContact(db, seller.id).balances).toMatchObject([{ currencyId: rub, purchasesTotal: cents(140000), paid: cents(140000), otherOut: cents(5000) }]);
    expect(getContact(db, buyer.id).balances).toMatchObject([{ currencyId: rub, salesTotal: cents(150000), receivable: cents(150000) }]);
    expect(listServices(db, {}).find((s) => s.id === wholeSale)?.revenueTotal).toEqual([{ currencyId: rub, amount: cents(150000) }]);
    expect(listMaterials(db, {}).find((m) => m.name === 'Tyre')).toMatchObject({ currencyId: usd, purchasesTotal: [{ currencyId: usd, amount: cents(400) }] });
  });

  it('values stock counts by currency and analyses a restaurant in one currency', () => {
    const rub = createCurrency(db, { code: 'RUB', symbol: '₽', position: 'after' }).id;
    const usd = defaultCurrencyId(db);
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
    expect(count.values).toEqual([
      { currencyId: usd, amount: cents(20) },
      { currencyId: rub, amount: cents(240) },
    ]);
    expect(listStockCounts(db, { serviceId: cafe })[0].values).toHaveLength(2);
    // Rubles: nothing before November → opening 0; 0 + 600 − 240 = 360 of food cost for 2 000 of sales.
    const r = restaurantAnalysis(db, { serviceId: cafe, from: '2026-11-01', to: '2026-11-30', groupBy: 'week', currencyId: rub });
    expect(r).toMatchObject({ currencyId: rub, sales: cents(2000), purchases: cents(600), cogs: cents(360), costMethod: 'inventory' });
    const d = restaurantAnalysis(db, { serviceId: cafe, from: '2026-11-01', to: '2026-11-30', groupBy: 'week', currencyId: usd });
    expect(d).toMatchObject({ sales: 0, purchases: cents(40), cogs: cents(20) });
  });

  it('can be added, changed, hidden and deleted when unused; the default one stays', () => {
    const { usd, rub } = setup();
    expectAppError(() => createCurrency(db, { code: 'rub' }), 'DUPLICATE');
    expectAppError(() => createCurrency(db, { code: '' }), 'VALIDATION');
    const krw = createCurrency(db, { code: 'krw', symbol: '₩', decimals: 0 });
    expect(krw).toMatchObject({ code: 'KRW', symbol: '₩', decimals: 0, isActive: true, isDefault: false, useCount: 0 });
    expect(updateCurrency(db, krw.id, { code: 'KRW', symbol: '₩', decimals: 0, isActive: false }).isActive).toBe(false);
    deleteCurrency(db, krw.id);
    // Used by orders: cannot be deleted. The default currency can be neither deleted nor hidden.
    expectAppError(() => deleteCurrency(db, rub), 'CONFLICT');
    expectAppError(() => deleteCurrency(db, usd), 'CONFLICT');
    expectAppError(() => updateCurrency(db, usd, { code: 'USD', symbol: '$', isActive: false }), 'VALIDATION');
    // Another default currency.
    updateCurrency(db, rub, { code: 'RUB', symbol: '₽', position: 'after', isDefault: true });
    expect(defaultCurrencyId(db)).toBe(rub);
    expect(listCurrencies(db)[0]).toMatchObject({ code: 'RUB', isDefault: true });
    expect(createService(db, { name: 'Delivery', type: 'normal', defaultPrice: cents(10) }).currencyId).toBe(rub);
  });
});

describe('upgrading a database of version 3', () => {
  it('turns the main currency into the default currency and keeps sales made at a rate in their currency', async () => {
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
        VALUES (1, 1, '2026-11-05', 1, 1, 500000, 0, 500000, 100000, 'cash', '${now}', '${now}');
      INSERT INTO sales (id, service_id, sale_date, buyer_id, quantity, unit_price, discount, total, material_cost, payment_method, created_at, updated_at,
          currency_id, fx_rate, fx_unit_price, fx_discount, fx_total)
        VALUES (2, 1, '2026-11-06', 1, 2, 600000, 0, 1200000, 100000, 'bank', '${now}', '${now}', 1, 100, 6000, 0, 12000);
      INSERT INTO sale_materials (sale_id, material_id, quantity, unit_cost, total_cost) VALUES (1, 1, 1, 100000, 100000), (2, 1, 1, 100000, 100000);
      INSERT INTO payments (direction, payment_date, amount, method, sale_id, created_at) VALUES ('in', '2026-11-05', 500000, 'cash', 1, '${now}');
      INSERT INTO payments (direction, payment_date, amount, method, sale_id, created_at, fx_amount) VALUES ('in', '2026-11-06', 500000, 'bank', 2, '${now}', 5000);
      INSERT INTO payments (direction, payment_date, amount, method, category, created_at) VALUES ('out', '2026-11-07', 30000, 'cash', 'Rent', '${now}');
    `);
    migrate(old);
    expect(currentVersion(old)).toBe(4);
    db = old;
    const [rub, eur] = listCurrencies(db);
    expect(rub).toMatchObject({ code: 'RUB', symbol: '₽', position: 'after', decimals: 0, isDefault: true });
    expect(eur).toMatchObject({ code: 'EUR', isDefault: false });
    expect(db.all("SELECT key FROM settings WHERE key LIKE 'currency%'")).toEqual([]);
    expect(db.all("SELECT name FROM pragma_table_info('sales') WHERE name LIKE 'fx_%'")).toEqual([]);
    expect(db.all("SELECT name FROM pragma_table_info('currencies') WHERE name = 'rate'")).toEqual([]);

    expect(getSale(db, 1)).toMatchObject({ currencyId: rub.id, total: 500000, materialCost: 100000, profit: 400000, status: 'paid' });
    // The euro sale keeps what was typed in euros; its payment too. The ticket was bought in rubles.
    const euroSale = getSale(db, 2);
    expect(euroSale).toMatchObject({ currencyId: eur.id, unitPrice: 6000, total: 12000, paid: 5000, balance: 7000, materialCost: 0 });
    expect(euroSale.otherCosts).toEqual([{ currencyId: rub.id, amount: 100000 }]);
    expect(euroSale.payments.map((p) => [p.amount, p.currencyId])).toEqual([[5000, eur.id]]);
    expect(listLedger(db, {}).totals.map((t) => [t.currencyId, t.moneyIn, t.moneyOut])).toEqual([
      [rub.id, 500000, 30000],
      [eur.id, 5000, 0],
    ]);
    expect(priceAt(db, 1, '2026-11-10')).toEqual({ unitCost: 100000, currencyId: rub.id });
    expect(getService(db, 1).currencyId).toBe(rub.id);
  });
});
