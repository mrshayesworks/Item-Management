import fs from 'fs';
import os from 'os';
import path from 'path';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase, loadSqlJs, openDatabaseFile } from '../electron/db/database';
import { SCHEMA_VERSION, currentVersion, migrate } from '../electron/db/migrations';
import { analysisOverview, restaurantAnalysis } from '../electron/services/analysis';
import { contactOptions, createContact, deleteContact, getContact, listContacts, updateContact } from '../electron/services/contacts';
import { defaultCurrencyId } from '../electron/services/currencies';
import { dashboardSummary } from '../electron/services/dashboard';
import { isDatabaseEmpty, seedDemoData } from '../electron/services/demo';
import { restaurantFoodCost } from '../electron/services/foodcost';
import {
  addPrice,
  createMaterial,
  deleteMaterial,
  deletePrice,
  getMaterial,
  listMaterials,
  priceAt,
  updateMaterial,
} from '../electron/services/materials';
import { cashflowSummary, createPayment, deletePayment, listLedger, openBills, updatePayment } from '../electron/services/payments';
import { createPurchase, deletePurchase, getPurchase, listPurchases, updatePurchase } from '../electron/services/purchases';
import { createSale, getSale, listSales, saleDescriptions, updateSale } from '../electron/services/sales';
import { createService, deleteService, getService, updateService } from '../electron/services/services';
import { getSettings, updateSettings } from '../electron/services/settings';
import { createStockCount, prepareStockCount } from '../electron/services/stock';
import type { SaleInput } from '../shared/types';
import { WASM, cents, expectAppError, newDb } from './helpers';

let db: AppDatabase;

beforeEach(async () => {
  db = await newDb();
});

function setupBasics() {
  const supplier = createContact(db, { name: 'Metro Wholesale', role: 'seller', phone: '555-1000' });
  const buyer = createContact(db, { name: 'Anna Smith', role: 'buyer', phone: '555-2000' });
  const restaurant = createService(db, { name: 'Restaurant', type: 'restaurant', defaultPrice: 0 });
  const catering = createService(db, { name: 'Catering', type: 'normal', defaultPrice: cents(25) });
  const chicken = createMaterial(db, { name: 'Chicken', unit: 'kg', defaultSupplierId: supplier.id, defaultServiceId: restaurant.id });
  const rice = createMaterial(db, { name: 'Rice', unit: 'kg', defaultSupplierId: supplier.id });
  return { supplier, buyer, restaurant, catering, chicken, rice };
}

describe('schema', () => {
  it('creates the latest schema version', () => {
    expect(currentVersion(db)).toBe(SCHEMA_VERSION);
    expect(isDatabaseEmpty(db)).toBe(true);
  });

  it('keeps default settings and saves changes', () => {
    expect(getSettings(db).businessPhone).toBe('');
    const s = updateSettings(db, { businessName: 'My Shop', businessPhone: '+1 555 0100', businessAddress: '1 Main Street' });
    expect(s).toMatchObject({ businessName: 'My Shop', businessPhone: '+1 555 0100', businessAddress: '1 Main Street', onboarded: false });
    expectAppError(() => updateSettings(db, { businessPhone: 'x'.repeat(61) }), 'VALIDATION');
  });
});

describe('materials', () => {
  it('rejects duplicate names regardless of case and spaces', () => {
    createMaterial(db, { name: 'Tomatoes', unit: 'kg' });
    const err = expectAppError(() => createMaterial(db, { name: '  tomatoes ', unit: 'kg' }), 'DUPLICATE');
    expect(err.fields?.name).toBeTruthy();
    expectAppError(() => createMaterial(db, { name: 'TOMATOES', unit: 'pcs' }), 'DUPLICATE');
    const other = createMaterial(db, { name: 'Cherry tomatoes', unit: 'kg' });
    expectAppError(() => updateMaterial(db, other.id, { name: 'Tomatoes', unit: 'kg' }), 'DUPLICATE');
  });

  it('validates required fields with friendly messages', () => {
    const err = expectAppError(() => createMaterial(db, { name: '', unit: '' }), 'VALIDATION');
    expect(err.fields).toMatchObject({ name: expect.any(String), unit: expect.any(String) });
  });

  it('creates a material together with its first order', () => {
    const { supplier } = setupBasics();
    const m = createMaterial(db, {
      name: 'Flour',
      unit: 'kg',
      firstPurchase: {
        supplierId: supplier.id,
        orderDate: '2026-01-10',
        quantity: 25,
        unitCost: cents(0.9),
        paymentMethod: 'cash',
        amountPaid: cents(10),
        dueDate: '2026-01-31',
      },
    });
    const detail = getMaterial(db, m.id);
    expect(detail.purchases).toHaveLength(1);
    expect(detail.purchases[0]).toMatchObject({ total: cents(22.5), paid: cents(10), balance: cents(12.5), status: 'partial' });
    expect(detail.prices).toHaveLength(1);
    expect(detail.prices[0]).toMatchObject({ unitCost: cents(0.9), source: 'purchase', effectiveDate: '2026-01-10' });
    expect(detail.currentPrice).toBe(cents(0.9));
    expect(detail.stockQty).toBe(25);
    expect(detail.defaultSupplierId).toBe(supplier.id);
  });

  it('requires a seller when paying later', () => {
    const err = expectAppError(
      () =>
        createMaterial(db, {
          name: 'Sugar',
          unit: 'kg',
          firstPurchase: { orderDate: '2026-01-10', quantity: 10, unitCost: cents(1), paymentMethod: 'bill', amountPaid: 0 },
        }),
      'VALIDATION',
    );
    expect(err.fields?.['fp.supplierId']).toMatch(/seller/i);
    expect(listMaterials(db)).toHaveLength(0);
  });

  it('follows the price on each date (orders and manual changes)', () => {
    const { supplier, chicken } = setupBasics();
    const order = (date: string, price: number) =>
      createPurchase(db, {
        materialId: chicken.id,
        supplierId: supplier.id,
        orderDate: date,
        quantity: 10,
        unitCost: cents(price),
        paymentMethod: 'cash',
        amountPaid: cents(price * 10),
      });
    order('2026-01-05', 6.8);
    order('2026-02-01', 7.1);
    addPrice(db, { materialId: chicken.id, effectiveDate: '2026-02-15', unitCost: cents(7.4), note: 'Supplier price list' });
    const usd = defaultCurrencyId(db);
    expect(priceAt(db, chicken.id, '2026-01-01')).toEqual({ unitCost: cents(6.8), currencyId: usd }); // before any price: earliest known
    expect(priceAt(db, chicken.id, '2026-01-20')?.unitCost).toBe(cents(6.8));
    expect(priceAt(db, chicken.id, '2026-02-01')?.unitCost).toBe(cents(7.1));
    expect(priceAt(db, chicken.id, '2026-02-20')?.unitCost).toBe(cents(7.4));
    const detail = getMaterial(db, chicken.id);
    expect(detail.currentPrice).toBe(cents(7.4));
    expect(detail.previousPrice).toBe(cents(7.1));
    const manual = detail.prices.find((p) => p.source === 'manual');
    const fromOrder = detail.prices.find((p) => p.source === 'purchase');
    expectAppError(() => deletePrice(db, fromOrder!.id), 'CONFLICT');
    deletePrice(db, manual!.id);
    expect(priceAt(db, chicken.id, '2026-02-20')?.unitCost).toBe(cents(7.1));
  });

  it('protects materials that have history', () => {
    const { supplier, chicken, rice } = setupBasics();
    createPurchase(db, {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2026-01-05',
      quantity: 1,
      unitCost: 100,
      paymentMethod: 'cash',
      amountPaid: 100,
    });
    expectAppError(() => deleteMaterial(db, chicken.id), 'CONFLICT');
    deleteMaterial(db, rice.id);
    expect(listMaterials(db).map((m) => m.name)).toEqual(['Chicken']);
  });

  it('searches in any language, ignoring case', () => {
    createMaterial(db, { name: 'Äpfel grün', unit: 'kg' });
    createMaterial(db, { name: 'Морковь', unit: 'kg' });
    expect(listMaterials(db, { search: 'äPFEL' }).map((m) => m.name)).toEqual(['Äpfel grün']);
    expect(listMaterials(db, { search: 'морк' }).map((m) => m.name)).toEqual(['Морковь']);
    expect(listMaterials(db, { search: '50%_' })).toHaveLength(0);
  });
});

describe('purchases (orders)', () => {
  it('tracks payment status, partial payments and overdue bills', () => {
    const { supplier, chicken } = setupBasics();
    const p = createPurchase(db, {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2025-01-05',
      quantity: 10,
      unitCost: cents(7),
      paymentMethod: 'bill',
      amountPaid: 0,
      dueDate: '2025-02-05',
    });
    expect(p).toMatchObject({ total: cents(70), status: 'unpaid', overdue: true });
    createPayment(db, { purchaseId: p.id, paymentDate: '2025-01-20', amount: cents(30), method: 'bank' });
    expect(getPurchase(db, p.id)).toMatchObject({ paid: cents(30), balance: cents(40), status: 'partial' });
    expectAppError(() => createPayment(db, { purchaseId: p.id, paymentDate: '2025-01-21', amount: cents(41), method: 'bank' }), 'VALIDATION');
    const last = createPayment(db, { purchaseId: p.id, paymentDate: '2025-01-22', amount: cents(40), method: 'bank' });
    expect(getPurchase(db, p.id)).toMatchObject({ status: 'paid', overdue: false, balance: 0 });
    expectAppError(() => createPayment(db, { purchaseId: p.id, paymentDate: '2025-01-23', amount: 1, method: 'cash' }), 'VALIDATION');
    updatePayment(db, last.id, { paymentDate: '2025-01-22', amount: cents(20), method: 'cash' });
    expect(getPurchase(db, p.id)).toMatchObject({ paid: cents(50), status: 'partial' });
    deletePayment(db, last.id);
    expect(getPurchase(db, p.id).paid).toBe(cents(30));
    expect(listPurchases(db, { status: 'open' }).rows).toHaveLength(1);
    expect(listPurchases(db, { status: 'paid' }).rows).toHaveLength(0);
  });

  it('warns about a probable double entry', () => {
    const { supplier, chicken } = setupBasics();
    const input = {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2026-01-05',
      quantity: 10,
      unitCost: cents(7),
      paymentMethod: 'cash' as const,
      amountPaid: cents(70),
    };
    createPurchase(db, input);
    expectAppError(() => createPurchase(db, input), 'POSSIBLE_DUPLICATE');
    createPurchase(db, { ...input, force: true });
    expect(listPurchases(db).total).toBe(2);
  });

  it('does not let an order total drop below what was already paid', () => {
    const { supplier, chicken } = setupBasics();
    const p = createPurchase(db, {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2026-01-05',
      quantity: 10,
      unitCost: cents(7),
      paymentMethod: 'cash',
      amountPaid: cents(70),
    });
    const base = { materialId: chicken.id, supplierId: supplier.id, orderDate: '2026-01-05', paymentMethod: 'cash' as const };
    expectAppError(() => updatePurchase(db, p.id, { ...base, quantity: 5, unitCost: cents(7) }), 'VALIDATION');
    const updated = updatePurchase(db, p.id, { ...base, orderDate: '2026-01-06', quantity: 12, unitCost: cents(7) });
    expect(updated).toMatchObject({ total: cents(84), balance: cents(14), status: 'partial' });
    expect(getMaterial(db, chicken.id).prices[0]).toMatchObject({ effectiveDate: '2026-01-06', unitCost: cents(7) });
    deletePurchase(db, p.id);
    expect(getMaterial(db, chicken.id).prices).toHaveLength(0);
    expect(listLedger(db).total).toBe(0);
  });
});

describe('services and sales', () => {
  it('rejects duplicate service names and protects services with sales', () => {
    const { restaurant, catering, buyer } = setupBasics();
    expectAppError(() => createService(db, { name: ' catering ', type: 'normal', defaultPrice: 0 }), 'DUPLICATE');
    createSale(db, {
      serviceId: catering.id,
      saleDate: '2026-01-10',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(100),
      paymentMethod: 'cash',
      amountPaid: cents(100),
    });
    expectAppError(() => updateService(db, catering.id, { name: 'Catering', type: 'restaurant', defaultPrice: 0 }), 'CONFLICT');
    expectAppError(() => deleteService(db, catering.id), 'CONFLICT');
    deleteService(db, restaurant.id);
  });

  it('costs the materials of a normal sale at the price of the sale date', () => {
    const { supplier, buyer, catering, chicken, rice } = setupBasics();
    createPurchase(db, {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2026-01-01',
      quantity: 20,
      unitCost: cents(6),
      paymentMethod: 'cash',
      amountPaid: cents(120),
    });
    createPurchase(db, {
      materialId: chicken.id,
      supplierId: supplier.id,
      orderDate: '2026-02-01',
      quantity: 20,
      unitCost: cents(7),
      paymentMethod: 'cash',
      amountPaid: cents(140),
    });
    createPurchase(db, {
      materialId: rice.id,
      supplierId: supplier.id,
      orderDate: '2026-01-01',
      quantity: 10,
      unitCost: cents(1.5),
      paymentMethod: 'cash',
      amountPaid: cents(15),
    });
    updateService(db, catering.id, {
      name: 'Catering',
      type: 'normal',
      defaultPrice: cents(25),
      materials: [{ materialId: chicken.id, quantity: 0.25 }],
    });
    expect(getService(db, catering.id).materials).toEqual([
      expect.objectContaining({ materialId: chicken.id, quantity: 0.25, currentPrice: cents(7) }),
    ]);
    const sale = createSale(db, {
      serviceId: catering.id,
      saleDate: '2026-01-20',
      buyerId: buyer.id,
      description: 'Wedding',
      quantity: 40,
      unitPrice: cents(25),
      discount: cents(50),
      paymentMethod: 'bank',
      amountPaid: cents(500),
      dueDate: '2026-02-01',
      materials: [
        { materialId: chicken.id, quantity: 10, unitCost: priceAt(db, chicken.id, '2026-01-20')?.unitCost ?? 0 },
        { materialId: rice.id, quantity: 5, unitCost: cents(1.5) },
      ],
    });
    expect(sale).toMatchObject({ total: cents(950), materialCost: cents(67.5), profit: cents(882.5), status: 'partial' });
    const detail = getSale(db, sale.id);
    expect(detail.materials.map((m) => [m.materialName, m.unitCost, m.totalCost])).toEqual([
      ['Chicken', cents(6), cents(60)],
      ['Rice', cents(1.5), cents(7.5)],
    ]);
    // Used quantities reduce the estimated stock.
    expect(getMaterial(db, chicken.id).stockQty).toBe(30);
    expect(getMaterial(db, chicken.id).usage).toHaveLength(1);
    expectAppError(
      () =>
        createSale(db, {
          serviceId: catering.id,
          saleDate: '2026-01-20',
          buyerId: buyer.id,
          description: 'Wedding',
          quantity: 40,
          unitPrice: cents(25),
          discount: cents(50),
          paymentMethod: 'bank',
          amountPaid: 0,
        }),
      'POSSIBLE_DUPLICATE',
    );
  });

  it('does not let a sale use more material than is in stock', () => {
    const { supplier, buyer, catering, rice } = setupBasics();
    const buy = (quantity: number) =>
      createPurchase(db, {
        materialId: rice.id,
        supplierId: supplier.id,
        orderDate: '2026-01-02',
        quantity,
        unitCost: cents(700),
        paymentMethod: 'cash',
        amountPaid: cents(700 * quantity),
      });
    const sale = (riceQty: number) => ({
      serviceId: catering.id,
      saleDate: '2026-01-10',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(1500),
      paymentMethod: 'cash' as const,
      amountPaid: cents(1500),
      materials: [{ materialId: rice.id, quantity: riceQty, unitCost: cents(700) }],
    });
    const order = buy(2);
    // Bought 2, the sale needs 5: refused. The line shows the stock, the message names the material.
    const err = expectAppError(() => createSale(db, sale(5)), 'NOT_ENOUGH_STOCK');
    expect(err.fields?.['materials.0.quantity']).toBe('Not enough in stock: 2 kg');
    expect(err.message).toMatch(/“Rice” in stock: 2 kg/);
    expect(listSales(db).total).toBe(0);
    // Exactly the stock is fine.
    const s = createSale(db, sale(2));
    expect(getMaterial(db, rice.id).stockQty).toBe(0);
    // Editing: the same quantity or less can always be saved, more than the stock cannot.
    updateSale(db, s.id, { ...sale(2), description: 'Corrected' });
    expectAppError(() => updateSale(db, s.id, sale(3)), 'NOT_ENOUGH_STOCK');
    updateSale(db, s.id, sale(1));
    expect(getMaterial(db, rice.id).stockQty).toBe(1);
    // A new order makes the stock available.
    buy(4);
    updateSale(db, s.id, sale(5));
    expect(getMaterial(db, rice.id).stockQty).toBe(1);
    // Stock below zero (the first order was deleted after the sale): the old sale can still be corrected,
    // but not use more.
    expectAppError(() => deletePurchase(db, order.id), 'CONFIRM');
    deletePurchase(db, order.id, true);
    expect(getMaterial(db, rice.id).stockQty).toBe(-1);
    updateSale(db, s.id, { ...sale(5), notes: 'Checked' });
    updateSale(db, s.id, sale(4));
    expect(getMaterial(db, rice.id).stockQty).toBe(0);
    expectAppError(() => updateSale(db, s.id, sale(5)), 'NOT_ENOUGH_STOCK');
    // The refused change was not saved.
    expect(getSale(db, s.id).materials[0].quantity).toBe(4);
  });

  it('records the missing material together with the sale: added to the last order, or as a new order', () => {
    const { supplier, buyer, catering, rice } = setupBasics();
    // Bought 2 and paid them; the sale needs 5.
    const first = createPurchase(db, {
      materialId: rice.id,
      supplierId: supplier.id,
      orderDate: '2026-01-02',
      quantity: 2,
      unitCost: cents(700),
      paymentMethod: 'cash',
      amountPaid: cents(1400),
    });
    const sale = (riceQty: number, extra: Partial<SaleInput> = {}): SaleInput => ({
      serviceId: catering.id,
      saleDate: '2026-01-10',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(1500),
      paymentMethod: 'cash',
      amountPaid: cents(1500),
      materials: [{ materialId: rice.id, quantity: riceQty, unitCost: cents(700), followPrice: true }],
      ...extra,
    });
    const newOrder = (quantity: number, unitCost: number, amountPaid: number, supplierId: number | null = supplier.id) => ({
      materialId: rice.id,
      quantity,
      unitCost,
      supplierId,
      orderDate: '2026-01-10',
      paymentMethod: 'cash' as const,
      amountPaid,
    });

    // Added to the last order: 2 → 5. The 2 stay paid, the 3 are owed to the seller.
    const s1 = createSale(db, sale(5, { restock: [{ materialId: rice.id, addToPurchaseId: first.id, quantity: 3 }] }));
    expect(getPurchase(db, first.id)).toMatchObject({ quantity: 5, total: cents(3500), paid: cents(1400), balance: cents(2100), status: 'partial' });
    expect(openBills(db).payables.map((b) => b.balance)).toEqual([cents(2100)]);
    expect(getMaterial(db, rice.id).stockQty).toBe(0);
    expect(getSale(db, s1.id).materials[0]).toMatchObject({ quantity: 5, unitCost: cents(700) });

    // A new order at another price, paid in full: the cost of the sale follows the price of that date.
    const s2 = createSale(db, sale(3, { description: 'Second', restock: [newOrder(3, cents(750), cents(2250))] }));
    const orders = listPurchases(db, { materialId: rice.id }).rows;
    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({ quantity: 3, unitCost: cents(750), total: cents(2250), status: 'paid', orderDate: '2026-01-10' });
    expect(getSale(db, s2.id).materialCost).toBe(cents(2250));
    expect(getMaterial(db, rice.id).stockQty).toBe(0);

    // Nothing is saved when something is wrong: no seller for an order paid later, too little bought,
    // or a possible double entry of the sale.
    const err = expectAppError(() => createSale(db, sale(2, { description: 'Third', restock: [newOrder(2, cents(700), 0, null)] })), 'VALIDATION');
    expect(err.fields?.['restock.0.supplierId']).toMatch(/seller/i);
    expectAppError(() => createSale(db, sale(2, { description: 'Third', restock: [newOrder(1, cents(700), cents(700))] })), 'NOT_ENOUGH_STOCK');
    expectAppError(() => createSale(db, sale(3, { description: 'Second', restock: [newOrder(3, cents(750), cents(2250))] })), 'POSSIBLE_DUPLICATE');
    expect(listPurchases(db, { materialId: rice.id }).total).toBe(2);
    expect(listSales(db).total).toBe(2);
    // An order for a material the sale does not use is refused.
    const flour = createMaterial(db, { name: 'Flour', unit: 'kg' });
    const e2 = expectAppError(() => createSale(db, sale(0.5, { description: 'Fourth', restock: [{ ...newOrder(1, cents(1), cents(1)), materialId: flour.id }] })), 'VALIDATION');
    expect(e2.fields?.['restock.0.materialId']).toBeTruthy();

    // Editing a sale: the extra material can be bought with the change too.
    updateSale(db, s1.id, sale(6, { restock: [newOrder(1, cents(750), cents(750))] }));
    expect(getMaterial(db, rice.id).stockQty).toBe(0);

    // The last order has no seller: one is needed, because part of the order becomes unpaid.
    const noSeller = createPurchase(db, { materialId: flour.id, orderDate: '2026-01-03', quantity: 1, unitCost: cents(100), paymentMethod: 'cash', amountPaid: cents(100) });
    const flourSale: SaleInput = { ...sale(0), description: 'Cake', materials: [{ materialId: flour.id, quantity: 3, unitCost: cents(100) }] };
    const e3 = expectAppError(() => createSale(db, { ...flourSale, restock: [{ materialId: flour.id, addToPurchaseId: noSeller.id, quantity: 2 }] }), 'VALIDATION');
    expect(e3.fields?.['restock.0.supplierId']).toBeTruthy();
    createSale(db, { ...flourSale, restock: [{ materialId: flour.id, addToPurchaseId: noSeller.id, quantity: 2, supplierId: supplier.id }] });
    expect(getPurchase(db, noSeller.id)).toMatchObject({ quantity: 3, supplierId: supplier.id, balance: cents(200) });
  });

  it('asks before a change of an order pushes the stock below zero', () => {
    const { supplier, buyer, catering, rice } = setupBasics();
    const base = { materialId: rice.id, supplierId: supplier.id, orderDate: '2026-01-02', quantity: 5, unitCost: cents(2), paymentMethod: 'cash' as const, amountPaid: 0 };
    const order = createPurchase(db, base);
    createSale(db, {
      serviceId: catering.id,
      saleDate: '2026-01-10',
      buyerId: buyer.id,
      quantity: 1,
      unitPrice: cents(30),
      paymentMethod: 'cash',
      amountPaid: cents(30),
      materials: [{ materialId: rice.id, quantity: 4, unitCost: cents(2) }],
    });
    // 5 bought, 4 used: the order can go down to 4; at 3 the stock would be −1.
    updatePurchase(db, order.id, { ...base, quantity: 4 });
    const err = expectAppError(() => updatePurchase(db, order.id, { ...base, quantity: 3 }), 'CONFIRM');
    expect(err.message).toMatch(/“Rice” would go below zero \(-1 kg\)/);
    expect(getPurchase(db, order.id).quantity).toBe(4);
    updatePurchase(db, order.id, { ...base, quantity: 3, force: true });
    expect(getMaterial(db, rice.id).stockQty).toBe(-1);
    expectAppError(() => deletePurchase(db, order.id), 'CONFIRM');
    expect(listPurchases(db, { materialId: rice.id }).total).toBe(1);
    deletePurchase(db, order.id, true);
    expect(listPurchases(db, { materialId: rice.id }).total).toBe(0);
  });

  it('refuses a price typed in the "Sold per" box of a service', () => {
    const err = expectAppError(() => createService(db, { name: 'Whole sale', type: 'normal', unit: '150000', defaultPrice: 0 }), 'VALIDATION');
    expect(err.fields?.unit).toMatch(/Usual price/);
    expectAppError(() => createService(db, { name: 'Whole sale', type: 'normal', unit: '1,500.00', defaultPrice: 0 }), 'VALIDATION');
    expect(createService(db, { name: 'Whole sale', type: 'normal', unit: 'bus', defaultPrice: cents(150000) }).unit).toBe('bus');
  });

  it('requires the buyer only when the customer pays later', () => {
    const { catering, restaurant } = setupBasics();
    const err = expectAppError(
      () => createSale(db, { serviceId: catering.id, saleDate: '2026-01-10', quantity: 1, unitPrice: cents(80), paymentMethod: 'bill', amountPaid: 0 }),
      'VALIDATION',
    );
    expect(err.fields?.buyerId).toBeTruthy();
    const paid = createSale(db, {
      serviceId: catering.id,
      saleDate: '2026-01-10',
      quantity: 1,
      unitPrice: cents(80),
      paymentMethod: 'cash',
      amountPaid: cents(80),
    });
    expect(paid.buyerId).toBeNull();
    // Restaurant sales: no buyer, and per-sale materials are ignored.
    const r = createSale(db, {
      serviceId: restaurant.id,
      saleDate: '2026-01-10',
      description: 'Daily sales (cash)',
      quantity: 1,
      unitPrice: cents(640),
      paymentMethod: 'cash',
      amountPaid: cents(640),
      materials: [{ materialId: 1, quantity: 3, unitCost: 100 }],
    });
    expect(r).toMatchObject({ serviceType: 'restaurant', materialCost: 0, profit: 0, status: 'paid' });
    expect(getSale(db, r.id).materials).toHaveLength(0);
    expect(saleDescriptions(db, restaurant.id)).toEqual([
      { description: 'Daily sales (cash)', unitPrice: cents(640), currencyId: defaultCurrencyId(db), count: 1 },
    ]);
  });

  it('lists the selling history with filters and totals', () => {
    const { buyer, catering, restaurant } = setupBasics();
    createSale(db, { serviceId: restaurant.id, saleDate: '2026-01-05', quantity: 1, unitPrice: cents(500), paymentMethod: 'cash', amountPaid: cents(500) });
    createSale(db, { serviceId: catering.id, saleDate: '2026-01-06', buyerId: buyer.id, quantity: 2, unitPrice: cents(100), paymentMethod: 'bill', amountPaid: 0, materials: [] });
    createSale(db, { serviceId: catering.id, saleDate: '2025-12-01', buyerId: buyer.id, quantity: 1, unitPrice: cents(50), paymentMethod: 'cash', amountPaid: cents(50) });
    const jan = listSales(db, { from: '2026-01-01', to: '2026-01-31' });
    expect(jan.total).toBe(2);
    expect(jan.summary).toMatchObject({ count: 2, total: cents(700), paid: cents(500), balance: cents(200) });
    expect(listSales(db, { serviceType: 'restaurant' }).total).toBe(1);
    expect(listSales(db, { search: 'anna' }).total).toBe(2);
    expect(listSales(db, { status: 'unpaid' }).total).toBe(1);
    expect(listSales(db, { pageSize: 1, page: 2 }).rows).toHaveLength(1);
    const s = jan.rows.find((r) => r.serviceType === 'normal')!;
    const updated = updateSale(db, s.id, {
      serviceId: catering.id,
      saleDate: '2026-01-06',
      buyerId: buyer.id,
      quantity: 3,
      unitPrice: cents(100),
      paymentMethod: 'bill',
    });
    expect(updated.total).toBe(cents(300));
  });
});

describe('contacts', () => {
  it('detects duplicates and summarises money with each contact', () => {
    const { supplier, buyer, catering, chicken } = setupBasics();
    expectAppError(() => createContact(db, { name: 'anna smith', role: 'buyer', phone: '(555) 2000' }), 'DUPLICATE');
    expectAppError(() => createContact(db, { name: 'Anna Smith', role: 'buyer', phone: '555-9999' }), 'POSSIBLE_DUPLICATE');
    createContact(db, { name: 'Anna Smith', role: 'buyer', phone: '555-9999', force: true });

    createSale(db, { serviceId: catering.id, saleDate: '2026-01-06', buyerId: buyer.id, quantity: 1, unitPrice: cents(300), paymentMethod: 'cash', amountPaid: cents(100) });
    createPurchase(db, { materialId: chicken.id, supplierId: supplier.id, orderDate: '2026-01-02', quantity: 10, unitCost: cents(5), paymentMethod: 'bill', amountPaid: cents(20) });
    createPayment(db, { direction: 'out', paymentDate: '2026-01-15', amount: cents(15), method: 'cash', category: 'Transport', contactId: supplier.id });

    const anna = listContacts(db, { search: 'anna', role: 'buyer' }).find((c) => c.id === buyer.id)!;
    expect(anna).toMatchObject({ salesCount: 1, balance: { salesTotal: cents(300), received: cents(100), receivable: cents(200) } });
    const metro = getContact(db, supplier.id);
    expect(metro).toMatchObject({
      purchasesCount: 1,
      balance: { purchasesTotal: cents(50), paid: cents(20), payable: cents(30), otherOut: cents(15) },
    });
    expect(metro.payments).toHaveLength(2);
    expect(listContacts(db, { role: 'seller' }).map((c) => c.name)).toEqual(['Metro Wholesale']);
    expectAppError(() => deleteContact(db, buyer.id), 'CONFLICT');
  });

  it('keeps the company of a seller and shows it with the name and the phone', () => {
    const { chicken } = setupBasics();
    const david = createContact(db, { name: 'David Brown', role: 'seller', company: 'Fresh Farm Co.', job: 'Sales representative', phone: '555-3000' });
    expect(david).toMatchObject({ company: 'Fresh Farm Co.', job: 'Sales representative', phone: '555-3000' });
    expect(david).not.toHaveProperty('email');
    expect(listContacts(db, { search: 'fresh farm' }).map((c) => c.name)).toEqual(['David Brown']);
    expect(contactOptions(db).find((c) => c.id === david.id)).toMatchObject({ company: 'Fresh Farm Co.', phone: '555-3000' });

    const order = createPurchase(db, { materialId: chicken.id, supplierId: david.id, orderDate: '2026-01-03', quantity: 2, unitCost: cents(5), paymentMethod: 'bill', amountPaid: 0 });
    const row = listPurchases(db, { search: 'fresh farm' }).rows.find((r) => r.id === order.id);
    expect(row).toMatchObject({ supplierName: 'David Brown', supplierCompany: 'Fresh Farm Co.', supplierPhone: '555-3000' });
    expect(openBills(db).payables.find((b) => b.id === order.id)).toMatchObject({ contactName: 'David Brown', contactCompany: 'Fresh Farm Co.', contactPhone: '555-3000' });

    expect(updateContact(db, david.id, { name: 'David Brown', role: 'seller', company: '  ' }).company).toBeNull();
  });
});

describe('restaurant food cost', () => {
  it('uses purchases until stock counts are available, then the inventory method', () => {
    const { supplier, restaurant, chicken } = setupBasics();
    const buy = (date: string, qty: number, price: number) =>
      createPurchase(db, {
        materialId: chicken.id,
        supplierId: supplier.id,
        serviceId: restaurant.id,
        orderDate: date,
        quantity: qty,
        unitCost: cents(price),
        paymentMethod: 'cash',
        amountPaid: Math.round(qty * cents(price)),
      });
    buy('2026-01-03', 20, 5); // 100
    buy('2026-01-20', 30, 5); // 150
    for (const [date, amount] of [
      ['2026-01-10', 400],
      ['2026-01-25', 600],
    ] as const) {
      createSale(db, { serviceId: restaurant.id, saleDate: date, quantity: 1, unitPrice: cents(amount), paymentMethod: 'cash', amountPaid: cents(amount) });
    }
    let r = restaurantAnalysis(db, { serviceId: restaurant.id, from: '2026-01-01', to: '2026-01-31', groupBy: 'week' });
    expect(r).toMatchObject({ sales: cents(1000), purchases: cents(250), cogs: cents(250), costMethod: 'purchases', salesCount: 2 });
    expect(r.foodCostPct).toBeCloseTo(0.25);

    // Count the stock at the end of January: 10 kg left at 5.00 = 50.00
    const draft = prepareStockCount(db, { serviceId: restaurant.id, date: '2026-01-31' });
    expect(draft).toEqual([expect.objectContaining({ materialId: chicken.id, unitCost: cents(5), purchasedSince: 50 })]);
    createStockCount(db, { serviceId: restaurant.id, countDate: '2026-01-31', lines: [{ materialId: chicken.id, quantity: 10 }] });
    expectAppError(
      () => createStockCount(db, { serviceId: restaurant.id, countDate: '2026-01-31', lines: [{ materialId: chicken.id, quantity: 1 }] }),
      'DUPLICATE',
    );
    // January: the stock was empty before the first order (3 Jan) → 0 + 250 − 50 = 200
    r = restaurantAnalysis(db, { serviceId: restaurant.id, from: '2026-01-01', to: '2026-01-31', groupBy: 'week' });
    expect(r).toMatchObject({ costMethod: 'inventory', cogs: cents(200), grossProfit: cents(800), uncounted: [] });
    expect(r.countPeriods).toEqual([
      expect.objectContaining({ start: null, end: { date: '2026-01-31', value: cents(50) }, firstDay: '2026-01-03', orders: cents(250), used: cents(200), sales: cents(1000), partial: false }),
    ]);

    // February: opening 50 + purchases 60 − closing 20 = 90
    buy('2026-02-10', 10, 6);
    addPrice(db, { materialId: chicken.id, effectiveDate: '2026-02-01', unitCost: cents(6) });
    createStockCount(db, { serviceId: restaurant.id, countDate: '2026-02-28', lines: [{ materialId: chicken.id, quantity: 3.333 }] });
    const feb = restaurantFoodCost(db, restaurant.id, '2026-02-01', '2026-02-28');
    expect(feb).toMatchObject({ method: 'inventory', purchases: cents(60), cost: cents(90) });
    expect(feb.periods).toEqual([
      expect.objectContaining({ start: { date: '2026-01-31', value: cents(50) }, end: { date: '2026-02-28', value: cents(20) }, orders: cents(60), used: cents(90) }),
    ]);
  });
});

describe('transactions and analysis', () => {
  it('summarises money in and out, open bills and profit by service', () => {
    const { supplier, buyer, restaurant, catering, chicken, rice } = setupBasics();
    createPurchase(db, { materialId: chicken.id, supplierId: supplier.id, serviceId: restaurant.id, orderDate: '2026-03-02', quantity: 10, unitCost: cents(6), paymentMethod: 'bill', amountPaid: 0, dueDate: '2026-03-20' });
    createPurchase(db, { materialId: rice.id, supplierId: supplier.id, orderDate: '2026-03-03', quantity: 10, unitCost: cents(2), paymentMethod: 'cash', amountPaid: cents(20) });
    createSale(db, { serviceId: restaurant.id, saleDate: '2026-03-04', quantity: 1, unitPrice: cents(300), paymentMethod: 'phone', amountPaid: cents(300) });
    createSale(db, {
      serviceId: catering.id,
      saleDate: '2026-03-05',
      buyerId: buyer.id,
      quantity: 10,
      unitPrice: cents(25),
      paymentMethod: 'bank',
      amountPaid: cents(100),
      materials: [{ materialId: rice.id, quantity: 4, unitCost: cents(2) }],
    });
    createPayment(db, { direction: 'out', paymentDate: '2026-03-10', amount: cents(50), method: 'cash', category: 'Rent' });
    createPayment(db, { direction: 'out', paymentDate: '2026-03-11', amount: cents(30), method: 'cash', category: 'Salaries & wages', serviceId: restaurant.id });
    createPayment(db, { direction: 'in', paymentDate: '2026-03-12', amount: cents(10), method: 'cash', category: 'Refund received' });

    const period = { from: '2026-03-01', to: '2026-03-31', groupBy: 'week' as const };
    const cash = cashflowSummary(db, period);
    expect(cash.totals).toMatchObject({
      moneyIn: cents(410),
      moneyOut: cents(100),
      net: cents(310),
      salesIn: cents(400),
      purchasesOut: cents(20),
      otherIn: cents(10),
      otherOut: cents(80),
    });
    expect(cash.receivable).toBe(cents(150));
    expect(cash.payable).toBe(cents(60));
    expect(cash.series.reduce((a, s) => a + s.moneyIn, 0)).toBe(cents(410));
    expect(cash.byMethod.find((m) => m.method === 'phone')?.moneyIn).toBe(cents(300));

    const bills = openBills(db);
    expect(bills.receivables.map((b) => b.balance)).toEqual([cents(150)]);
    expect(bills.payables.map((b) => b.balance)).toEqual([cents(60)]);

    const ledger = listLedger(db, { ...period, direction: 'out' });
    expect(ledger.totals.moneyOut).toBe(cents(100));
    expect(listLedger(db, { kind: 'other' }).total).toBe(3);

    const a = analysisOverview(db, period);
    const r = a.services.find((s) => s.serviceId === restaurant.id)!;
    const c = a.services.find((s) => s.serviceId === catering.id)!;
    expect(r).toMatchObject({ revenue: cents(300), materialCost: cents(60), costMethod: 'purchases', otherExpenses: cents(30), netProfit: cents(210) });
    expect(c).toMatchObject({ revenue: cents(250), materialCost: cents(8), grossProfit: cents(242), costMethod: 'usage', received: cents(100), outstanding: cents(150) });
    expect(a.totals).toMatchObject({
      revenue: cents(550),
      materialCost: cents(68),
      grossProfit: cents(482),
      otherIncome: cents(10),
      otherExpenses: cents(80),
      netProfit: cents(412),
      purchased: cents(80),
      purchasedUnassigned: cents(20),
    });
    expect(a.series.reduce((s, b) => s + b.revenue, 0)).toBe(cents(550));
    expect(a.byType.find((t) => t.type === 'restaurant')?.revenue).toBe(cents(300));
    expect(a.topMaterials[0]).toMatchObject({ materialName: 'Chicken', amount: cents(60) });
  });
});

describe('sample data', () => {
  it('keeps the stock of every material above zero, whatever the day it is made', async () => {
    for (const day of ['2026-02-14', '2026-06-30', '2026-09-03', '2027-01-10']) {
      const d = await newDb();
      seedDemoData(d, day);
      expect(listMaterials(d).filter((m) => m.stockQty < 0).map((m) => `${m.name}: ${m.stockQty}`), day).toEqual([]);
    }
  });

  it('generates a consistent demo business', () => {
    seedDemoData(db, '2026-11-30');
    expectAppError(() => seedDemoData(db), 'CONFLICT');
    // No bill may be overpaid.
    expect(Number(db.value('SELECT COUNT(*) FROM sales_v WHERE paid > total'))).toBe(0);
    expect(Number(db.value('SELECT COUNT(*) FROM purchases_v WHERE paid > total'))).toBe(0);
    expect(Number(db.value('SELECT COUNT(*) FROM sales'))).toBeGreaterThan(100);
    expect(Number(db.value('SELECT COUNT(*) FROM stock_counts'))).toBeGreaterThanOrEqual(2);
    const summary = dashboardSummary(db);
    expect(summary.counts.services).toBe(4);
    expect(summary.money.series).toHaveLength(30);
    const restaurant = summary.restaurants[0];
    const r = restaurantAnalysis(db, { serviceId: restaurant.id, from: '2026-10-01', to: '2026-10-31', groupBy: 'week' });
    expect(r.costMethod).toBe('inventory');
    expect(r.foodCostPct).toBeGreaterThan(0.15);
    expect(r.foodCostPct).toBeLessThan(0.5);
    expect(getSettings(db)).toMatchObject({ businessName: 'Sunrise Kitchen & Catering', onboarded: true });
  });
});

describe('saving to disk', () => {
  it('writes the file atomically and reopens it with all data', async () => {
    const SQL = await loadSqlJs(WASM);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'item-mgmt-'));
    const file = path.join(dir, 'data', 'item-management.db');
    const first = openDatabaseFile(SQL, file);
    migrate(first);
    createMaterial(first, { name: 'Persisted material', unit: 'kg' });
    first.close();
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
    const again = openDatabaseFile(SQL, file);
    migrate(again);
    expect(listMaterials(again).map((m) => m.name)).toEqual(['Persisted material']);
    // Foreign keys still enforced after saving (export).
    expect(() => again.run('INSERT INTO purchases (material_id, order_date, quantity, unit_cost, total, payment_method, created_at, updated_at) VALUES (999, ?, 1, 1, 1, ?, ?, ?)', ['2026-01-01', 'cash', 'x', 'x'])).toThrow();
    again.close();
    fs.writeFileSync(file, 'not a database');
    expect(() => openDatabaseFile(SQL, file)).toThrow(/not a valid|damaged/i);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
