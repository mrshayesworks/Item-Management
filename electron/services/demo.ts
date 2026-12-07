import type { PaymentMethod } from '../../shared/constants';
import { addDays, addMonths, endOfMonth, startOfMonth, weekdayIndex } from '../../shared/dates';
import { lineTotal } from '../../shared/money';
import type { AppDatabase } from '../db/database';
import { AppError, today, tr } from './common';
import { createContact } from './contacts';
import { createMaterial, priceAt } from './materials';
import { createPayment } from './payments';
import { createPurchase } from './purchases';
import { createSale } from './sales';
import { createService } from './services';
import { getSettings, updateSettings } from './settings';
import { createStockCount } from './stock';

/** Small deterministic random generator so the sample data is always the same. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isDatabaseEmpty(db: AppDatabase): boolean {
  const n = Number(
    db.value(
      `SELECT (SELECT COUNT(*) FROM contacts) + (SELECT COUNT(*) FROM materials) + (SELECT COUNT(*) FROM services)
        + (SELECT COUNT(*) FROM sales) + (SELECT COUNT(*) FROM payments)`,
    ),
  );
  return n === 0;
}

const DAYS = 95;

export function seedDemoData(db: AppDatabase, todayDate: string = today()): void {
  if (!isDatabaseEmpty(db)) {
    throw new AppError('CONFLICT', tr('Sample data can only be added when there is no data yet.'));
  }
  const rand = rng(20261130);
  const between = (min: number, max: number) => min + (max - min) * rand();
  const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)];
  const money = (value: number) => Math.round(value * 100);
  const start = addDays(todayDate, -DAYS);

  db.transaction(() => {
    // ------------------------------------------------------------ contacts
    const c = (name: string, role: 'buyer' | 'seller' | 'both', job: string, phone: string, extra: Record<string, string> = {}) =>
      createContact(db, { name, role, job, phone, ...extra, force: true }).id;
    // Sellers: the person you deal with, and their company.
    const metro = c('David Brown', 'seller', tr('Sales representative'), '+1 555 0102', { company: tr('Metro Wholesale'), address: '12 Market Road' });
    const freshFarm = c('Tom Becker', 'seller', tr('Owner'), '+1 555 0101', { company: tr('Fresh Farm Co.') });
    const ocean = c('Peter Novak', 'seller', tr('Sales representative'), '+1 555 0103', { company: tr('Ocean Catch Ltd.') });
    const mill = c('Mark Evans', 'seller', tr('Owner'), '+1 555 0104', { company: tr('Golden Mill Supply') });
    const coop = c(tr('Green Valley Coop'), 'both', tr('Farm cooperative'), '+1 555 0105', { notes: tr('Sells us eggs, orders catering for their events.') });
    const school = c(tr('City School'), 'buyer', tr('School canteen'), '+1 555 0201', { address: '45 Park Avenue' });
    const events = c(tr('Bright Events'), 'buyer', tr('Event planner'), '+1 555 0202');
    const anna = c('Anna Smith', 'buyer', tr('Teacher'), '+1 555 0301');
    const john = c('John Miller', 'buyer', tr('Engineer'), '+1 555 0302');
    const maria = c('Maria Garcia', 'buyer', tr('Shop owner'), '+1 555 0303');
    const leo = c('Leo Chen', 'buyer', tr('Office manager'), '+1 555 0304');
    const chef = c('Sam Taylor', 'seller', tr('Head chef (staff)'), '+1 555 0401', { notes: tr('Prepares catering orders.') });

    // ------------------------------------------------------------ services
    const restaurant = createService(db, {
      name: tr('Café & Restaurant'),
      type: 'restaurant',
      category: tr('Food service'),
      unit: tr('day'),
      defaultPrice: 0,
      description: tr('Dine-in and take-away. Daily sales are recorded by payment method.'),
    }).id;

    // ------------------------------------------------------------ materials
    type Mat = { id: number; base: number; trend: number; noise: number; supplier: number };
    const mats: Record<string, Mat> = {};
    const m = (
      key: string,
      name: string,
      category: string,
      unit: string,
      supplier: number,
      base: number,
      opts: { service?: number | null; trend?: number; noise?: number } = {},
    ) => {
      const id = createMaterial(db, {
        name,
        unit,
        category,
        defaultSupplierId: supplier,
        defaultServiceId: opts.service ?? null,
      }).id;
      mats[key] = { id, base, trend: opts.trend ?? 0, noise: opts.noise ?? 0.03, supplier };
    };
    m('chicken', tr('Chicken breast'), tr('Meat & poultry'), 'kg', metro, 6.8, { service: restaurant, trend: 0.09 });
    m('beef', tr('Beef'), tr('Meat & poultry'), 'kg', metro, 11.5, { service: restaurant, trend: 0.04 });
    m('salmon', tr('Salmon fillet'), tr('Fish & seafood'), 'kg', ocean, 18, { service: restaurant, noise: 0.06 });
    m('tomatoes', tr('Tomatoes'), tr('Vegetables & fruit'), 'kg', freshFarm, 2.2, { service: restaurant, noise: 0.12 });
    m('onions', tr('Onions'), tr('Vegetables & fruit'), 'kg', freshFarm, 1.1, { service: restaurant });
    m('veg', tr('Mixed vegetables'), tr('Vegetables & fruit'), 'kg', freshFarm, 3, { service: restaurant, noise: 0.08 });
    m('rice', tr('Rice'), tr('Dry goods & grocery'), 'kg', metro, 1.6, { service: restaurant });
    m('oil', tr('Cooking oil'), tr('Dry goods & grocery'), 'L', metro, 2.9, { service: restaurant, trend: 0.05 });
    m('coffee', tr('Coffee beans'), tr('Beverages'), 'kg', metro, 16, { service: restaurant });
    m('milk', tr('Milk'), tr('Dairy & eggs'), 'L', metro, 1.2, { service: restaurant });
    m('flour', tr('Flour'), tr('Bakery & flour'), 'kg', mill, 0.9);
    m('sugar', tr('Sugar'), tr('Bakery & flour'), 'kg', mill, 1.05);
    m('eggs', tr('Eggs'), tr('Dairy & eggs'), 'pcs', coop, 0.25, { trend: 0.06 });
    m('butter', tr('Butter'), tr('Dairy & eggs'), 'kg', metro, 8.2);
    m('cream', tr('Whipping cream'), tr('Dairy & eggs'), 'L', metro, 4.5);
    m('boxes', tr('Disposable food boxes'), tr('Packaging'), 'pcs', metro, 0.18);
    m('cchicken', tr('Chicken thighs (catering)'), tr('Meat & poultry'), 'kg', metro, 5.9, { trend: 0.07 });

    // Price on a date: base price, a gradual trend over the period and a little day-to-day noise.
    const priceOn = (key: string, date: string) => {
      const mat = mats[key];
      const progress = Math.max(0, Math.min(1, (Date.parse(date) - Date.parse(start)) / 86400000 / DAYS));
      const value = mat.base * (1 + mat.trend * progress) * (1 + (rand() - 0.5) * 2 * mat.noise);
      return money(value);
    };

    // ------------------------------------------------------------ normal services (with default materials)
    const catering = createService(db, {
      name: tr('Catering for events'),
      type: 'normal',
      category: tr('Catering'),
      unit: tr('person'),
      defaultPrice: money(25),
      description: tr('Buffet for parties, meetings and events. Price per person.'),
      materials: [
        { materialId: mats.cchicken.id, quantity: 0.22 },
        { materialId: mats.rice.id, quantity: 0.12 },
        { materialId: mats.veg.id, quantity: 0.18 },
        { materialId: mats.oil.id, quantity: 0.02 },
        { materialId: mats.boxes.id, quantity: 1 },
      ],
    }).id;
    const cake = createService(db, {
      name: tr('Custom birthday cake'),
      type: 'normal',
      category: tr('Bakery'),
      unit: tr('cake'),
      defaultPrice: money(48),
      description: tr('Made to order. Two-day notice.'),
      materials: [
        { materialId: mats.flour.id, quantity: 0.5 },
        { materialId: mats.sugar.id, quantity: 0.3 },
        { materialId: mats.eggs.id, quantity: 6 },
        { materialId: mats.butter.id, quantity: 0.25 },
        { materialId: mats.cream.id, quantity: 0.4 },
      ],
    }).id;
    const lunch = createService(db, {
      name: tr('Lunch box delivery'),
      type: 'normal',
      category: tr('Catering'),
      unit: tr('box'),
      defaultPrice: money(8.5),
      description: tr('Weekly lunch boxes for schools and offices.'),
      materials: [
        { materialId: mats.cchicken.id, quantity: 0.15 },
        { materialId: mats.rice.id, quantity: 0.12 },
        { materialId: mats.veg.id, quantity: 0.1 },
        { materialId: mats.boxes.id, quantity: 1 },
      ],
    }).id;

    // ------------------------------------------------------------ purchases (orders)
    const purchase = (
      key: string,
      date: string,
      qty: number,
      opts: { service?: number | null; method?: PaymentMethod; paid?: 'full' | 'none' | 'half'; dueDays?: number; supplier?: number } = {},
    ) => {
      const unitCost = priceOn(key, date);
      const total = lineTotal(qty, unitCost);
      const paidMode = opts.paid ?? 'full';
      const amountPaid = paidMode === 'full' ? total : paidMode === 'half' ? Math.round(total / 2) : 0;
      const p = createPurchase(db, {
        materialId: mats[key].id,
        supplierId: opts.supplier ?? mats[key].supplier,
        serviceId: opts.service === undefined ? null : opts.service,
        orderDate: date,
        quantity: qty,
        unitCost,
        paymentMethod: opts.method ?? 'cash',
        amountPaid,
        dueDate: amountPaid < total ? addDays(date, opts.dueDays ?? 14) : null,
        force: true,
      });
      return p;
    };

    const unpaidMetro: { id: number; date: string; total: number }[] = [];
    for (let d = start; d <= todayDate; d = addDays(d, 1)) {
      const wd = weekdayIndex(d);
      const age = (Date.parse(todayDate) - Date.parse(d)) / 86400000;
      const f = () => between(0.85, 1.2);
      if (wd === 0) {
        // Monday delivery for the restaurant
        const metroBill = (key: string, qty: number) => {
          const p = purchase(key, d, qty, { service: restaurant, method: 'bill', paid: 'none', dueDays: 30 });
          unpaidMetro.push({ id: p.id, date: d, total: p.total });
        };
        metroBill('chicken', Math.round(32 * f()));
        metroBill('beef', Math.round(15 * f()));
        metroBill('rice', 30);
        metroBill('milk', Math.round(38 * f()));
        purchase('tomatoes', d, Math.round(24 * f()), { service: restaurant, method: 'cash' });
        purchase('onions', d, 18, { service: restaurant, method: 'cash' });
        purchase('veg', d, Math.round(30 * f()), { service: restaurant, method: 'cash' });
      }
      if (wd === 3) {
        // Thursday delivery
        const metroBill = (key: string, qty: number) => {
          const p = purchase(key, d, qty, { service: restaurant, method: 'bill', paid: 'none', dueDays: 30 });
          unpaidMetro.push({ id: p.id, date: d, total: p.total });
        };
        metroBill('chicken', Math.round(36 * f()));
        metroBill('milk', Math.round(36 * f()));
        purchase('salmon', d, Math.round(12 * f()), { service: restaurant, method: 'bank' });
        purchase('tomatoes', d, Math.round(22 * f()), { service: restaurant, method: 'cash' });
        purchase('veg', d, Math.round(30 * f()), { service: restaurant, method: 'cash' });
        if (Math.floor(age / 7) % 2 === 0) {
          metroBill('oil', 24);
          metroBill('coffee', 7);
        }
      }
      if (wd === 1 && Math.floor(age / 7) % 2 === 0) {
        // Every other Tuesday: bakery & catering stock (not tied to one service)
        purchase('flour', d, 25, { method: 'bank', paid: age < 20 ? 'half' : 'full', dueDays: 21 });
        purchase('sugar', d, 15, { method: 'bank' });
        purchase('eggs', d, 180, { method: 'cash' });
        purchase('butter', d, 6, { service: cake, method: 'bank' });
        purchase('cream', d, 8, { service: cake, method: 'bank' });
        // Enough for the catering events and the weekly lunch boxes, so the estimated stock stays positive.
        purchase('cchicken', d, Math.round(42 * f()), { service: catering, method: 'cash' });
        purchase('boxes', d, 400, { method: 'bill', paid: age < 25 ? 'none' : 'full', dueDays: 30 });
      }
    }

    // Monthly settlement of the Metro bill (bank transfer) for orders older than ~30 days.
    for (const bill of unpaidMetro) {
      const age = (Date.parse(todayDate) - Date.parse(bill.date)) / 86400000;
      if (age > 34) {
        const payDate = addDays(bill.date, 28);
        if (payDate <= todayDate) createPayment(db, { purchaseId: bill.id, paymentDate: payDate, amount: bill.total, method: 'bank' });
      } else if (age > 22) {
        const payDate = addDays(bill.date, 20);
        if (payDate <= todayDate) {
          createPayment(db, { purchaseId: bill.id, paymentDate: payDate, amount: Math.round(bill.total / 2), method: 'bank' });
        }
      }
    }

    // ------------------------------------------------------------ restaurant daily sales
    const weekdayBase = [0, 620, 680, 760, 1050, 1260, 980]; // Monday closed
    for (let d = start; d <= todayDate; d = addDays(d, 1)) {
      const base = weekdayBase[weekdayIndex(d)];
      if (!base) continue;
      const total = money(base * between(0.82, 1.18));
      const cash = Math.round((total * between(0.5, 0.65)) / 100) * 100;
      const bank = total - cash;
      const add = (amount: number, method: PaymentMethod, label: string) => {
        if (amount <= 0) return;
        createSale(db, {
          serviceId: restaurant,
          saleDate: d,
          description: label,
          quantity: 1,
          unitPrice: amount,
          paymentMethod: method,
          amountPaid: amount,
        });
      };
      add(cash, 'cash', tr('Daily sales (cash)'));
      add(bank, 'bank', tr('Daily sales (bank transfer)'));
      if (rand() < 0.25) add(money(between(40, 120)), 'phone', tr('Take-away orders'));
    }

    // ------------------------------------------------------------ normal service sales
    const materialsFor = (serviceMaterials: { key: string; qty: number }[], qty: number, date: string) =>
      serviceMaterials.map((sm) => ({
        materialId: mats[sm.key].id,
        quantity: Math.round(sm.qty * qty * 1000) / 1000,
        unitCost: priceAt(db, mats[sm.key].id, date)?.unitCost ?? 0,
      }));
    const cateringRecipe = [
      { key: 'cchicken', qty: 0.22 },
      { key: 'rice', qty: 0.12 },
      { key: 'veg', qty: 0.18 },
      { key: 'oil', qty: 0.02 },
      { key: 'boxes', qty: 1 },
    ];
    const cakeRecipe = [
      { key: 'flour', qty: 0.5 },
      { key: 'sugar', qty: 0.3 },
      { key: 'eggs', qty: 6 },
      { key: 'butter', qty: 0.25 },
      { key: 'cream', qty: 0.4 },
    ];
    const lunchRecipe = [
      { key: 'cchicken', qty: 0.15 },
      { key: 'rice', qty: 0.12 },
      { key: 'veg', qty: 0.1 },
      { key: 'boxes', qty: 1 },
    ];

    // Catering events every ~10 days
    const eventNames = [tr('Wedding reception'), tr('Company meeting'), tr('Birthday party'), tr('Graduation party'), tr('Charity dinner'), tr('Family reunion')];
    for (let d = addDays(start, 4); d <= todayDate; d = addDays(d, Math.round(between(8, 13)))) {
      const persons = Math.round(between(30, 110));
      const buyer = pick([events, events, coop, leo, maria]);
      const unitPrice = money(pick([24, 25, 25, 27, 30]));
      const total = lineTotal(persons, unitPrice);
      const age = (Date.parse(todayDate) - Date.parse(d)) / 86400000;
      const deposit = Math.round(total * 0.5);
      const sale = createSale(db, {
        serviceId: catering,
        saleDate: d,
        buyerId: buyer,
        sellerId: chef,
        description: pick(eventNames),
        quantity: persons,
        unitPrice,
        paymentMethod: 'bank',
        amountPaid: deposit,
        dueDate: addDays(d, 14),
        materials: materialsFor(cateringRecipe, persons, d),
        force: true,
      });
      const payDate = addDays(d, Math.round(between(5, 13)));
      if (age > 20 && payDate <= todayDate) {
        createPayment(db, { saleId: sale.id, paymentDate: payDate, amount: sale.total - deposit, method: 'bank' });
      }
    }

    // Cakes every 3-4 days
    const cakeNames = [tr('Chocolate cake'), tr('Strawberry cream cake'), tr('Vanilla cake'), tr('Carrot cake'), tr('Fruit cake')];
    for (let d = addDays(start, 1); d <= todayDate; d = addDays(d, Math.round(between(2, 5)))) {
      const price = money(pick([45, 48, 52, 55, 60]));
      createSale(db, {
        serviceId: cake,
        saleDate: d,
        buyerId: pick([anna, john, maria, leo, anna, coop]),
        description: pick(cakeNames),
        quantity: 1,
        unitPrice: price,
        paymentMethod: pick<PaymentMethod>(['cash', 'bank', 'phone']),
        amountPaid: price,
        materials: materialsFor(cakeRecipe, 1, d),
        force: true,
      });
    }

    // Weekly lunch boxes for City School, paid monthly by invoice
    for (let d = start; d <= todayDate; d = addDays(d, 1)) {
      if (weekdayIndex(d) !== 2) continue; // every Wednesday
      const boxes = Math.round(between(40, 65));
      const sale = createSale(db, {
        serviceId: lunch,
        saleDate: d,
        buyerId: school,
        description: tr('Weekly lunch boxes'),
        quantity: boxes,
        unitPrice: money(8.5),
        paymentMethod: 'bill',
        amountPaid: 0,
        dueDate: addDays(endOfMonth(d), 10),
        materials: materialsFor(lunchRecipe, boxes, d),
        force: true,
      });
      const payDate = addDays(endOfMonth(d), 5);
      if (payDate <= todayDate) createPayment(db, { saleId: sale.id, paymentDate: payDate, amount: sale.total, method: 'bank' });
    }

    // ------------------------------------------------------------ other income & expenses
    for (let month = startOfMonth(start); month <= todayDate; month = addMonths(month, 1)) {
      const day = (n: number) => addDays(month, n - 1);
      const add = (date: string, direction: 'in' | 'out', amount: number, category: string, opts: { service?: number; method?: PaymentMethod; note?: string; contact?: number } = {}) => {
        if (date < start || date > todayDate) return;
        createPayment(db, {
          direction,
          paymentDate: date,
          amount: money(amount),
          method: opts.method ?? 'bank',
          category,
          serviceId: opts.service ?? null,
          contactId: opts.contact ?? null,
          note: opts.note ?? null,
        });
      };
      add(day(1), 'out', 1500, tr('Rent'), { note: tr('Monthly rent for the premises') });
      add(day(5), 'out', between(260, 340), tr('Electricity, water & gas'), { service: restaurant });
      add(day(15), 'out', 2200, tr('Salaries & wages'), { service: restaurant, note: tr('Kitchen & service staff') });
      add(day(28), 'out', 900, tr('Salaries & wages'), { service: catering, contact: chef, note: tr('Chef salary (catering)') });
      add(day(10), 'out', between(60, 140), tr('Marketing'), { method: 'bank', note: tr('Social media ads') });
    }
    createPayment(db, {
      direction: 'in',
      paymentDate: addDays(todayDate, -40),
      amount: money(120),
      method: 'bank',
      category: tr('Refund received'),
      note: tr('Returned damaged boxes'),
      contactId: metro,
    });

    // ------------------------------------------------------------ restaurant stock counts (end of month)
    const restaurantMaterials: [string, number][] = [
      ['chicken', 9],
      ['beef', 5],
      ['salmon', 3],
      ['tomatoes', 6],
      ['onions', 7],
      ['veg', 8],
      ['rice', 14],
      ['oil', 10],
      ['coffee', 3],
      ['milk', 12],
    ];
    for (const offset of [-3, -2, -1]) {
      const countDate = endOfMonth(addMonths(todayDate, offset));
      if (countDate <= start || countDate >= todayDate) continue;
      createStockCount(db, {
        serviceId: restaurant,
        countDate,
        notes: tr('End of month count'),
        lines: restaurantMaterials.map(([key, qty]) => ({
          materialId: mats[key].id,
          quantity: Math.round(qty * between(0.7, 1.3) * 10) / 10,
        })),
      });
    }

    const settings = getSettings(db);
    updateSettings(db, {
      businessName: settings.businessName || tr('Sunrise Kitchen & Catering'),
      onboarded: true,
    });
  });
}
