import type { PaymentMethod } from '@shared/constants';
import { addDays, todayLocal } from '@shared/dates';
import { centsToInput, parseMoney } from '@shared/money';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, Input, MoneyInput, PaymentMethodPicker, SegmentedControl } from '@/components/ui/Form';
import { useConfirm, useToast } from '@/components/ui/Feedback';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { useMoney } from '@/lib/currencies';

/**
 * Runs a save call and handles the answers from the main process:
 * field errors are shown under the fields, "possible duplicate" and "please confirm" ask the user,
 * and the call is repeated with force=true when they confirm.
 */
export function useSubmit() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const reset = () => {
    setErrors({});
    setFormError(null);
  };

  /** `onError` may handle an error itself (return true): it is then not shown in the form. */
  async function submit<T>(fn: (force: boolean) => Promise<T>, success?: string, onError?: (err: ApiError) => boolean): Promise<T | null> {
    setSaving(true);
    reset();
    try {
      let force = false;
      for (;;) {
        try {
          const result = await fn(force);
          if (success) toast.success(success);
          return result;
        } catch (err) {
          if (err instanceof ApiError && err.code === 'POSSIBLE_DUPLICATE' && !force) {
            const ok = await confirm({
              title: t('Is this a double entry?'),
              message: err.message,
              confirmText: t('Yes, save it'),
              cancelText: t('No, go back'),
              tone: 'primary',
            });
            if (ok) {
              force = true;
              continue;
            }
            return null;
          }
          if (err instanceof ApiError && err.code === 'CONFIRM' && !force) {
            const ok = await confirm({
              title: t('Please confirm'),
              message: err.message,
              confirmText: t('Yes, continue'),
              cancelText: t('No, go back'),
            });
            if (ok) {
              force = true;
              continue;
            }
            return null;
          }
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (onError?.(err)) return null;
        setErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
      return null;
    } finally {
      setSaving(false);
    }
  }

  return { submit, saving, errors, formError, reset, setFormError };
}

/** Error summary shown in the dialog footer, next to the Save button (always visible). */
export function FormError({ message }: { message: string | null }) {
  if (!message) return <div className="flex-1" />;
  return (
    <div className="mr-auto flex min-w-0 flex-1 items-start gap-1.5 text-sm text-rose-600">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <span className="line-clamp-2">{message}</span>
    </div>
  );
}

/** Shows records with a similar name while the user types, to avoid double registration. */
export function SimilarNames({
  kind,
  name,
  excludeId,
}: {
  kind: 'materials' | 'services' | 'contacts';
  name: string;
  excludeId?: number;
}) {
  const t = useT();
  const debounced = useDebounced(name.trim(), 300);
  const [items, setItems] = useState<{ id: number; label: string; exact: boolean }[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (debounced.length < 2) {
      setItems([]);
      return undefined;
    }
    const key = debounced.toLowerCase().replace(/\s+/g, ' ');
    const load = async () => {
      let rows: { id: number; name: string; extra?: string | null }[] = [];
      if (kind === 'materials') rows = (await api('materials.list', { search: debounced })).map((m) => ({ id: m.id, name: m.name, extra: m.unit }));
      if (kind === 'services')
        rows = (await api('services.list', { search: debounced, includeInactive: true })).map((s) => ({ id: s.id, name: s.name }));
      if (kind === 'contacts')
        rows = (await api('contacts.list', { search: debounced })).map((c) => ({
          id: c.id,
          name: c.name,
          extra: [c.company, c.phone].filter(Boolean).join(' · ') || null,
        }));
      if (cancelled) return;
      setItems(
        rows
          .filter((r) => r.id !== excludeId)
          .slice(0, 4)
          .map((r) => ({
            id: r.id,
            label: r.extra ? `${r.name} (${r.extra})` : r.name,
            exact: r.name.trim().toLowerCase().replace(/\s+/g, ' ') === key,
          })),
      );
    };
    load().catch(() => setItems([]));
    return () => {
      cancelled = true;
    };
  }, [debounced, kind, excludeId]);

  if (!items.length) return null;
  const exact = items.some((i) => i.exact);
  return (
    <div
      className={
        exact
          ? 'mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200'
          : 'mt-2 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600'
      }
    >
      {exact ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /> : <Info size={16} className="mt-0.5 shrink-0 text-slate-400" />}
      <span>
        {exact
          ? t('Already registered: {names}', { names: items.map((i) => i.label).join(', ') })
          : t('Similar names already registered: {names}', { names: items.map((i) => i.label).join(', ') })}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- payment section

export type PayMode = 'full' | 'later' | 'part';

export interface PaymentState {
  method: PaymentMethod;
  mode: PayMode;
  part: string;
  dueDate: string;
}

export function initialPayment(method: PaymentMethod = 'cash'): PaymentState {
  return { method, mode: method === 'bill' ? 'later' : 'full', part: '', dueDate: method === 'bill' ? addDays(todayLocal(), 14) : '' };
}

/** Cents paid now according to the chosen mode. */
export function amountPaidNow(p: PaymentState, total: number): number {
  if (p.mode === 'full') return total;
  if (p.mode === 'later') return 0;
  return Math.min(parseMoney(p.part) ?? 0, total);
}

export function PaymentFields({
  value,
  onChange,
  total,
  direction,
  errors,
  currencyId,
}: {
  value: PaymentState;
  onChange: (v: PaymentState) => void;
  total: number;
  direction: 'in' | 'out';
  errors: Record<string, string | undefined>;
  /** The currency of the bill. */
  currencyId: number | null | undefined;
}) {
  const formatMoney = useMoney();
  const money = (cents: number) => formatMoney(cents, currencyId);
  const t = useT();
  const paid = amountPaidNow(value, total);
  const rest = Math.max(0, total - paid);
  const set = (patch: Partial<PaymentState>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-4">
      <Field label={t('Payment method')} error={errors.method}>
        <PaymentMethodPicker
          value={value.method}
          onChange={(method) => {
            if (method === 'bill' && value.mode === 'full') {
              set({ method, mode: 'later', dueDate: value.dueDate || addDays(todayLocal(), 14) });
            } else set({ method });
          }}
        />
      </Field>
      <Field label={direction === 'in' ? t('Has the customer paid?') : t('Have you paid?')}>
        <SegmentedControl<PayMode>
          value={value.mode}
          onChange={(mode) => set({ mode, dueDate: mode !== 'full' && !value.dueDate ? addDays(todayLocal(), 14) : value.dueDate })}
          options={[
            { value: 'full', label: t('Paid in full') },
            { value: 'part', label: t('Paid a part') },
            { value: 'later', label: direction === 'in' ? t('Will pay later') : t('Pay later') },
          ]}
        />
      </Field>
      {value.mode !== 'full' && (
        <div className="grid grid-cols-2 gap-4">
          {value.mode === 'part' ? (
            <Field label={direction === 'in' ? t('Amount received now') : t('Amount paid now')} error={errors.amount}>
              <MoneyInput value={value.part} onChange={(part) => set({ part })} invalid={!!errors.amount} currencyId={currencyId} />
            </Field>
          ) : (
            <div />
          )}
          <Field label={t('Pay-by date')} hint={t('Optional')} error={errors.dueDate}>
            <Input type="date" value={value.dueDate} onChange={(e) => set({ dueDate: e.target.value })} invalid={!!errors.dueDate} />
          </Field>
        </div>
      )}
      {total > 0 && (
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          {rest > 0 ? (
            <>
              {direction === 'in' ? t('Received now') : t('Paid now')}: <b className="text-slate-800">{money(paid)}</b> ·{' '}
              {direction === 'in' ? t('Still to receive') : t('Still to pay')}: <b className="text-rose-700">{money(rest)}</b>.{' '}
              {t('You can record the rest later in Transactions → Unpaid bills.')}
            </>
          ) : (
            <>
              {t('Fully paid')}: <b className="text-slate-800">{money(total)}</b>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function moneyInput(cents: number | null | undefined, decimals: number): string {
  return cents === null || cents === undefined ? '' : centsToInput(cents, decimals);
}
