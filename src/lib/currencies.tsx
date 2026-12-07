import { currencyFormat, formatMoney, numberFormat, type MoneyFormat } from '@shared/money';
import type { Currency } from '@shared/types';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { LoadingBlock } from '@/components/ui/Feedback';
import { api } from './api';
import { useQuery } from './hooks';
import { useI18n } from './i18n';

// Every amount is kept in its own currency (the one of its order, service, sale or payment). One currency is the
// main (default) one: totals, the home page, transactions and analysis are in it. Every other currency has an
// exchange rate (the value of 1 unit in the main currency), and each record keeps the rate it was made at.

interface CurrenciesValue {
  /** All currencies: the main (default) one first. */
  list: Currency[];
  /** The currencies offered in new records. */
  active: Currency[];
  /** The main currency: chosen first in new records; totals and reports are in it. */
  defaultId: number;
  main: Currency;
  get(id: number | null | undefined): Currency | undefined;
  /** The rate of a currency today: the value of 1 unit in the main currency (1 for it; null: not set yet). */
  rate(id: number | null | undefined): number | null;
  /** Currencies whose rate is not set yet (data from before rates), asked for after the login. */
  missingRates: Currency[];
  /** How amounts of a currency are written (the main currency when the id is unknown). */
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
    const main = data.find((c) => c.isDefault) ?? data[0];
    const defaultId = main?.id ?? 0;
    const formats = new Map(data.map((c) => [c.id, currencyFormat(c)]));
    return {
      list: data,
      active: data.filter((c) => c.isActive),
      defaultId,
      main,
      get: (id) => (id ? byId.get(id) : undefined),
      rate: (id) => (!id || id === defaultId ? 1 : byId.get(id)?.rate ?? null),
      missingRates: data.filter((c) => !c.isDefault && !c.rate),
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

/** Returns a function that writes an amount of the main currency (totals and reports). */
export function useMainMoney(): (cents: number | null | undefined) => string {
  const money = useMoney();
  const { defaultId } = useCurrencies();
  return useCallback((cents) => money(cents, defaultId), [money, defaultId]);
}

/** Short money for chart axes: $950, $12K, 1.2M ₽ (in the main currency when no currency is given). */
export function useCompactMoney(): (cents: number, currencyId?: number | null) => string {
  const { format } = useCurrencies();
  const { locale } = useI18n();
  return useCallback(
    (cents: number, currencyId?: number | null) => {
      const fmt = format(currencyId);
      const units = cents / 100;
      if (Math.abs(units) < 10_000) return formatMoney(Math.round(units) * 100, { ...fmt, currencyDecimals: 0 }, locale);
      const text = numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(units);
      return fmt.currencyPosition === 'after' ? `${text} ${fmt.currencySymbol}` : `${fmt.currencySymbol}${text}`;
    },
    [format, locale],
  );
}
