import { RANGE_PRESETS, autoGroupBy, presetRange, type GroupBy, type RangePreset } from '@shared/dates';
import { ArrowRight, CalendarDays, Search, X } from 'lucide-react';
import { useMemo } from 'react';
import { useSessionState } from '@/lib/hooks';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { SegmentedControl, Select } from './Form';

export interface DateRangeValue {
  preset: RangePreset;
  from: string;
  to: string;
}

export function rangeFromPreset(preset: RangePreset): DateRangeValue {
  return { preset, ...presetRange(preset) };
}

/** A date range remembered while the program is open. Presets are recalculated so "today" stays current. */
export function useDateRange(key: string, defaultPreset: RangePreset): [DateRangeValue, (v: DateRangeValue) => void] {
  const [stored, setStored] = useSessionState<DateRangeValue>(`range:${key}`, () => rangeFromPreset(defaultPreset));
  const value = useMemo(() => (stored.preset === 'custom' ? stored : rangeFromPreset(stored.preset)), [stored]);
  return [value, setStored];
}

export function DateRangePicker({ value, onChange, className }: { value: DateRangeValue; onChange: (v: DateRangeValue) => void; className?: string }) {
  const t = useT();
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Select
        aria-label={t('Period')}
        className="w-44"
        value={value.preset}
        onChange={(e) => {
          const preset = e.target.value as RangePreset;
          onChange(preset === 'custom' ? { ...value, preset } : rangeFromPreset(preset));
        }}
      >
        {RANGE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {t(p.label)}
          </option>
        ))}
      </Select>
      <div className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 shadow-sm focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
        <CalendarDays size={16} className="text-slate-400" />
        <input
          type="date"
          aria-label={t('From')}
          className="h-8 bg-transparent text-sm text-slate-800 focus:outline-none"
          value={value.from}
          max={value.to}
          onChange={(e) => {
            const from = e.target.value;
            if (from) onChange({ preset: 'custom', from, to: value.to < from ? from : value.to });
          }}
        />
        <ArrowRight size={14} className="text-slate-400" />
        <input
          type="date"
          aria-label={t('To')}
          className="h-8 bg-transparent text-sm text-slate-800 focus:outline-none"
          value={value.to}
          min={value.from}
          onChange={(e) => {
            const to = e.target.value;
            if (to) onChange({ preset: 'custom', from: value.from > to ? to : value.from, to });
          }}
        />
      </div>
    </div>
  );
}

export type GroupChoice = 'auto' | GroupBy;

export function resolveGroupBy(choice: GroupChoice, range: { from: string; to: string }): GroupBy {
  return choice === 'auto' ? autoGroupBy(range.from, range.to) : choice;
}

export function GroupBySelect({ value, onChange }: { value: GroupChoice; onChange: (v: GroupChoice) => void }) {
  const t = useT();
  return (
    <SegmentedControl<GroupChoice>
      value={value}
      onChange={onChange}
      options={[
        { value: 'auto', label: t('Auto') },
        { value: 'day', label: t('Day') },
        { value: 'week', label: t('Week') },
        { value: 'month', label: t('Month') },
        { value: 'year', label: t('Year') },
      ]}
    />
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const t = useT();
  return (
    <div className={cn('relative', className)}>
      <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        className="input pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden"
        placeholder={placeholder ?? t('Search…')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault();
            onChange('');
          }
        }}
      />
      {value && (
        <button
          type="button"
          title={t('Clear search')}
          aria-label={t('Clear search')}
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
