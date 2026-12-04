import type { CurrencyAmount } from '@shared/types';
import { Coins } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { MoneyInput, SegmentedControl, Select } from '@/components/ui/Form';
import { cn } from '@/lib/cn';
import { currencyLabel, useCurrencies, useMoney } from '@/lib/currencies';
import { useT } from '@/lib/i18n';
import { CurrencyDialog } from '../settings/CurrenciesCard';

/**
 * Amounts in several currencies, one per line: they are never added together (no exchange rates).
 * An empty list shows `empty`, or 0 in the default currency.
 */
export function Amounts({
  amounts,
  className,
  empty,
  negative,
}: {
  amounts: CurrencyAmount[];
  className?: string;
  empty?: ReactNode;
  /** Shows the amounts as costs: −$12.00. */
  negative?: boolean;
}) {
  const money = useMoney();
  const { defaultId } = useCurrencies();
  if (!amounts.length) return <span className={className}>{empty ?? money(0, defaultId)}</span>;
  const text = (a: CurrencyAmount) => (negative && a.amount > 0 ? `−${money(a.amount, a.currencyId)}` : money(a.amount, a.currencyId));
  if (amounts.length === 1) return <span className={className}>{text(amounts[0])}</span>;
  return (
    <span className={cn('inline-flex flex-col', className)}>
      {amounts.map((a) => (
        <span key={a.currencyId}>{text(a)}</span>
      ))}
    </span>
  );
}

/** Picks the currency of a record. "Add a currency…" opens the form to add one, then picks it. */
export function CurrencySelect({
  value,
  onChange,
  className,
  name = 'currency',
  invalid,
  disabled,
  id,
}: {
  value: number | null | undefined;
  onChange: (currencyId: number) => void;
  className?: string;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const t = useT();
  const { active, get, defaultId } = useCurrencies();
  const [adding, setAdding] = useState(false);
  const current = value ?? defaultId;
  // A currency hidden from new records still shows on the records that use it.
  const options = active.some((c) => c.id === current) || !get(current) ? active : [...active, get(current)!];
  return (
    <>
      <Select
        id={id}
        name={name}
        className={className}
        value={String(current)}
        invalid={invalid}
        disabled={disabled}
        aria-label={t('Currency')}
        onChange={(e) => {
          if (e.target.value === 'add') setAdding(true);
          else onChange(Number(e.target.value));
        }}
      >
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {currencyLabel(c)}
          </option>
        ))}
        <option value="add">{t('+ Add a currency…')}</option>
      </Select>
      <CurrencyDialog open={adding} onClose={() => setAdding(false)} onSaved={(c) => onChange(c.id)} />
    </>
  );
}

/** An amount and its currency, side by side. */
export function MoneyCurrencyInput({
  value,
  onChange,
  currencyId,
  onCurrencyChange,
  invalid,
  name,
  id,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  currencyId: number | null | undefined;
  onCurrencyChange: (currencyId: number) => void;
  invalid?: boolean;
  name?: string;
  id?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <MoneyInput
        id={id}
        name={name}
        className="min-w-0 flex-1"
        currencyId={currencyId}
        value={value}
        onChange={onChange}
        invalid={invalid}
        autoFocus={autoFocus}
      />
      <CurrencySelect className="w-[7.5rem] shrink-0" value={currencyId} onChange={onCurrencyChange} />
    </div>
  );
}

/** Switches a report between the currencies that have records (shown only when there is more than one). */
export function CurrencyTabs({
  value,
  onChange,
  currencies,
  className,
}: {
  value: number;
  onChange: (currencyId: number) => void;
  currencies: number[];
  className?: string;
}) {
  const t = useT();
  const { get } = useCurrencies();
  if (currencies.length < 2) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <span className="flex items-center gap-1.5 text-sm text-slate-500">
        <Coins size={15} />
        {t('Currency')}:
      </span>
      <SegmentedControl
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
        options={currencies.map((id) => ({ value: String(id), label: currencyLabel(get(id)) }))}
      />
    </div>
  );
}
