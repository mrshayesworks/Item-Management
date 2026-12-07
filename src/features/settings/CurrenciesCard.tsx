import { COMMON_CURRENCIES } from '@shared/constants';
import { formatMoney, formatRate } from '@shared/money';
import type { Currency } from '@shared/types';
import { AlertTriangle, Coins, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, Card } from '@/components/ui/Display';
import { useConfirm, useToast } from '@/components/ui/Feedback';
import { Field, Input, SegmentedControl, Switch } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCurrencies } from '@/lib/currencies';
import { useI18n } from '@/lib/i18n';
import { FormError, useSubmit } from '../shared/forms';
import { RateInput } from '../shared/rate';

interface FormState {
  code: string;
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
  /** The value of 1 unit in the main currency. */
  rate: number | null;
  isActive: boolean;
  isDefault: boolean;
}

const EMPTY_FORM: FormState = { code: '', symbol: '', position: 'before', decimals: 2, rate: null, isActive: true, isDefault: false };

/** Add or change a currency (orders, services, sales and payments can be in it), with its exchange rate. */
export function CurrencyDialog({
  open,
  onClose,
  currency,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  currency?: Currency | null;
  onSaved?: (currency: Currency) => void;
}) {
  const { t, locale } = useI18n();
  const { list } = useCurrencies();
  const { submit, saving, errors, formError, reset } = useSubmit();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  useEffect(() => {
    if (!open) return;
    reset();
    setForm(
      currency
        ? {
            code: currency.code,
            symbol: currency.symbol,
            position: currency.position,
            decimals: currency.decimals,
            rate: currency.isDefault ? 1 : currency.rate,
            isActive: currency.isActive,
            isDefault: currency.isDefault,
          }
        : EMPTY_FORM,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currency]);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const symbol = form.symbol.trim() || form.code.trim().toUpperCase();
  const format = { currencySymbol: symbol, currencyPosition: form.position, currencyDecimals: form.decimals };
  // Common currencies that are not in the list yet, to fill the form in one click.
  const suggestions = currency ? [] : COMMON_CURRENCIES.filter((c) => !list.some((x) => x.code.toUpperCase() === c.code));

  const isMain = !!currency?.isDefault;
  const code = form.code.trim().toUpperCase();

  const save = async () => {
    const input = {
      code,
      symbol: form.symbol.trim() || null,
      position: form.position,
      decimals: form.decimals,
      rate: isMain ? undefined : form.rate,
      isActive: form.isActive || form.isDefault,
      isDefault: form.isDefault,
    };
    const saved = await submit(
      () => (currency ? api('currencies.update', { id: currency.id, input }) : api('currencies.create', input)),
      currency ? t('Currency saved') : t('Currency added'),
    );
    if (saved) {
      onSaved?.(saved);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={Coins}
      title={currency ? t('Edit currency') : t('Add a currency')}
      description={t('Orders, services, sales and payments can be in this currency. Totals are converted into the main currency with the exchange rate.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {currency ? t('Save') : t('Add currency')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {suggestions.length > 0 && (
          <div>
            <div className="mb-1.5 text-sm font-medium text-slate-700">{t('Choose a currency')}</div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  title={t(c.name)}
                  onClick={() => set({ code: c.code, symbol: c.symbol, position: c.position, decimals: c.decimals })}
                  className={cn(
                    'h-9 rounded-lg border px-2.5 text-sm transition',
                    form.code.toUpperCase() === c.code ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                  )}
                >
                  <span className="font-semibold">{c.symbol}</span> {c.code}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-slate-500">{t('Or write another currency below.')}</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Currency code')} required hint={t('For example USD, EUR or RUB')} error={errors.code}>
            <Input name="code" value={form.code} maxLength={10} onChange={(e) => set({ code: e.target.value })} invalid={!!errors.code} />
          </Field>
          <Field label={t('Symbol')} hint={t('Optional')} error={errors.symbol}>
            <Input name="symbol" value={form.symbol} maxLength={8} onChange={(e) => set({ symbol: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Symbol position')}>
            <SegmentedControl
              value={form.position}
              onChange={(position) => set({ position })}
              options={[
                { value: 'before', label: `${symbol || '¤'}100` },
                { value: 'after', label: `100 ${symbol || '¤'}` },
              ]}
            />
          </Field>
          <Field label={t('Cents')}>
            <SegmentedControl
              value={String(form.decimals)}
              onChange={(v) => set({ decimals: Number(v) })}
              options={[
                { value: '2', label: t('Show') },
                { value: '0', label: t('Hide') },
              ]}
            />
          </Field>
        </div>
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          {t('Example')}: <b className="text-slate-900">{formatMoney(123450, format, locale)}</b>
        </div>
        {isMain ? (
          <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            {t('This is the main currency: totals and analysis are in it, and the rates of the other currencies are its value.')}
          </p>
        ) : (
          <Field
            label={t('Exchange rate')}
            required
            error={errors.rate}
            hint={
              currency
                ? t('Used for new records. Records made before keep the rate they were made at.')
                : t('Fill in one of the two boxes; the other is calculated.')
            }
          >
            <RateInput code={code || '?'} value={form.rate} onChange={(rate) => set({ rate })} invalid={!!errors.rate} />
          </Field>
        )}
        {!isMain && (
          <Switch
            checked={form.isDefault}
            onChange={(isDefault) => set({ isDefault, isActive: isDefault || form.isActive })}
            label={t('Make it the main currency')}
            description={t('Totals and analysis will be in {code}. The rates of the other currencies are converted.', {
              code: code || '?',
            })}
          />
        )}
        {currency && !form.isDefault && (
          <Switch
            checked={form.isActive}
            onChange={(isActive) => set({ isActive })}
            label={t('Offer in new records')}
            description={t('Turn off to hide this currency in new records. Old records keep it.')}
          />
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Settings: the currencies of orders, services, sales and payments. */
export function CurrenciesCard() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { list, format, main } = useCurrencies();
  const [editing, setEditing] = useState<Currency | null | undefined>(undefined);

  const remove = async (c: Currency) => {
    const ok = await confirm({ title: t('Delete the currency {code}?', { code: c.code }), confirmText: t('Delete') });
    if (!ok) return;
    try {
      await api('currencies.delete', c.id);
      toast.success(t('Currency deleted'));
    } catch (err) {
      toast.error(t('Could not delete'), errorMessage(err));
    }
  };

  const makeDefault = async (c: Currency) => {
    if (!c.rate) {
      setEditing(c);
      return;
    }
    const ok = await confirm({
      title: t('Make {code} the main currency?', { code: c.code }),
      message: t('Totals, the home page, transactions and analysis will be shown in {code}. The rates of the other currencies are converted: 1 {main} = {rate} {code}.', {
        code: c.code,
        main: main?.code ?? '',
        rate: formatRate(1 / c.rate, locale),
      }),
      confirmText: t('Make main currency'),
      tone: 'primary',
    });
    if (!ok) return;
    try {
      await api('currencies.makeDefault', c.id);
      toast.success(t('{code} is now the main currency', { code: c.code }));
    } catch (err) {
      toast.error(t('Could not save'), errorMessage(err));
    }
  };

  return (
    <Card
      title={t('Currencies')}
      icon={Coins}
      actions={
        <Button size="sm" icon={Plus} onClick={() => setEditing(null)}>
          {t('Add a currency')}
        </Button>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        {t('Every material order, service, sale and payment keeps the currency it was made in, with its exchange rate. Totals, the home page, transactions and analysis are in the main currency.')}
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="flex h-9 min-w-[2.25rem] items-center justify-center rounded-lg bg-slate-100 px-2 font-semibold text-slate-700">
              {c.symbol || c.code}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                {c.code}
                {c.isDefault && (
                  <Badge tone="brand" icon={Star}>
                    {t('Main currency')}
                  </Badge>
                )}
                {!c.isActive && <Badge>{t('Hidden')}</Badge>}
                {!c.isDefault && !c.rate && (
                  <Badge tone="amber" icon={AlertTriangle}>
                    {t('Rate not set')}
                  </Badge>
                )}
              </div>
              <div className="text-xs text-slate-500">
                {formatMoney(123450, format(c.id), locale)}
                {!c.isDefault && c.rate ? ` · 1 ${c.code} = ${formatRate(c.rate, locale)} ${main?.code ?? ''}` : ''}
                {c.useCount > 0 ? ` · ${t('Used in {count} records', { count: c.useCount })}` : ''}
              </div>
            </div>
            {!c.isDefault && (
              <Button size="sm" variant="ghost" onClick={() => void makeDefault(c)}>
                {t('Make main')}
              </Button>
            )}
            <IconButton icon={Pencil} label={t('Edit currency')} onClick={() => setEditing(c)} />
            {!c.isDefault && c.useCount === 0 && <IconButton icon={Trash2} tone="danger" label={t('Delete')} onClick={() => void remove(c)} />}
          </li>
        ))}
      </ul>
      <CurrencyDialog open={editing !== undefined} onClose={() => setEditing(undefined)} currency={editing ?? null} />
    </Card>
  );
}

