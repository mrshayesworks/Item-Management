import { msg } from './i18n';

// Values shared by the main process (database / business rules) and the UI.

// The four ways to pay. Older data is upgraded: card and cheque become bank transfer, mobile payment becomes
// phone payment, and "other" becomes cash (database version 5).
export const PAYMENT_METHODS = [
  { value: 'cash', label: msg('Cash') },
  { value: 'bank', label: msg('Bank transfer') },
  { value: 'phone', label: msg('Phone payment') },
  { value: 'bill', label: msg('Bill / Invoice') },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['value'];
export const PAYMENT_METHOD_VALUES: readonly string[] = PAYMENT_METHODS.map((m) => m.value);

export function paymentMethodLabel(value: string | null | undefined): string {
  return PAYMENT_METHODS.find((m) => m.value === value)?.label ?? (value || '—');
}

export const SERVICE_TYPES = [
  {
    value: 'normal',
    label: msg('Normal service'),
    short: msg('Normal'),
    description: msg('Every sale is tracked in detail: the buyer, the materials used and their cost.'),
  },
  {
    value: 'restaurant',
    label: msg('Restaurant / food service'),
    short: msg('Restaurant'),
    description: msg(
      'Sales are recorded without buyer or per-dish materials. Food cost is analysed by day, week and month from material purchases and stock counts.',
    ),
  },
] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number]['value'];

export function serviceTypeLabel(value: string | null | undefined): string {
  return SERVICE_TYPES.find((t) => t.value === value)?.short ?? '—';
}

export const CONTACT_ROLES = [
  { value: 'buyer', label: msg('Buyer (customer)'), short: msg('Buyer') },
  { value: 'seller', label: msg('Seller (supplier)'), short: msg('Seller') },
  { value: 'both', label: msg('Buyer and seller'), short: msg('Buyer & seller') },
] as const;

export type ContactRole = (typeof CONTACT_ROLES)[number]['value'];

export function contactRoleLabel(value: string | null | undefined): string {
  return CONTACT_ROLES.find((r) => r.value === value)?.short ?? '—';
}

export const DEFAULT_UNITS = [
  'pcs',
  'kg',
  'g',
  'L',
  'ml',
  'box',
  'pack',
  'bag',
  'bottle',
  'can',
  'dozen',
  'tray',
  'm',
  'hour',
];

// Restaurant groups follow the usual food-cost categories used in restaurant accounting.
export const DEFAULT_MATERIAL_CATEGORIES = [
  msg('Meat & poultry'),
  msg('Fish & seafood'),
  msg('Vegetables & fruit'),
  msg('Dairy & eggs'),
  msg('Bakery & flour'),
  msg('Dry goods & grocery'),
  msg('Spices & sauces'),
  msg('Beverages'),
  msg('Packaging'),
  msg('Cleaning supplies'),
  msg('Parts & components'),
  msg('Tools & equipment'),
  msg('Office supplies'),
  msg('Other'),
];

export const EXPENSE_CATEGORIES = [
  msg('Rent'),
  msg('Salaries & wages'),
  msg('Electricity, water & gas'),
  msg('Transport & fuel'),
  msg('Repairs & maintenance'),
  msg('Equipment'),
  msg('Taxes & fees'),
  msg('Marketing'),
  msg('Bank charges'),
  msg('Other expense'),
];

export const INCOME_CATEGORIES = [msg('Other income'), msg('Refund received'), msg('Owner investment'), msg('Loan received'), msg('Grant')];

/** Currencies to choose from quickly (the user can also write any other one). */
export const COMMON_CURRENCIES: { code: string; symbol: string; position: 'before' | 'after'; decimals: number; name: string }[] = [
  { code: 'USD', symbol: '$', position: 'before', decimals: 2, name: msg('US dollar') },
  { code: 'EUR', symbol: '€', position: 'before', decimals: 2, name: msg('Euro') },
  { code: 'RUB', symbol: '₽', position: 'after', decimals: 2, name: msg('Russian ruble') },
  { code: 'CNY', symbol: '¥', position: 'before', decimals: 2, name: msg('Chinese yuan') },
  { code: 'JPY', symbol: '¥', position: 'before', decimals: 0, name: msg('Japanese yen') },
  { code: 'KRW', symbol: '₩', position: 'before', decimals: 0, name: msg('South Korean won') },
  { code: 'GBP', symbol: '£', position: 'before', decimals: 2, name: msg('British pound') },
  { code: 'INR', symbol: '₹', position: 'before', decimals: 2, name: msg('Indian rupee') },
  { code: 'UAH', symbol: '₴', position: 'after', decimals: 2, name: msg('Ukrainian hryvnia') },
  { code: 'KZT', symbol: '₸', position: 'after', decimals: 2, name: msg('Kazakh tenge') },
  { code: 'UZS', symbol: 'so‘m', position: 'after', decimals: 0, name: msg('Uzbek som') },
  { code: 'BYN', symbol: 'Br', position: 'after', decimals: 2, name: msg('Belarusian ruble') },
  { code: 'TRY', symbol: '₺', position: 'before', decimals: 2, name: msg('Turkish lira') },
  { code: 'AED', symbol: 'AED', position: 'before', decimals: 2, name: msg('UAE dirham') },
  { code: 'CHF', symbol: 'CHF', position: 'before', decimals: 2, name: msg('Swiss franc') },
  { code: 'MXN', symbol: '$', position: 'before', decimals: 2, name: msg('Mexican peso') },
  { code: 'BRL', symbol: 'R$', position: 'before', decimals: 2, name: msg('Brazilian real') },
  { code: 'VND', symbol: '₫', position: 'after', decimals: 0, name: msg('Vietnamese dong') },
  { code: 'THB', symbol: '฿', position: 'before', decimals: 2, name: msg('Thai baht') },
];

/** A currency code for a symbol (the first common currency that uses it). */
export function currencyCodeFor(symbol: string): string | null {
  const s = symbol.trim();
  return COMMON_CURRENCIES.find((c) => c.symbol === s || c.code === s.toUpperCase())?.code ?? null;
}

/** Rule-of-thumb food cost range used in the restaurant industry (cost of food sold ÷ food sales). */
export const FOOD_COST_BENCHMARK = { low: 0.28, high: 0.35 };

export const DEFAULT_PAGE_SIZE = 50;
