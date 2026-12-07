import { currencyCodeFor } from '../../shared/constants';
import { normalizeKey } from '../services/common';
import { DEFAULT_PASSWORD, DEFAULT_USERNAME, hashPassword } from '../services/passwords';
import { tr } from '../translate';
import type { AppDatabase } from './database';

/**
 * Schema versions. Each entry upgrades the database by one version; the current
 * version is stored in PRAGMA user_version. Never edit a released migration:
 * add a new one instead.
 */
const MIGRATIONS: ((db: AppDatabase) => void)[] = [
  // v1 — initial schema
  (db) => {
    db.exec(`
      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- Buyers (customers) and sellers (suppliers)
      CREATE TABLE contacts (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        name_key   TEXT NOT NULL,
        role       TEXT NOT NULL DEFAULT 'buyer' CHECK (role IN ('buyer','seller','both')),
        job        TEXT,
        phone      TEXT,
        email      TEXT,
        address    TEXT,
        notes      TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_contacts_name_key ON contacts(name_key);

      -- Services that are sold. type 'restaurant' = sales without buyer / per-item materials.
      CREATE TABLE services (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        name          TEXT NOT NULL,
        name_key      TEXT NOT NULL UNIQUE,
        type          TEXT NOT NULL CHECK (type IN ('normal','restaurant')),
        category      TEXT,
        unit          TEXT,
        default_price INTEGER NOT NULL DEFAULT 0 CHECK (default_price >= 0),
        description   TEXT,
        is_active     INTEGER NOT NULL DEFAULT 1,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );

      -- Materials catalog (unique names)
      CREATE TABLE materials (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        name                TEXT NOT NULL,
        name_key            TEXT NOT NULL UNIQUE,
        unit                TEXT NOT NULL,
        category            TEXT,
        default_supplier_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
        default_service_id  INTEGER REFERENCES services(id) ON DELETE SET NULL,
        notes               TEXT,
        created_at          TEXT NOT NULL,
        updated_at          TEXT NOT NULL
      );

      -- Default materials used by one unit of a normal service (pre-fills new sales)
      CREATE TABLE service_materials (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id  INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
        quantity    REAL NOT NULL CHECK (quantity > 0),
        UNIQUE (service_id, material_id)
      );

      -- Material orders (purchases from sellers)
      CREATE TABLE purchases (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        material_id    INTEGER NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
        supplier_id    INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
        service_id     INTEGER REFERENCES services(id) ON DELETE SET NULL,
        order_date     TEXT NOT NULL,
        quantity       REAL NOT NULL CHECK (quantity > 0),
        unit_cost      INTEGER NOT NULL CHECK (unit_cost >= 0),
        total          INTEGER NOT NULL CHECK (total >= 0),
        payment_method TEXT NOT NULL,
        due_date       TEXT,
        reference      TEXT,
        notes          TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE INDEX idx_purchases_date ON purchases(order_date);
      CREATE INDEX idx_purchases_material ON purchases(material_id);
      CREATE INDEX idx_purchases_supplier ON purchases(supplier_id);
      CREATE INDEX idx_purchases_service ON purchases(service_id);

      -- Price history: every order adds a price; prices can also be changed by hand.
      CREATE TABLE material_prices (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        material_id    INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
        effective_date TEXT NOT NULL,
        unit_cost      INTEGER NOT NULL CHECK (unit_cost >= 0),
        source         TEXT NOT NULL CHECK (source IN ('manual','purchase')),
        purchase_id    INTEGER UNIQUE REFERENCES purchases(id) ON DELETE CASCADE,
        note           TEXT,
        created_at     TEXT NOT NULL
      );
      CREATE INDEX idx_material_prices_lookup ON material_prices(material_id, effective_date);

      -- Sales of services (the selling history)
      CREATE TABLE sales (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id     INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
        sale_date      TEXT NOT NULL,
        buyer_id       INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
        seller_id      INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
        description    TEXT,
        quantity       REAL NOT NULL CHECK (quantity > 0),
        unit_price     INTEGER NOT NULL CHECK (unit_price >= 0),
        discount       INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
        total          INTEGER NOT NULL CHECK (total >= 0),
        material_cost  INTEGER NOT NULL DEFAULT 0 CHECK (material_cost >= 0),
        payment_method TEXT NOT NULL,
        due_date       TEXT,
        reference      TEXT,
        notes          TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE INDEX idx_sales_date ON sales(sale_date);
      CREATE INDEX idx_sales_service ON sales(service_id);
      CREATE INDEX idx_sales_buyer ON sales(buyer_id);
      CREATE INDEX idx_sales_seller ON sales(seller_id);

      -- Materials used by a sale of a normal service (cost = quantity x price on the sale date)
      CREATE TABLE sale_materials (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
        quantity    REAL NOT NULL CHECK (quantity > 0),
        unit_cost   INTEGER NOT NULL CHECK (unit_cost >= 0),
        total_cost  INTEGER NOT NULL CHECK (total_cost >= 0)
      );
      CREATE INDEX idx_sale_materials_sale ON sale_materials(sale_id);
      CREATE INDEX idx_sale_materials_material ON sale_materials(material_id);

      -- Every movement of money: received for sales, paid for orders, other income/expenses
      CREATE TABLE payments (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        direction    TEXT NOT NULL CHECK (direction IN ('in','out')),
        payment_date TEXT NOT NULL,
        amount       INTEGER NOT NULL CHECK (amount > 0),
        method       TEXT NOT NULL,
        sale_id      INTEGER REFERENCES sales(id) ON DELETE CASCADE,
        purchase_id  INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
        contact_id   INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
        service_id   INTEGER REFERENCES services(id) ON DELETE SET NULL,
        category     TEXT,
        note         TEXT,
        created_at   TEXT NOT NULL,
        CHECK (sale_id IS NULL OR purchase_id IS NULL)
      );
      CREATE INDEX idx_payments_date ON payments(payment_date);
      CREATE INDEX idx_payments_sale ON payments(sale_id);
      CREATE INDEX idx_payments_purchase ON payments(purchase_id);
      CREATE INDEX idx_payments_contact ON payments(contact_id);

      -- Periodic stock counts (opening / closing inventory for restaurant food cost)
      CREATE TABLE stock_counts (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id  INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
        count_date  TEXT NOT NULL,
        total_value INTEGER NOT NULL DEFAULT 0,
        notes       TEXT,
        created_at  TEXT NOT NULL,
        UNIQUE (service_id, count_date)
      );

      CREATE TABLE stock_count_lines (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        stock_count_id INTEGER NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
        material_id    INTEGER NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
        quantity       REAL NOT NULL CHECK (quantity >= 0),
        unit_cost      INTEGER NOT NULL CHECK (unit_cost >= 0),
        value          INTEGER NOT NULL CHECK (value >= 0),
        UNIQUE (stock_count_id, material_id)
      );
      CREATE INDEX idx_stock_lines_material ON stock_count_lines(material_id);

      -- Sales / purchases together with the amount paid so far
      CREATE VIEW sales_v AS
        SELECT s.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.sale_id = s.id), 0) AS paid
        FROM sales s;

      CREATE VIEW purchases_v AS
        SELECT pu.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.purchase_id = pu.id), 0) AS paid
        FROM purchases pu;
    `);
  },

  // v2 — company of a contact, shown with the name and the phone (for example the company of a seller).
  // The email column is no longer used (the program is local), but it is kept so old data stays readable.
  (db) => {
    db.exec('ALTER TABLE contacts ADD COLUMN company TEXT');
  },

  // v3 — login (user "admin", password "admin123" until it is changed) and sales in other currencies.
  (db) => {
    db.exec(`
      CREATE TABLE users (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        username         TEXT NOT NULL,
        username_key     TEXT NOT NULL UNIQUE,
        password_hash    TEXT NOT NULL,
        default_password INTEGER NOT NULL DEFAULT 1,
        keep_default     INTEGER NOT NULL DEFAULT 0,
        last_login_at    TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );

      -- Other currencies a sale can be made in. rate = value of 1 unit in the main currency (settings).
      CREATE TABLE currencies (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        code       TEXT NOT NULL,
        code_key   TEXT NOT NULL UNIQUE,
        symbol     TEXT NOT NULL,
        position   TEXT NOT NULL DEFAULT 'before' CHECK (position IN ('before','after')),
        decimals   INTEGER NOT NULL DEFAULT 2 CHECK (decimals IN (0, 2)),
        rate       REAL NOT NULL CHECK (rate > 0),
        is_active  INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- A sale in another currency keeps its amounts in that currency (fx_*) and the rate of the sale;
      -- unit_price, discount, total and the payments stay in the main currency, so every total adds up.
      ALTER TABLE sales ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE sales ADD COLUMN fx_rate REAL;
      ALTER TABLE sales ADD COLUMN fx_unit_price INTEGER;
      ALTER TABLE sales ADD COLUMN fx_discount INTEGER;
      ALTER TABLE sales ADD COLUMN fx_total INTEGER;
      -- A payment of such a sale, in the currency of the sale.
      ALTER TABLE payments ADD COLUMN fx_amount INTEGER;
    `);
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO users (username, username_key, password_hash, default_password, keep_default, created_at, updated_at)
       VALUES (?, ?, ?, 1, 0, ?, ?)`,
      [DEFAULT_USERNAME, DEFAULT_USERNAME, hashPassword(DEFAULT_PASSWORD), now, now],
    );
  },

  // v4 — currencies without exchange rates. Every order, price, service, sale, payment and stock count keeps the
  // currency it was made in, and totals are shown currency by currency. The main currency of the settings becomes
  // the default currency of the list; sales made in another currency at a rate (v3) keep the amounts typed in it.
  (db) => {
    const setting = (key: string): unknown => {
      try {
        return JSON.parse(db.value<string>('SELECT value FROM settings WHERE key = ?', [key]) ?? 'null');
      } catch {
        return null;
      }
    };
    const symbolSetting = setting('currencySymbol');
    const symbol = typeof symbolSetting === 'string' && symbolSetting.trim() ? symbolSetting.trim().slice(0, 8) : '$';
    const position = setting('currencyPosition') === 'after' ? 'after' : 'before';
    const decimals = setting('currencyDecimals') === 0 ? 0 : 2;
    const guess = currencyCodeFor(symbol) ?? symbol.toUpperCase().slice(0, 10);
    let code = guess;
    for (let i = 2; db.value('SELECT 1 FROM currencies WHERE code_key = ?', [normalizeKey(code)]); i++) code = `${guess.slice(0, 7)} ${i}`;
    const now = new Date().toISOString();
    const main = db.run(
      `INSERT INTO currencies (code, code_key, symbol, position, decimals, rate, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
      [code, normalizeKey(code), symbol, position, decimals, now, now],
    ).lastInsertId;
    db.run("INSERT INTO settings (key, value) VALUES ('defaultCurrencyId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
      JSON.stringify(main),
    ]);
    db.run("DELETE FROM settings WHERE key IN ('currencySymbol', 'currencyPosition', 'currencyDecimals')");
    // Version 5 brings exchange rates back: the rates of version 3 (of each currency, and of each sale made in
    // another currency) are kept here for it when both upgrades run together.
    db.exec(`
      CREATE TABLE v3_rates (kind TEXT NOT NULL, id INTEGER NOT NULL, rate REAL NOT NULL, PRIMARY KEY (kind, id));
      INSERT INTO v3_rates (kind, id, rate) SELECT 'currency', id, rate FROM currencies WHERE rate > 0;
      INSERT INTO v3_rates (kind, id, rate) SELECT 'sale', id, fx_rate FROM sales WHERE currency_id IS NOT NULL AND fx_rate > 0;
    `);

    db.exec(`
      UPDATE sales SET unit_price = fx_unit_price, discount = COALESCE(fx_discount, 0), total = fx_total
        WHERE currency_id IS NOT NULL AND fx_total IS NOT NULL AND fx_unit_price IS NOT NULL;
      UPDATE payments SET amount = fx_amount WHERE sale_id IS NOT NULL AND fx_amount IS NOT NULL AND fx_amount > 0;

      ALTER TABLE purchases ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE material_prices ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE services ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE sale_materials ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE payments ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
      ALTER TABLE stock_count_lines ADD COLUMN currency_id INTEGER REFERENCES currencies(id) ON DELETE RESTRICT;
    `);
    for (const table of ['sales', 'purchases', 'material_prices', 'services', 'sale_materials', 'stock_count_lines']) {
      db.run(`UPDATE ${table} SET currency_id = ? WHERE currency_id IS NULL`, [main]);
    }
    // A payment is in the currency of the sale or order it pays.
    db.run('UPDATE payments SET currency_id = COALESCE((SELECT s.currency_id FROM sales s WHERE s.id = payments.sale_id), ?)', [main]);
    db.exec(`
      -- The material cost of a sale: what was bought in the currency of the sale.
      UPDATE sales SET material_cost = COALESCE(
        (SELECT SUM(sm.total_cost) FROM sale_materials sm WHERE sm.sale_id = sales.id AND sm.currency_id = sales.currency_id), 0);

      ALTER TABLE sales DROP COLUMN fx_rate;
      ALTER TABLE sales DROP COLUMN fx_unit_price;
      ALTER TABLE sales DROP COLUMN fx_discount;
      ALTER TABLE sales DROP COLUMN fx_total;
      ALTER TABLE payments DROP COLUMN fx_amount;
      ALTER TABLE currencies DROP COLUMN rate;

      CREATE INDEX idx_sales_currency ON sales(currency_id);
      CREATE INDEX idx_purchases_currency ON purchases(currency_id);
      CREATE INDEX idx_payments_currency ON payments(currency_id);
      CREATE INDEX idx_sale_materials_currency ON sale_materials(currency_id);
    `);
  },

  // v5 — exchange rates again. Every currency has a rate (the value of 1 unit in the main currency), and every
  // order, sale, payment, material line of a sale and stock count line keeps the rate it was made at, so totals,
  // the home page, transactions and analysis are in the main currency. Coming from version 3, its rates are used
  // again. Otherwise the rates of the other currencies used before are not known (version 4 had none): they stay
  // empty and the program asks for them after the login.
  // The payment methods become cash, bank transfer, phone payment and bill / invoice.
  (db) => {
    db.exec(`
      ALTER TABLE currencies ADD COLUMN rate REAL;
      ALTER TABLE sales ADD COLUMN rate REAL;
      ALTER TABLE purchases ADD COLUMN rate REAL;
      ALTER TABLE payments ADD COLUMN rate REAL;
      ALTER TABLE sale_materials ADD COLUMN rate REAL;
      ALTER TABLE stock_count_lines ADD COLUMN rate REAL;
    `);
    let main: number | null = null;
    try {
      const stored = JSON.parse(db.value<string>("SELECT value FROM settings WHERE key = 'defaultCurrencyId'") ?? 'null');
      if (typeof stored === 'number' && db.value('SELECT 1 FROM currencies WHERE id = ?', [stored])) main = stored;
    } catch {
      main = null;
    }
    main ??= db.value<number>('SELECT id FROM currencies ORDER BY is_active DESC, id LIMIT 1');
    if (main) {
      db.run('UPDATE currencies SET rate = 1 WHERE id = ?', [main]);
      for (const table of ['sales', 'purchases', 'payments', 'sale_materials', 'stock_count_lines']) {
        db.run(`UPDATE ${table} SET rate = 1 WHERE currency_id = ?`, [main]);
      }
    }
    if (db.value("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'v3_rates'")) {
      db.exec(`
        UPDATE currencies SET rate = (SELECT r.rate FROM v3_rates r WHERE r.kind = 'currency' AND r.id = currencies.id)
          WHERE rate IS NULL;
        UPDATE sales SET rate = (SELECT r.rate FROM v3_rates r WHERE r.kind = 'sale' AND r.id = sales.id) WHERE rate IS NULL;
        DROP TABLE v3_rates;
      `);
    }
    // Records still without a rate take the rate of their currency, if it has one; payments that of their bill.
    for (const table of ['sales', 'purchases', 'sale_materials', 'stock_count_lines']) {
      db.run(`UPDATE ${table} SET rate = (SELECT c.rate FROM currencies c WHERE c.id = ${table}.currency_id) WHERE rate IS NULL`);
    }
    db.exec(`
      UPDATE payments SET rate = CASE
          WHEN sale_id IS NOT NULL THEN (SELECT s.rate FROM sales s WHERE s.id = payments.sale_id)
          WHEN purchase_id IS NOT NULL THEN (SELECT p.rate FROM purchases p WHERE p.id = payments.purchase_id)
          ELSE (SELECT c.rate FROM currencies c WHERE c.id = payments.currency_id) END
        WHERE rate IS NULL;
      -- The material cost of a sale, in its currency: materials bought in another currency are converted.
      UPDATE sales SET material_cost = COALESCE((
          SELECT SUM(CASE WHEN sm.currency_id = sales.currency_id THEN sm.total_cost
            ELSE CAST(ROUND((sm.total_cost) * (sm.rate / sales.rate)) AS INTEGER) END)
          FROM sale_materials sm WHERE sm.sale_id = sales.id), 0);
    `);
    const method = (column: string) =>
      `${column} = CASE ${column} WHEN 'card' THEN 'bank' WHEN 'check' THEN 'bank' WHEN 'mobile' THEN 'phone' WHEN 'other' THEN 'cash' ELSE ${column} END`;
    db.exec(`
      UPDATE payments SET ${method('method')};
      UPDATE sales SET ${method('payment_method')};
      UPDATE purchases SET ${method('payment_method')};
    `);
  },
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function currentVersion(db: AppDatabase): number {
  return Number(db.value('PRAGMA user_version') ?? 0);
}

/** Upgrades the database to the latest version (`target`: a given version, for tests of the upgrades). */
export function migrate(db: AppDatabase, target = MIGRATIONS.length): void {
  const version = currentVersion(db);
  if (version > MIGRATIONS.length) {
    throw new Error(tr('This data file was created by a newer version of Item-Management. Please install the latest version.'));
  }
  for (let v = version; v < Math.min(target, MIGRATIONS.length); v++) {
    db.transaction(() => {
      MIGRATIONS[v](db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

const REQUIRED_TABLES = ['settings', 'contacts', 'services', 'materials', 'purchases', 'sales', 'payments'];

/** True when the database has the tables of an Item-Management data file. */
export function looksLikeAppDatabase(db: AppDatabase): boolean {
  const rows = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
  const names = new Set(rows.map((r) => r.name));
  return REQUIRED_TABLES.every((t) => names.has(t));
}
