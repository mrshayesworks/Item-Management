import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  autoGroupBy,
  bucketKey,
  bucketKeys,
  endOfMonth,
  isValidDate,
  isoWeek,
  presetRange,
  startOfWeek,
  weekdayIndex,
} from '../shared/dates';
import { isMutation } from '../shared/api';
import { centsToInput, convertAmount, formatAmount, formatMoney, formatRate, lineTotal, parseMoney, parseQty, parseRate, rateToInput, toMain } from '../shared/money';

describe('dates', () => {
  it('validates dates', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('30/11/2026')).toBe(false);
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('adds months and clamps the day', () => {
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-30', -1)).toBe('2026-10-30');
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
  });

  it('uses Monday as the first day of the week (ISO 8601)', () => {
    expect(weekdayIndex('2026-11-30')).toBe(0); // Monday
    expect(weekdayIndex('2026-11-29')).toBe(6); // Sunday
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23');
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30');
  });

  it('computes ISO week numbers', () => {
    expect(isoWeek('2026-01-01')).toEqual({ year: 2026, week: 1 });
    expect(isoWeek('2027-01-01')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2026-11-30')).toEqual({ year: 2026, week: 49 });
  });

  it('builds period buckets including empty ones', () => {
    expect(bucketKeys('2026-01-30', '2026-04-02', 'month')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(bucketKeys('2026-11-25', '2026-12-08', 'week')).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(bucketKeys('2026-11-29', '2026-12-01', 'day')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
    expect(bucketKey('2026-07-04', 'year')).toBe('2026');
  });

  it('picks presets and groupings', () => {
    expect(presetRange('last_1_month', '2026-11-30')).toEqual({ from: '2026-10-30', to: '2026-11-30' });
    expect(presetRange('last_month', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
    expect(autoGroupBy('2026-11-01', '2026-11-30')).toBe('day');
    expect(autoGroupBy('2026-01-01', '2026-12-31')).toBe('month');
  });
});

describe('money', () => {
  it('parses what people type', () => {
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('12.5')).toBe(1250);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('1,234.56')).toBe(123456);
    expect(parseMoney('1.234,56')).toBe(123456);
    expect(parseMoney('1,234')).toBe(123400);
    expect(parseMoney(' 7 ')).toBe(700);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
  });

  it('parses quantities', () => {
    expect(parseQty('2,5')).toBe(2.5);
    expect(parseQty('0.1234')).toBe(0.123);
    expect(parseQty('x')).toBeNull();
  });

  it('formats money with the chosen currency', () => {
    expect(formatMoney(123456)).toBe('$1,234.56');
    expect(formatMoney(-500)).toBe('-$5.00');
    expect(formatMoney(1500000, { currencySymbol: '₩', currencyPosition: 'after', currencyDecimals: 0 })).toBe('15,000 ₩');
    expect(formatAmount(5, 2)).toBe('0.05');
    expect(centsToInput(1250)).toBe('12.5');
    expect(centsToInput(1205)).toBe('12.05');
    expect(centsToInput(1200)).toBe('12');
  });

  it('rounds line totals to whole cents', () => {
    expect(lineTotal(3, 333)).toBe(999);
    expect(lineTotal(0.333, 1000)).toBe(333);
    expect(lineTotal(2.5, 199)).toBe(498);
  });
});

describe('exchange rates', () => {
  it('reads rates typed with a dot or a comma, and writes them back without losing digits', () => {
    expect(parseRate('92.5')).toBe(92.5);
    expect(parseRate('92,5')).toBe(92.5);
    expect(parseRate('1,380.5')).toBe(1380.5);
    expect(parseRate(' 0.0108 ')).toBe(0.0108);
    for (const bad of ['', '0', '-1', 'abc', '1.2.3', null, undefined]) expect(parseRate(bad)).toBeNull();
    expect(rateToInput(1 / 92.5)).toBe('0.0108108');
    expect(rateToInput(0.0000001)).toBe('0.0000001');
    expect(rateToInput(null)).toBe('');
    expect(formatRate(1380.5, 'en-US')).toBe('1,380.5');
    expect(formatRate(null)).toBe('—');
  });

  it('converts amounts in whole cents', () => {
    expect(toMain(10000, 1.08)).toBe(10800);
    expect(toMain(10000, null)).toBeNull();
    expect(convertAmount(7000000, 0.01, 1)).toBe(70000); // 70 000 ₽ at 0.01 → $700
    expect(convertAmount(10000, 1, 0.0125)).toBe(800000); // $100 at 1 ₽ = $0.0125 → 8 000 ₽
    expect(convertAmount(12345, 0.5, 0.5)).toBe(12345);
  });

  it('refreshes the screens after every change of data, the currency changes included', () => {
    for (const m of ['sales.create', 'payments.update', 'currencies.delete', 'currencies.makeDefault', 'currencies.setRates', 'data.reset']) {
      expect(isMutation(m), m).toBe(true);
    }
    for (const m of ['currencies.list', 'sales.get', 'analysis.overview', 'materials.pricesAt']) expect(isMutation(m), m).toBe(false);
  });
});
