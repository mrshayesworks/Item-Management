// Money is always stored as an integer number of cents (1/100 of the currency unit)
// to avoid floating point rounding errors. Quantities are plain decimal numbers.

export interface MoneyFormat {
  currencySymbol: string;
  currencyPosition: 'before' | 'after';
  currencyDecimals: number; // 0 or 2
}

export const DEFAULT_MONEY_FORMAT: MoneyFormat = {
  currencySymbol: '$',
  currencyPosition: 'before',
  currencyDecimals: 2,
};

/** The display settings of a currency (see the currencies table). */
export interface CurrencyLike {
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
}

export function currencyFormat(c: CurrencyLike): MoneyFormat {
  return { currencySymbol: c.symbol, currencyPosition: c.position, currencyDecimals: c.decimals === 0 ? 0 : 2 };
}

// ---------------------------------------------------------------- exchange rates
// A rate is the value of 1 unit of a currency in the main (default) currency: 1 for the main currency itself,
// e.g. 0.0108 for rubles when the main currency is the dollar. Every order, sale and payment keeps its rate.

/** An amount in the main currency (`cents` × `rate`), or null when the rate is not known yet. */
export function toMain(cents: number, rate: number | null | undefined): number | null {
  return rate ? Math.round(cents * rate) : null;
}

/** An amount converted from one currency to another, with the rates of both. */
export function convertAmount(cents: number, fromRate: number, toRate: number): number {
  return fromRate === toRate ? cents : Math.round((cents * fromRate) / toRate);
}

/** A rate for reading, e.g. "0.0108108" or "1,380" (6 significant digits). */
export function formatRate(rate: number | null | undefined, locale = 'en-US'): string {
  if (!rate || !Number.isFinite(rate)) return '—';
  return numberFormat(locale, { maximumSignificantDigits: 6 }).format(rate);
}

/** A rate for an editable text box (no thousands separators), e.g. "0.0108108". */
export function rateToInput(rate: number | null | undefined): string {
  if (!rate || !Number.isFinite(rate)) return '';
  const text = String(Number(rate.toPrecision(6)));
  return text.includes('e') ? rate.toFixed(10).replace(/0+$/, '').replace(/\.$/, '') : text;
}

/**
 * Parses a typed rate: "92.5", "92,5" (a comma is the decimal point, as for quantities), "1,380.5".
 * Returns null when it is not a number above 0.
 */
export function parseRate(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return Number.isFinite(text) && text > 0 && text < 1e9 ? text : null;
  let s = text.trim().replace(/\s/g, '');
  s = s.includes('.') ? s.replace(/,/g, '') : s.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const value = Number(s);
  return Number.isFinite(value) && value > 0 && value < 1e9 ? value : null;
}

/** quantity × unit price (in cents) rounded to whole cents. */
export function lineTotal(quantity: number, unitCents: number): number {
  return Math.round(roundQty(quantity) * unitCents);
}

/** Keeps quantities to at most 3 decimals (e.g. 2.125 kg). */
export function roundQty(q: number): number {
  return Math.round(q * 1000) / 1000;
}

/**
 * How much of a material a restaurant used between two stock counts: last count + ordered since − counted now
 * (e.g. 3.8 kg + 3 kg − 5 kg = 1.8 kg). Below zero when the count holds more than that: an order may be missing.
 * Null when it cannot be told: nothing counted now, or a first count holding more than was ordered before it (food
 * the restaurant already had).
 */
export function quantityUsed(lastCount: number | null, orderedSince: number, countedNow: number | null): number | null {
  if (countedNow === null) return null;
  const used = roundQty((lastCount ?? 0) + orderedSince - countedNow);
  return lastCount === null && used < 0 ? null : used;
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Plain number text for a cents value, e.g. 123456 -> "1,234.56" (no symbol). */
export function formatAmount(cents: number, decimals = 2): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  let text: string;
  if (decimals === 0) {
    text = groupThousands(String(Math.round(abs / 100)));
  } else {
    const whole = Math.floor(abs / 100);
    const frac = abs % 100;
    text = `${groupThousands(String(whole))}.${frac < 10 ? '0' : ''}${frac}`;
  }
  return negative ? `-${text}` : text;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/** Cached number formatter for a language (falls back to English if the language is unknown). */
export function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = numberFormats.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, options);
    } catch {
      f = new Intl.NumberFormat('en-US', options);
    }
    numberFormats.set(key, f);
  }
  return f;
}

export function formatMoney(cents: number | null | undefined, fmt: MoneyFormat = DEFAULT_MONEY_FORMAT, locale = 'en-US'): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '—';
  const negative = cents < 0;
  const d = fmt.currencyDecimals === 0 ? 0 : 2;
  const amount = numberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(Math.round(cents)) / 100);
  const symbol = fmt.currencySymbol || '';
  const body = fmt.currencyPosition === 'after' ? `${amount} ${symbol}`.trim() : `${symbol}${amount}`;
  return negative ? `-${body}` : body;
}

/** Value for an editable text box, e.g. 123450 -> "1234.50" (no thousands separators). */
export function centsToInput(cents: number | null | undefined, decimals = 2): string {
  if (cents === null || cents === undefined) return '';
  if (decimals === 0) return String(Math.round(cents / 100));
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const text = frac === 0 ? String(whole) : `${whole}.${frac < 10 ? '0' : ''}${frac}`.replace(/0$/, '');
  return negative ? `-${text}` : text;
}

/**
 * Parses what a user typed into a money box. Accepts "1,234.50", "1234,5", "  12 ".
 * Returns cents, or null when the text is not a valid non-negative amount.
 */
export function parseMoney(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? Math.round(text * 100) : null;
  let s = text.trim().replace(/\s/g, '');
  if (s === '') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Both used: whichever comes last is the decimal separator.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    // Only commas: "1,234" (thousands) vs "12,5" (decimal).
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length !== 3) s = `${parts[0]}.${parts[1]}`;
    else s = s.replace(/,/g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const value = Number(s);
  if (!Number.isFinite(value) || value < 0 || value > 1e12) return null;
  return Math.round(value * 100);
}

/** Parses a quantity typed by a user ("2.5", "2,5"). Returns null when invalid. */
export function parseQty(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return Number.isFinite(text) ? roundQty(text) : null;
  const s = text.trim().replace(/\s/g, '').replace(',', '.');
  if (s === '' || !/^\d+(\.\d+)?$/.test(s)) return null;
  const value = Number(s);
  if (!Number.isFinite(value) || value > 1e9) return null;
  return roundQty(value);
}

export function formatQty(q: number | null | undefined, locale = 'en-US'): string {
  if (q === null || q === undefined || Number.isNaN(q)) return '—';
  return numberFormat(locale, { maximumFractionDigits: 3 }).format(roundQty(q));
}

export function formatPercent(ratio: number | null | undefined, digits = 1, locale = 'en-US'): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  return numberFormat(locale, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(ratio);
}
