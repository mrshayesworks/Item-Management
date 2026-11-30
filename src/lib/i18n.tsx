import { formatDateLocale, formatDateTimeLocale, isoWeek, weekdayShortLocale, type GroupBy } from '@shared/dates';
import { createTranslate, interpolate, msg, type Translate } from '@shared/i18n';
import { formatPercent, formatQty } from '@shared/money';
import type { I18nPayload } from '@shared/types';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

interface I18nValue {
  t: Translate;
  /** Language code, e.g. "ko". */
  language: string;
  /** Locale used for dates and numbers, e.g. "ko-KR". */
  locale: string;
  payload: I18nPayload;
  /** Replace the language data (after switching language, reloading files, creating a language). */
  apply: (payload: I18nPayload) => void;
}

const I18nContext = createContext<I18nValue | null>(null);

/** Subtitles of charts: "By day", "By week"... (translate with t()). */
export const GROUP_WORDS = { day: msg('By day'), week: msg('By week'), month: msg('By month'), year: msg('By year') } as const;

let currentTranslate: Translate = (text, params) => interpolate(text, params);

/** Translation for code outside React components (error screen, chart tooltips). */
export const tGlobal: Translate = (text, params) => currentTranslate(text, params);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState<I18nPayload | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    api('i18n.get').then(setPayload, (err: Error) => setFailed(err.message));
  }, []);

  const value = useMemo<I18nValue | null>(() => {
    if (!payload) return null;
    const t = createTranslate(payload.messages);
    currentTranslate = t;
    document.documentElement.lang = payload.language;
    return { t, language: payload.language, locale: payload.locale, payload, apply: setPayload };
  }, [payload]);

  if (failed) {
    return (
      <div className="flex h-screen items-center justify-center p-8 text-center text-slate-600">
        The program could not start: {failed}
      </div>
    );
  }
  if (!value) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

/** The translate function: t('New sale') or t('Last sale {date}', { date }). */
export function useT(): Translate {
  return useI18n().t;
}

/** Dates, quantities and percentages written the way the active language writes them. */
export function useFormat() {
  const { locale, t } = useI18n();
  return useMemo(
    () => ({
      date: (d: string | null | undefined) => formatDateLocale(d, locale),
      dayMonth: (d: string | null | undefined) => formatDateLocale(d, locale, 'dayMonth'),
      monthYear: (d: string | null | undefined) => formatDateLocale(d, locale, 'monthYear'),
      weekday: (d: string | null | undefined) => formatDateLocale(d, locale, 'weekday'),
      fullDate: (d: string | null | undefined) => formatDateLocale(d, locale, 'full'),
      weekdayShort: (index: number) => weekdayShortLocale(index, locale),
      dateTime: (iso: string | null | undefined) => formatDateTimeLocale(iso, locale),
      qty: (q: number | null | undefined) => formatQty(q, locale),
      pct: (ratio: number | null | undefined, digits = 1) => formatPercent(ratio, digits, locale),
      /** Label of a chart period (day / week / month / year). */
      bucket: (key: string, groupBy: GroupBy) => {
        switch (groupBy) {
          case 'day':
            return formatDateLocale(key, locale, 'dayMonth');
          case 'week':
            return t('Week {week} · {date}', { week: isoWeek(key).week, date: formatDateLocale(key, locale, 'dayMonth') });
          case 'month':
            return formatDateLocale(`${key}-01`, locale, 'monthYear');
          case 'year':
            return key;
        }
      },
    }),
    [locale, t],
  );
}
