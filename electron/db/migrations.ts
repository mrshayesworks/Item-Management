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
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function currentVersion(db: AppDatabase): number {
  return Number(db.value('PRAGMA user_version') ?? 0);
}

export function migrate(db: AppDatabase): void {
  const version = currentVersion(db);
  if (version > MIGRATIONS.length) {
    throw new Error(tr('This data file was created by a newer version of Item-Management. Please install the latest version.'));
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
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
