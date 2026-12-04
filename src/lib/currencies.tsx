import { currencyFormat, formatMoney, numberFormat, type MoneyFormat } from '@shared/money';
import type { Currency } from '@shared/types';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { LoadingBlock } from '@/components/ui/Feedback';
import { api } from './api';
import { useQuery } from './hooks';
import { useI18n } from './i18n';

// Every amount is kept in its own currency (the one of its order, service, sale or payment). There are no
// exchange rates: amounts in different currencies are never added together, so totals are lists by currency.

interface CurrenciesValue {
  /** All currencies: the default one first. */
  list: Currency[];
  /** The currencies offered in new records. */
  active: Currency[];
  /** Chosen first in new records. */
  defaultId: number;
  get(id: number | null | undefined): Currency | undefined;
  /** How amounts of a currency are written (the default currency when the id is unknown). */
  format(id: number | null | undefined): MoneyFormat;
}

const CurrenciesContext = createContext<CurrenciesValue | null>(null);

const EMPTY: MoneyFormat = { currencySymbol: '', currencyPosition: 'before', currencyDecimals: 2 };

/** Loads the currencies (again after every change) for the screens of a logged-in user. */
export function CurrenciesProvider({ children }: { children: ReactNode }) {
  const { data } = useQuery(() => api('currencies.list'), []);
  const value = useMemo<CurrenciesValue | null>(() => {
    if (!data) return null;
    const byId = new Map(data.map((c) => [c.id, c]));
    const defaultId = data.find((c) => c.isDefault)?.id ?? data[0]?.id ?? 0;
    const formats = new Map(data.map((c) => [c.id, currencyFormat(c)]));
    return {
      list: data,
      active: data.filter((c) => c.isActive),
      defaultId,
      get: (id) => (id ? byId.get(id) : undefined),
      format: (id) => (id && formats.get(id)) || formats.get(defaultId) || EMPTY,
    };
  }, [data]);
  if (!value) return <LoadingBlock className="h-screen" />;
  return <CurrenciesContext.Provider value={value}>{children}</CurrenciesContext.Provider>;
}

export function useCurrencies(): CurrenciesValue {
  const ctx = useContext(CurrenciesContext);
  if (!ctx) throw new Error('useCurrencies must be used inside CurrenciesProvider');
  return ctx;
}

/** "₽ RUB", or just "AED" when the symbol is the code. */
export function currencyLabel(c: Pick<Currency, 'code' | 'symbol'> | undefined): string {
  if (!c) return '';
  return c.symbol && c.symbol.toUpperCase() !== c.code.toUpperCase() ? `${c.symbol} ${c.code}` : c.code;
}

/**
 * Returns a function that writes an amount in its currency, e.g. (123450, rubles) → "1 234,50 ₽".
 * The currency is required: pass the currency of the record the amount belongs to.
 */
export function useMoney(): (cents: number | null | undefined, currencyId: number | null | undefined) => string {
  const { format } = useCurrencies();
  const { locale } = useI18n();
  return useCallback((cents, currencyId) => formatMoney(cents, format(currencyId), locale), [format, locale]);
}

/** Short money for chart axes, in a currency: $950, $12K, 1.2M ₽. */
export function useCompactMoney(): (cents: number, currencyId: number | null | undefined) => string {
  const { format } = useCurrencies();
  const { locale } = useI18n();
  return useCallback(
    (cents: number, currencyId: number | null | undefined) => {
      const fmt = format(currencyId);
      const units = cents / 100;
      if (Math.abs(units) < 10_000) return formatMoney(Math.round(units) * 100, { ...fmt, currencyDecimals: 0 }, locale);
      const text = numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(units);
      return fmt.currencyPosition === 'after' ? `${text} ${fmt.currencySymbol}` : `${fmt.currencySymbol}${text}`;
    },
    [format, locale],
  );
}
