// Calendar helpers working on plain 'YYYY-MM-DD' strings (local calendar dates).
// All arithmetic is done in UTC so daylight-saving changes can never shift a day.

import { msg } from './i18n';

export type GroupBy = 'day' | 'week' | 'month' | 'year';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toUtc(date: string): Date {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function fromUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Today's date on this computer's local calendar. */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

/** Adds calendar months, clamping the day (e.g. 31 Mar - 1 month = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const d = toUtc(date);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const targetY = y + Math.floor(m / 12);
  const targetM = ((m % 12) + 12) % 12;
  const day = Math.min(d.getUTCDate(), daysInMonth(targetY, targetM + 1));
  return fromUtc(new Date(Date.UTC(targetY, targetM, day)));
}

/** 0 = Monday ... 6 = Sunday (ISO 8601). */
export function weekdayIndex(date: string): number {
  return (toUtc(date).getUTCDay() + 6) % 7;
}

export function startOfWeek(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

export function endOfWeek(date: string): string {
  return addDays(startOfWeek(date), 6);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return `${date.slice(0, 7)}-${pad(daysInMonth(y, m))}`;
}

export function startOfYear(date: string): string {
  return `${date.slice(0, 4)}-01-01`;
}

export function endOfYear(date: string): string {
  return `${date.slice(0, 4)}-12-31`;
}

/** Whole days from a to b (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86400000);
}

export function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

/** ISO 8601 week number and week-year. */
export function isoWeek(date: string): { year: number; week: number } {
  const d = toUtc(date);
  const thursday = new Date(d.getTime());
  thursday.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((thursday.getTime() - jan4.getTime()) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return { year, week };
}

/** The key of the period (bucket) a date belongs to. */
export function bucketKey(date: string, groupBy: GroupBy): string {
  switch (groupBy) {
    case 'day':
      return date;
    case 'week':
      return startOfWeek(date);
    case 'month':
      return date.slice(0, 7);
    case 'year':
      return date.slice(0, 4);
  }
}

/** All bucket keys covering [from, to], in order (including empty periods). */
export function bucketKeys(from: string, to: string, groupBy: GroupBy): string[] {
  const keys: string[] = [];
  if (from > to) return keys;
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 20000) {
    const key = bucketKey(cursor, groupBy);
    if (keys[keys.length - 1] !== key) keys.push(key);
    switch (groupBy) {
      case 'day':
        cursor = addDays(cursor, 1);
        break;
      case 'week':
        cursor = addDays(startOfWeek(cursor), 7);
        break;
      case 'month':
        cursor = addMonths(startOfMonth(cursor), 1);
        break;
      case 'year':
        cursor = `${Number(cursor.slice(0, 4)) + 1}-01-01`;
        break;
    }
    guard++;
  }
  return keys;
}

export function bucketLabel(key: string, groupBy: GroupBy): string {
  switch (groupBy) {
    case 'day': {
      const d = toUtc(key);
      return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
    }
    case 'week': {
      const d = toUtc(key);
      return `Week ${isoWeek(key).week} · ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
    }
    case 'month':
      return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
    case 'year':
      return key;
  }
}

/** Picks a sensible grouping for a date range. */
export function autoGroupBy(from: string, to: string): GroupBy {
  const days = diffDays(from, to) + 1;
  if (days <= 45) return 'day';
  if (days <= 200) return 'week';
  if (days <= 1100) return 'month';
  return 'year';
}

/** Human date, e.g. "30 Nov 2026". */
export function formatDate(date: string | null | undefined): string {
  if (!date || !isValidDate(date)) return '—';
  const d = toUtc(date);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatShortDate(date: string | null | undefined): string {
  if (!date || !isValidDate(date)) return '—';
  const d = toUtc(date);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function weekdayName(date: string): string {
  return WEEKDAYS[weekdayIndex(date)];
}

export type RangePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7'
  | 'this_month'
  | 'last_month'
  | 'last_1_month'
  | 'last_30'
  | 'last_3_months'
  | 'this_year'
  | 'last_year'
  | 'all'
  | 'custom';

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'today', label: msg('Today') },
  { value: 'yesterday', label: msg('Yesterday') },
  { value: 'this_week', label: msg('This week') },
  { value: 'last_7', label: msg('Last 7 days') },
  { value: 'last_1_month', label: msg('Last 1 month') },
  { value: 'this_month', label: msg('This month') },
  { value: 'last_month', label: msg('Last month') },
  { value: 'last_3_months', label: msg('Last 3 months') },
  { value: 'this_year', label: msg('This year') },
  { value: 'last_year', label: msg('Last year') },
  { value: 'all', label: msg('All time') },
  { value: 'custom', label: msg('Custom dates') },
];

export const ALL_TIME_FROM = '2000-01-01';

export function presetRange(preset: RangePreset, today: string = todayLocal()): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'this_week':
      return { from: startOfWeek(today), to: today };
    case 'last_7':
      return { from: addDays(today, -6), to: today };
    case 'last_1_month':
      return { from: addMonths(today, -1), to: today };
    case 'last_30':
      return { from: addDays(today, -29), to: today };
    case 'this_month':
      return { from: startOfMonth(today), to: today };
    case 'last_month': {
      const prev = addMonths(startOfMonth(today), -1);
      return { from: prev, to: endOfMonth(prev) };
    }
    case 'last_3_months':
      return { from: addMonths(today, -3), to: today };
    case 'this_year':
      return { from: startOfYear(today), to: today };
    case 'last_year': {
      const y = `${Number(today.slice(0, 4)) - 1}-06-01`;
      return { from: startOfYear(y), to: endOfYear(y) };
    }
    case 'all':
      return { from: ALL_TIME_FROM, to: today };
    case 'custom':
      return { from: startOfMonth(today), to: today };
  }
}

// ---------------------------------------------------------------- dates in the user's language

export type DateStyle = 'medium' | 'full' | 'dayMonth' | 'monthYear' | 'weekday' | 'weekdayShort';

const DATE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  /** Weekday and date in the order of the language: "Monday 30 Nov 2026", "2026년 11월 30일 월요일". */
  full: { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' },
  dayMonth: { day: 'numeric', month: 'short' },
  monthYear: { month: 'short', year: 'numeric' },
  weekday: { weekday: 'long' },
  weekdayShort: { weekday: 'short' },
};

const dateFormats = new Map<string, Intl.DateTimeFormat>();

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = dateFormats.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(locale, options);
    } catch {
      f = new Intl.DateTimeFormat('en-GB', options);
    }
    dateFormats.set(key, f);
  }
  return f;
}

/** A 'YYYY-MM-DD' date written the way the user's language writes it (e.g. "30 Nov 2026"). */
export function formatDateLocale(date: string | null | undefined, locale: string, style: DateStyle = 'medium'): string {
  if (!date || !isValidDate(date)) return '—';
  return dateFormat(locale, { ...DATE_OPTIONS[style], timeZone: 'UTC' }).format(toUtc(date));
}

export function formatDateTimeLocale(iso: string | null | undefined, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return dateFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

/** Short weekday name: index 0 = Monday ... 6 = Sunday. */
export function weekdayShortLocale(index: number, locale: string): string {
  return formatDateLocale(addDays('2024-01-01', index), locale, 'weekdayShort');
}
