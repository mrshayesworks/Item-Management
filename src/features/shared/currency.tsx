import { toMain } from '@shared/money';
import { useState } from 'react';
import { Field, MoneyInput, Select } from '@/components/ui/Form';
import { cn } from '@/lib/cn';
import { currencyLabel, useCurrencies, useMoney } from '@/lib/currencies';
import { useT } from '@/lib/i18n';
import { CurrencyDialog } from '../settings/CurrenciesCard';
import { RateInput } from './rate';

export { RateInput };

/**
 * An amount in its own currency. For a currency other than the main one, its value in the main currency at the
 * record's rate is shown too: "€100.00 ≈ $108.00" (below it when `stacked`, for table cells).
 */
export function MoneyMain({
  cents,
  currencyId,
  rate,
  className,
  stacked = true,
  negative,
}: {
  cents: number;
  currencyId: number | null | undefined;
  /** The rate of the record: the value of 1 unit of its currency in the main currency. */
  rate: number | null | undefined;
  className?: string;
  stacked?: boolean;
  /** Shows the amount as a cost: −$12.00. */
  negative?: boolean;
}) {
  const t = useT();
  const money = useMoney();
  const { defaultId } = useCurrencies();
  const sign = negative && cents > 0 ? '−' : '';
  const text = sign + money(cents, currencyId);
  if (!currencyId || currencyId === defaultId) return <span className={className}>{text}</span>;
  const inMain = toMain(cents, rate);
  return (
    <span className={cn(stacked ? 'inline-flex flex-col' : 'inline-flex flex-wrap items-baseline gap-x-1.5', className)}>
      <span>{text}</span>
      <span className="whitespace-nowrap text-xs font-normal text-slate-400">
        ≈ {inMain === null ? t('rate not set') : sign + money(inMain, defaultId)}
      </span>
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

/**
 * The rate of a record in a form. A new record takes the rate of its currency today; an edited record keeps its
 * own rate while its currency stays the same. Choosing another currency takes that currency's rate.
 * `resetKey` starts again from these rules when it changes: pass something that changes each time the form
 * opens for a record (forms stay mounted while closed).
 * To save: send no rate for the main currency, otherwise `rate ?? 0` (0 makes the server ask for a valid rate).
 */
export function useRecordRate(
  currencyId: number | null | undefined,
  saved?: { currencyId: number; rate: number | null } | null,
  resetKey?: string | number | boolean | null,
): { isMain: boolean; rate: number | null; setRate: (rate: number | null) => void } {
  const { rate: currencyRate, defaultId } = useCurrencies();
  const id = currencyId || defaultId;
  const savedKey = saved ? `${saved.currencyId}:${saved.rate}` : '';
  const start = (cid: number) => (saved && saved.currencyId === cid && saved.rate ? saved.rate : currencyRate(cid));
  const [state, setState] = useState(() => ({ id, savedKey, resetKey, rate: start(id) }));
  let current = state;
  if (state.id !== id || state.savedKey !== savedKey || state.resetKey !== resetKey) {
    current = { id, savedKey, resetKey, rate: start(id) };
    setState(current);
  }
  const isMain = id === defaultId;
  return { isMain, rate: isMain ? 1 : current.rate, setRate: (rate) => setState({ id, savedKey, resetKey, rate }) };
}

/**
 * The exchange rate of a record in another currency than the main one (nothing for the main currency).
 * With `amount` (in the record's currency), it also shows that amount in the main currency at this rate, so the
 * user sees at once whether the rate is right: "€50.00 ≈ $54.00".
 */
export function RateField({
  currencyId,
  rate,
  onChange,
  error,
  className,
  hint,
  amount,
}: {
  currencyId: number | null | undefined;
  rate: number | null;
  onChange: (rate: number | null) => void;
  error?: string | null;
  className?: string;
  hint?: string;
  amount?: number | null;
}) {
  const t = useT();
  const money = useMoney();
  const { defaultId } = useCurrencies();
  if (!currencyId || currencyId === defaultId) return null;
  const inMain = amount ? toMain(amount, rate) : null;
  return (
    <Field
      label={t('Exchange rate')}
      required
      error={error}
      hint={hint ?? t('For this record only. The usual rate of each currency is set in Settings → Currencies.')}
      className={className}
    >
      <RateInput currencyId={currencyId} value={rate} onChange={onChange} invalid={!!error} />
      {!!amount && amount > 0 && (
        <p className="mt-2 text-sm text-slate-600" data-rate-preview>
          {money(amount, currencyId)} ≈{' '}
          <span className="font-semibold text-slate-900">{inMain === null ? t('rate not set') : money(inMain, defaultId)}</span>
        </p>
      )}
    </Field>
  );
}

/** For reports and totals: says they are in the main currency (shown only when there are other currencies). */
export function MainCurrencyNote({ className }: { className?: string }) {
  const t = useT();
  const { list, main } = useCurrencies();
  if (list.length < 2 || !main) return null;
  return (
    <p className={cn('text-sm text-slate-500', className)}>
      {t('Amounts in {code}, the main currency. Records in other currencies are converted at their own exchange rate.', {
        code: main.code,
      })}
    </p>
  );
}
