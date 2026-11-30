import { formatMoney, numberFormat, type MoneyFormat } from '@shared/money';
import type { Settings } from '@shared/types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { useI18n } from './i18n';

const DEFAULTS: Settings = {
  businessName: '',
  currencySymbol: '$',
  currencyPosition: 'before',
  currencyDecimals: 2,
  textSize: 'normal',
  onboarded: false,
};

interface SettingsContextValue {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<Settings>;
  reload: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function applyTextSize(size: Settings['textSize']): void {
  const root = document.documentElement;
  root.classList.toggle('text-large', size === 'large');
  root.classList.toggle('text-xlarge', size === 'xlarge');
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const s = await api('settings.get');
      setSettings(s);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    applyTextSize(settings.textSize);
  }, [settings.textSize]);

  const update = useCallback(async (patch: Partial<Settings>) => {
    const s = await api('settings.update', patch);
    setSettings(s);
    return s;
  }, []);

  const value = useMemo(() => ({ settings, loaded, update, reload }), [settings, loaded, update, reload]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}

export function useMoneyFormat(): MoneyFormat {
  const { settings } = useSettings();
  return useMemo(
    () => ({
      currencySymbol: settings.currencySymbol,
      currencyPosition: settings.currencyPosition,
      currencyDecimals: settings.currencyDecimals,
    }),
    [settings.currencySymbol, settings.currencyPosition, settings.currencyDecimals],
  );
}

/** Returns a function that formats cents in the user's currency, e.g. 123450 -> "$1,234.50". */
export function useMoney(): (cents: number | null | undefined) => string {
  const fmt = useMoneyFormat();
  const { locale } = useI18n();
  return useCallback((cents: number | null | undefined) => formatMoney(cents, fmt, locale), [fmt, locale]);
}

/** Short money for chart axes: $950, $12K, $1.2M. */
export function useCompactMoney(): (cents: number) => string {
  const fmt = useMoneyFormat();
  const { locale } = useI18n();
  return useCallback(
    (cents: number) => {
      const units = cents / 100;
      if (Math.abs(units) < 10_000) return formatMoney(Math.round(units) * 100, { ...fmt, currencyDecimals: 0 }, locale);
      const text = numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(units);
      return fmt.currencyPosition === 'after' ? `${text} ${fmt.currencySymbol}` : `${fmt.currencySymbol}${text}`;
    },
    [fmt, locale],
  );
}
