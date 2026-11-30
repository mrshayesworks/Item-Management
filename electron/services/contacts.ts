import { CONTACT_ROLES } from '../../shared/constants';
import type {
  Contact,
  ContactDetail,
  ContactInput,
  ContactListItem,
  ContactOption,
  ContactQuery,
  ContactRole,
} from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, Validator, Where, digitsOnly, msg, normalizeKey, nowIso, requireRow, tr } from './common';
import { listLedger } from './payments';
import { listPurchases } from './purchases';
import { listSales } from './sales';

const ROLE_VALUES = CONTACT_ROLES.map((r) => r.value);

const CONTACT_SQL = `
SELECT c.id, c.name, c.role, c.company, c.job, c.phone, c.address, c.notes,
  c.created_at AS createdAt, c.updated_at AS updatedAt,
  COALESCE(sa.cnt, 0) AS salesCount, COALESCE(sa.total, 0) AS salesTotal, COALESCE(sa.paid, 0) AS received,
  COALESCE(pu.cnt, 0) AS purchasesCount, COALESCE(pu.total, 0) AS purchasesTotal, COALESCE(pu.paid, 0) AS paid,
  COALESCE(ot.other_in, 0) AS otherIn, COALESCE(ot.other_out, 0) AS otherOut,
  NULLIF(MAX(COALESCE(sa.last_date, ''), COALESCE(pu.last_date, ''), COALESCE(ot.last_date, '')), '') AS lastActivity
FROM contacts c
LEFT JOIN (
  SELECT buyer_id AS cid, COUNT(*) AS cnt, SUM(total) AS total, SUM(paid) AS paid, MAX(sale_date) AS last_date
  FROM sales_v WHERE buyer_id IS NOT NULL GROUP BY buyer_id
) sa ON sa.cid = c.id
LEFT JOIN (
  SELECT supplier_id AS cid, COUNT(*) AS cnt, SUM(total) AS total, SUM(paid) AS paid, MAX(order_date) AS last_date
  FROM purchases_v WHERE supplier_id IS NOT NULL GROUP BY supplier_id
) pu ON pu.cid = c.id
LEFT JOIN (
  SELECT contact_id AS cid,
    SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END) AS other_in,
    SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END) AS other_out,
    MAX(payment_date) AS last_date
  FROM payments WHERE sale_id IS NULL AND purchase_id IS NULL AND contact_id IS NOT NULL GROUP BY contact_id
) ot ON ot.cid = c.id`;

type ContactRow = Omit<ContactListItem, 'receivable' | 'payable'>;

function mapContact(row: ContactRow): ContactListItem {
  return {
    ...row,
    receivable: Math.max(0, row.salesTotal - row.received),
    payable: Math.max(0, row.purchasesTotal - row.paid),
  };
}

export function listContacts(db: AppDatabase, q: ContactQuery = {}): ContactListItem[] {
  const where = new Where();
  if (q.role === 'buyer') where.add("c.role IN ('buyer','both')");
  if (q.role === 'seller') where.add("c.role IN ('seller','both')");
  where.search(['c.name', 'c.company', 'c.job', 'c.phone', 'c.address', 'c.notes'], q.search);
  return db.all<ContactRow>(`${CONTACT_SQL} ${where} ORDER BY c.name COLLATE NOCASE`, where.params).map(mapContact);
}

export function contactOptions(db: AppDatabase): ContactOption[] {
  return db.all<ContactOption>('SELECT id, name, role, company, phone, job FROM contacts ORDER BY name COLLATE NOCASE');
}

export function getContact(db: AppDatabase, id: number): ContactDetail {
  const row = requireRow(db.get<ContactRow>(`${CONTACT_SQL} WHERE c.id = ?`, [id]), msg('This contact'));
  const base = mapContact(row);
  return {
    ...base,
    sales: listSales(db, { contactId: id, pageSize: 1000 }).rows,
    purchases: listPurchases(db, { supplierId: id, pageSize: 1000 }).rows,
    payments: listLedger(db, { contactId: id, pageSize: 1000 }).rows,
  };
}

function validateContact(input: ContactInput) {
  const v = new Validator();
  const name = v.text('name', input.name, { label: 'Name', required: true, max: 120 });
  const role = v.oneOf<ContactRole>('role', input.role ?? 'buyer', ROLE_VALUES, msg('Type'));
  const company = v.text('company', input.company, { label: 'Company', max: 120 });
  const job = v.text('job', input.job, { label: 'Job', max: 120 });
  const phone = v.text('phone', input.phone, { label: 'Phone', max: 60 });
  const address = v.text('address', input.address, { label: 'Address', max: 300 });
  const notes = v.text('notes', input.notes, { label: 'Notes', max: 2000 });
  v.check();
  return { name: name as string, role, company, job, phone, address, notes };
}

function checkDuplicate(db: AppDatabase, name: string, phone: string | null, excludeId: number, force?: boolean): void {
  const same = db.all<{ id: number; name: string; company: string | null; phone: string | null }>(
    'SELECT id, name, company, phone FROM contacts WHERE name_key = ? AND id != ?',
    [normalizeKey(name), excludeId],
  );
  if (!same.length) return;
  const phoneDigits = digitsOnly(phone);
  const exact = phoneDigits ? same.find((c) => digitsOnly(c.phone) === phoneDigits) : undefined;
  if (exact) {
    throw new AppError(
      'DUPLICATE',
      tr('"{name}" with this phone number is already registered.', { name: exact.name }),
      { name: tr('This contact already exists.') },
      [{ id: exact.id, label: exact.name }],
    );
  }
  if (!force) {
    throw new AppError(
      'POSSIBLE_DUPLICATE',
      tr('A contact named "{name}" already exists. Is this a different person?', { name: same[0].name }),
      undefined,
      same.map((c) => {
        const extra = [c.company, c.phone].filter(Boolean).join(', ');
        return { id: c.id, label: extra ? `${c.name} (${extra})` : c.name };
      }),
    );
  }
}

function readContact(db: AppDatabase, id: number): Contact {
  return requireRow(
    db.get<Contact>(
      `SELECT id, name, role, company, job, phone, address, notes, created_at AS createdAt, updated_at AS updatedAt
       FROM contacts WHERE id = ?`,
      [id],
    ),
    msg('This contact'),
  );
}

export function createContact(db: AppDatabase, input: ContactInput): Contact {
  const c = validateContact(input);
  checkDuplicate(db, c.name, c.phone, -1, input.force);
  const now = nowIso();
  const id = db.transaction(
    () =>
      db.run(
        `INSERT INTO contacts (name, name_key, role, company, job, phone, address, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.name, normalizeKey(c.name), c.role, c.company, c.job, c.phone, c.address, c.notes, now, now],
      ).lastInsertId,
  );
  return readContact(db, id);
}

export function updateContact(db: AppDatabase, id: number, input: ContactInput): Contact {
  readContact(db, id);
  const c = validateContact(input);
  checkDuplicate(db, c.name, c.phone, id, input.force);
  db.transaction(() => {
    db.run(
      `UPDATE contacts SET name = ?, name_key = ?, role = ?, company = ?, job = ?, phone = ?, address = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [c.name, normalizeKey(c.name), c.role, c.company, c.job, c.phone, c.address, c.notes, nowIso(), id],
    );
  });
  return readContact(db, id);
}

export function deleteContact(db: AppDatabase, id: number): void {
  const contact = readContact(db, id);
  const sales = Number(db.value('SELECT COUNT(*) FROM sales WHERE buyer_id = ? OR seller_id = ?', [id, id]));
  const purchases = Number(db.value('SELECT COUNT(*) FROM purchases WHERE supplier_id = ?', [id]));
  const payments = Number(db.value('SELECT COUNT(*) FROM payments WHERE contact_id = ?', [id]));
  if (sales || purchases || payments) {
    const parts = [
      sales ? tr('Sales: {count}', { count: sales }) : '',
      purchases ? tr('Material orders: {count}', { count: purchases }) : '',
      payments ? tr('Payments: {count}', { count: payments }) : '',
    ].filter(Boolean);
    throw new AppError(
      'CONFLICT',
      tr('"{name}" cannot be deleted because their history would be lost ({records}). You can edit their details instead.', {
        name: contact.name,
        records: parts.join(', '),
      }),
    );
  }
  db.transaction(() => {
    db.run('DELETE FROM contacts WHERE id = ?', [id]);
  });
}
