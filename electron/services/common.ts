import type { ErrorCode } from '../../shared/api';
import { isValidDate, todayLocal } from '../../shared/dates';
import { msg } from '../../shared/i18n';
import { DEFAULT_MONEY_FORMAT, formatMoney, roundQty, type MoneyFormat } from '../../shared/money';
import type { PageQuery, PaymentStatus, StatusFilter } from '../../shared/types';
import type { AppDatabase, SqlParam } from '../db/database';
import { currentLocale, tr } from '../translate';

export { msg, tr };

/** An error with a message that is safe and friendly to show to the user. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
    readonly duplicates?: { id: number; label: string }[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** `what` is an English text marked with msg(), e.g. msg('This sale'). */
export function notFound(what: string): AppError {
  return new AppError('NOT_FOUND', tr('{what} was not found. It may have been deleted.', { what: tr(what) }));
}

export function requireRow<T>(row: T | undefined, what: string): T {
  if (!row) throw notFound(what);
  return row;
}

/** Key used for duplicate checks: same text ignoring case, accents forms and extra spaces. */
export function normalizeKey(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function digitsOnly(text: string | null | undefined): string {
  return (text ?? '').replace(/\D/g, '');
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function today(): string {
  return todayLocal();
}


export function moneyFormat(db: AppDatabase): MoneyFormat {
  const rows = db.all<{ key: string; value: string }>(
    "SELECT key, value FROM settings WHERE key IN ('currencySymbol','currencyPosition','currencyDecimals')",
  );
  const fmt: MoneyFormat = { ...DEFAULT_MONEY_FORMAT };
  for (const r of rows) {
    try {
      const v = JSON.parse(r.value);
      if (r.key === 'currencySymbol' && typeof v === 'string') fmt.currencySymbol = v;
      if (r.key === 'currencyPosition' && (v === 'before' || v === 'after')) fmt.currencyPosition = v;
      if (r.key === 'currencyDecimals' && (v === 0 || v === 2)) fmt.currencyDecimals = v;
    } catch {
      /* ignore bad values */
    }
  }
  return fmt;
}

export function money(db: AppDatabase, cents: number): string {
  return formatMoney(cents, moneyFormat(db), currentLocale());
}

// ---------------------------------------------------------------- searching

/**
 * WHERE fragment for a free-text search: every word typed must appear in at least one of the columns.
 * Case-insensitive for every alphabet.
 */
export function searchClause(columns: string[], search: string | undefined | null): { sql: string; params: string[] } {
  const words = (search ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return { sql: '', params: [] };
  const params: string[] = [];
  const parts = words.map((word) => {
    const pattern = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return `(${columns
      .map((col) => {
        params.push(pattern);
        return `ulower(${col}) LIKE ? ESCAPE '\\'`;
      })
      .join(' OR ')})`;
  });
  return { sql: parts.join(' AND '), params };
}

/** Collects WHERE conditions and their parameters. */
export class Where {
  private parts: string[] = [];
  readonly params: SqlParam[] = [];

  add(sql: string, ...params: SqlParam[]): this {
    if (sql) {
      this.parts.push(sql);
      this.params.push(...params);
    }
    return this;
  }

  search(columns: string[], search: string | undefined | null): this {
    const s = searchClause(columns, search);
    return this.add(s.sql, ...s.params);
  }

  toString(): string {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}

export function paging(q: PageQuery | undefined): { limit: number; offset: number; page: number; pageSize: number } {
  const pageSize = Math.min(Math.max(Math.floor(q?.pageSize ?? 50), 1), 100000);
  const page = Math.max(1, Math.floor(q?.page ?? 1));
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
}

// ---------------------------------------------------------------- payment status

export function paymentStatus(total: number, paid: number): PaymentStatus {
  if (paid >= total) return 'paid';
  if (paid <= 0) return 'unpaid';
  return 'partial';
}

export function isOverdue(balance: number, dueDate: string | null, todayDate: string): boolean {
  return balance > 0 && !!dueDate && dueDate < todayDate;
}

/** SQL condition for a payment-status filter on a row alias that has `total` and `paid`. */
export function statusCondition(alias: string, status: StatusFilter | undefined): string {
  switch (status) {
    case 'paid':
      return `(${alias}.total - ${alias}.paid) <= 0`;
    case 'unpaid':
      return `(${alias}.paid <= 0 AND ${alias}.total > 0)`;
    case 'partial':
      return `(${alias}.paid > 0 AND ${alias}.total - ${alias}.paid > 0)`;
    case 'open':
      return `(${alias}.total - ${alias}.paid) > 0`;
    default:
      return '';
  }
}

// ---------------------------------------------------------------- validation

const MAX_MONEY = 100_000_000_000_00; // one hundred billion

/**
 * Collects field errors with plain-language messages, then throws one VALIDATION error.
 * Labels are English texts; they are translated into the active language.
 */
export class Validator {
  readonly errors: Record<string, string> = {};

  fail(field: string, message: string): void {
    if (!this.errors[field]) this.errors[field] = message;
  }

  get ok(): boolean {
    return Object.keys(this.errors).length === 0;
  }

  private required(field: string, label: string): void {
    this.fail(field, tr('Please fill in "{label}".', { label: tr(label) }));
  }

  private choose(field: string, label: string): void {
    this.fail(field, tr('Please choose "{label}".', { label: tr(label) }));
  }

  text(field: string, value: unknown, opts: { label: string; required?: boolean; max?: number }): string | null {
    const max = opts.max ?? 200;
    if (value === undefined || value === null) value = '';
    if (typeof value !== 'string') {
      this.fail(field, tr('"{label}" is not valid.', { label: tr(opts.label) }));
      return null;
    }
    const v = value.trim();
    if (!v) {
      if (opts.required) this.required(field, opts.label);
      return null;
    }
    if (v.length > max) this.fail(field, tr('"{label}" is too long (maximum {max} characters).', { label: tr(opts.label), max }));
    return v;
  }

  /** Money in cents. */
  money(field: string, value: unknown, opts: { label: string; required?: boolean; positive?: boolean }): number {
    const label = tr(opts.label);
    if (value === undefined || value === null || value === '') {
      if (opts.required) this.required(field, opts.label);
      return 0;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      this.fail(field, tr('"{label}" must be a valid amount.', { label }));
      return 0;
    }
    if (value < 0) {
      this.fail(field, tr('"{label}" cannot be negative.', { label }));
      return 0;
    }
    if (opts.positive && value === 0) {
      this.fail(field, tr('"{label}" must be more than 0.', { label }));
      return 0;
    }
    if (value > MAX_MONEY) {
      this.fail(field, tr('"{label}" is too large.', { label }));
      return 0;
    }
    return value;
  }

  quantity(field: string, value: unknown, opts: { label: string; allowZero?: boolean }): number {
    const label = tr(opts.label);
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.required(field, opts.label);
      return 0;
    }
    const q = roundQty(value);
    if (opts.allowZero ? q < 0 : q <= 0) {
      this.fail(field, opts.allowZero ? tr('"{label}" cannot be negative.', { label }) : tr('"{label}" must be more than 0.', { label }));
      return 0;
    }
    if (q > 1e9) {
      this.fail(field, tr('"{label}" is too large.', { label }));
      return 0;
    }
    return q;
  }

  date(field: string, value: unknown, opts: { label: string; required?: boolean }): string | null {
    if (value === undefined || value === null || value === '') {
      if (opts.required) this.choose(field, opts.label);
      return null;
    }
    if (!isValidDate(value)) {
      this.fail(field, tr('"{label}" is not a valid date.', { label: tr(opts.label) }));
      return null;
    }
    return value;
  }

  oneOf<T extends string>(field: string, value: unknown, allowed: readonly T[], label: string): T {
    if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
      this.choose(field, label);
      return allowed[0];
    }
    return value as T;
  }

  /** Optional reference to another row; checks that it exists. */
  ref(
    db: AppDatabase,
    field: string,
    value: unknown,
    table: 'contacts' | 'materials' | 'services' | 'sales' | 'purchases',
    opts: { label: string; required?: boolean },
  ): number | null {
    if (value === undefined || value === null || value === '' || value === 0) {
      if (opts.required) this.choose(field, opts.label);
      return null;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      this.fail(field, tr('"{label}" is not valid.', { label: tr(opts.label) }));
      return null;
    }
    const exists = db.value(`SELECT 1 FROM ${table} WHERE id = ?`, [value]);
    if (!exists) {
      this.fail(field, tr('The selected "{label}" no longer exists.', { label: tr(opts.label) }));
      return null;
    }
    return value;
  }

  check(): void {
    const messages = Object.values(this.errors);
    if (messages.length === 0) return;
    throw new AppError('VALIDATION', messages.length === 1 ? messages[0] : tr('Please check the highlighted fields.'), { ...this.errors });
  }
}

export function toBool(v: unknown): boolean {
  return v === 1 || v === true || v === '1';
}
