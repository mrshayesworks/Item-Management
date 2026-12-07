import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type PaymentMethod } from '@shared/constants';
import { todayLocal } from '@shared/dates';
import { centsToInput, parseMoney } from '@shared/money';
import type { Direction, Payment } from '@shared/types';
import { ArrowDownLeft, ArrowUpRight, HandCoins, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { Field, Input, MoneyInput, PaymentMethodPicker, SegmentedControl, Select, Suggestions } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { contactLabel } from '../shared/contact';
import { MoneyCurrencyInput, MoneyMain, RateField, useRecordRate } from '../shared/currency';
import { FormError, useSubmit } from '../shared/forms';
import { ContactPicker, useServiceOptions } from '../shared/pickers';

export interface BillTarget {
  saleId?: number;
  purchaseId?: number;
}

interface Bill {
  title: string;
  who: string | null;
  date: string;
  total: number;
  paid: number;
  method: PaymentMethod;
  /** The currency of the sale or order: its total, what was paid and every payment of it are in this currency. */
  currencyId: number;
  /** Its exchange rate: every payment of it is converted at this rate. */
  rate: number | null;
}

/** Record (or correct) a payment for a sale or a material order. */
export function BillPaymentForm({
  open,
  onClose,
  target,
  payment,
}: {
  open: boolean;
  onClose: () => void;
  target: BillTarget | null;
  payment?: Payment | null;
}) {
  const money = useMoney();
  const { format } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const [bill, setBill] = useState<Bill | null>(null);
  const [form, setForm] = useState({ amount: '', date: todayLocal(), method: 'cash' as PaymentMethod, note: '' });
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const saleId = payment?.saleId ?? target?.saleId ?? null;
  const purchaseId = payment?.purchaseId ?? target?.purchaseId ?? null;

  useEffect(() => {
    if (!open) return;
    reset();
    setBill(null);
    const load = async (): Promise<Bill | null> => {
      if (saleId) {
        const s = await api('sales.get', saleId);
        return {
          title: `${s.serviceName}${s.description ? ` — ${s.description}` : ''}`,
          who: contactLabel(s.buyerName, s.buyerCompany),
          date: s.saleDate,
          total: s.total,
          paid: s.paid,
          method: s.paymentMethod,
          currencyId: s.currencyId,
          rate: s.rate,
        };
      }
      if (purchaseId) {
        const p = await api('purchases.get', purchaseId);
        return {
          title: `${p.materialName} (${p.quantity} ${p.unit})`,
          who: contactLabel(p.supplierName, p.supplierCompany),
          date: p.orderDate,
          total: p.total,
          paid: p.paid,
          method: p.paymentMethod,
          currencyId: p.currencyId,
          rate: p.rate,
        };
      }
      return null;
    };
    void load().then((b) => {
      setBill(b);
      if (!b) return;
      const remaining = b.total - b.paid + (payment?.amount ?? 0);
      const decimals = format(payment?.currencyId ?? b.currencyId).currencyDecimals;
      const start = payment
        ? { amount: centsToInput(payment.amount, decimals), date: payment.paymentDate, method: payment.method, note: payment.note ?? '' }
        : { amount: centsToInput(Math.max(0, remaining), decimals), date: todayLocal(), method: b.method === 'bill' ? 'bank' : b.method, note: '' };
      setForm(start);
      initial.current = start;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saleId, purchaseId, payment]);

  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current);
  const isIn = !!saleId;
  const own = payment?.amount ?? 0;
  const remaining = bill ? bill.total - bill.paid + own : 0;
  // A bill is paid in its own currency (the one of the sale or order).
  const inBill = (cents: number) => money(cents, bill?.currencyId);
  const currencyId = payment?.currencyId ?? bill?.currencyId;

  const save = async () => {
    const input = {
      saleId,
      purchaseId,
      paymentDate: form.date,
      amount: parseMoney(form.amount) ?? (undefined as unknown as number),
      method: form.method,
      note: form.note || null,
    };
    const saved = await submit(
      () => (payment ? api('payments.update', { id: payment.id, input }) : api('payments.create', input)),
      payment ? t('Payment updated') : isIn ? t('Payment received') : t('Payment recorded'),
    );
    if (saved) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      icon={HandCoins}
      iconTone="success"
      title={payment ? t('Edit payment') : isIn ? t('Receive a payment') : t('Pay a bill')}
      description={isIn ? t('Money received from the buyer for this sale.') : t('Money paid to the seller for this order.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="success" loading={saving} disabled={!bill} onClick={() => void save()}>
            {payment ? t('Save changes') : t('Save payment')}
          </Button>
        </>
      }
    >
      {!bill ? (
        <LoadingBlock />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="rounded-xl bg-slate-50 p-4">
            <div className="font-medium text-slate-900">{bill.title}</div>
            <div className="mt-0.5 text-sm text-slate-500">
              {bill.who ? `${bill.who} · ` : ''}
              {f.date(bill.date)}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <div>
                <div className="text-slate-500">{t('Total')}</div>
                <MoneyMain cents={bill.total} currencyId={bill.currencyId} rate={bill.rate} className="font-semibold text-slate-900" />
              </div>
              <div>
                <div className="text-slate-500">{t('Amount paid')}</div>
                <div className="font-semibold text-slate-900">{inBill(bill.paid - own)}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Still owed')}</div>
                <MoneyMain cents={remaining} currencyId={bill.currencyId} rate={bill.rate} className="font-semibold text-rose-700" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('Amount')} required error={errors.amount}>
              <MoneyInput
                value={form.amount}
                onChange={(amount) => setForm((x) => ({ ...x, amount }))}
                invalid={!!errors.amount}
                currencyId={currencyId}
                data-autofocus
              />
            </Field>
            <Field label={t('Date')} required error={errors.paymentDate}>
              <Input type="date" value={form.date} onChange={(e) => setForm((x) => ({ ...x, date: e.target.value }))} />
            </Field>
          </div>
          <Field label={t('Payment method')} error={errors.method}>
            <PaymentMethodPicker value={form.method} onChange={(method) => setForm((x) => ({ ...x, method }))} />
          </Field>
          <Field label={t('Note')} hint={t('Optional')} error={errors.note}>
            <Input value={form.note} onChange={(e) => setForm((x) => ({ ...x, note: e.target.value }))} />
          </Field>
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}

/** Other money in / out that is not a sale or a material order: rent, salaries, refunds… */
export function OtherTransactionForm({
  open,
  onClose,
  direction: initialDirection = 'out',
  payment,
}: {
  open: boolean;
  onClose: () => void;
  direction?: Direction;
  payment?: Payment | null;
}) {
  const t = useT();
  const f = useFormat();
  const money = useMoney();
  const { defaultId, format } = useCurrencies();
  const confirm = useConfirm();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const { data: services } = useServiceOptions();
  const blank = {
    direction: initialDirection,
    date: todayLocal(),
    amount: '',
    // A new entry starts in the default currency; the user can pick another one.
    currencyId: defaultId,
    category: '',
    method: 'cash' as PaymentMethod,
    serviceId: null as number | null,
    contactId: null as number | null,
    note: '',
  };
  const [form, setForm] = useState(blank);
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  // The exchange rate, for a currency other than the main one: the payment's own, or the rate of its currency.
  // The form stays on screen while closed: it starts again each time it opens.
  const { isMain, rate, setRate } = useRecordRate(
    form.currencyId,
    payment ? { currencyId: payment.currencyId, rate: payment.rate } : null,
    `${open}:${payment?.id ?? 'new'}`,
  );
  const [rateTouched, setRateTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    reset();
    setRateTouched(false);
    const start = payment
      ? {
          direction: payment.direction,
          date: payment.paymentDate,
          amount: centsToInput(payment.amount, format(payment.currencyId).currencyDecimals),
          currencyId: payment.currencyId,
          category: payment.category ?? '',
          method: payment.method,
          serviceId: payment.serviceId,
          contactId: payment.contactId,
          note: payment.note ?? '',
        }
      : { ...blank, direction: initialDirection };
    setForm(start);
    initial.current = start;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, payment, initialDirection]);

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = rateTouched || JSON.stringify(form) !== JSON.stringify(initial.current);
  const isIn = form.direction === 'in';

  const save = async () => {
    const input = {
      direction: form.direction,
      paymentDate: form.date,
      amount: parseMoney(form.amount) ?? (undefined as unknown as number),
      currencyId: form.currencyId,
      // An empty or wrong rate box: 0, so the rate box shows "Enter the exchange rate…".
      rate: isMain ? undefined : rate ?? 0,
      method: form.method,
      category: form.category || null,
      serviceId: form.serviceId,
      contactId: form.contactId,
      note: form.note || null,
    };
    const saved = await submit(
      () => (payment ? api('payments.update', { id: payment.id, input }) : api('payments.create', input)),
      payment ? t('Saved') : isIn ? t('Income recorded') : t('Expense recorded'),
    );
    if (saved) onClose();
  };

  const remove = async () => {
    if (!payment) return;
    const ok = await confirm({
      title: t('Delete this payment?'),
      message: t('{amount} on {date} will be removed from your records.', {
        amount: money(payment.amount, payment.currencyId),
        date: f.date(payment.paymentDate),
      }),
      confirmText: t('Delete payment'),
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await api('payments.delete', payment.id);
      toast.success(t('Payment deleted'));
      onClose();
    } catch (err) {
      toast.error(t('Could not delete'), errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      icon={isIn ? ArrowDownLeft : ArrowUpRight}
      iconTone={isIn ? 'success' : 'danger'}
      title={payment ? t('Edit income / expense') : t('Other income or expense')}
      description={t('Money that is not a sale or a material order, for example rent, salaries or a refund.')}
      footer={
        <>
          {payment && (
            <Button variant="ghost" icon={Trash2} className="text-rose-600 hover:bg-rose-50" loading={deleting} onClick={() => void remove()}>
              {t('Delete')}
            </Button>
          )}
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t('Save')}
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
        {!payment && (
          <SegmentedControl<Direction>
            value={form.direction}
            onChange={(direction) => set({ direction, category: '' })}
            options={[
              { value: 'out', label: t('Money out (expense)'), icon: ArrowUpRight },
              { value: 'in', label: t('Money in (income)'), icon: ArrowDownLeft },
            ]}
          />
        )}
        {/* The amount shares its box with the currency list, so it gets the wider column. */}
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4">
          <Field label={t('Amount')} required error={errors.amount ?? errors.currencyId}>
            <MoneyCurrencyInput
              value={form.amount}
              onChange={(amount) => set({ amount })}
              currencyId={form.currencyId}
              onCurrencyChange={(currencyId) => set({ currencyId })}
              invalid={!!errors.amount}
              autoFocus
            />
          </Field>
          <Field label={t('Date')} required error={errors.paymentDate}>
            <Input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
        </div>
        <RateField
          currencyId={form.currencyId}
          rate={rate}
          onChange={(value) => {
            setRate(value);
            setRateTouched(true);
          }}
          error={errors.rate}
          amount={parseMoney(form.amount)}
        />
        <Field label={t('Category')} error={errors.category} hint={t('Pick from the list or type your own')}>
          <Input list="im-tx-categories" value={form.category} onChange={(e) => set({ category: e.target.value })} invalid={!!errors.category} />
          <Suggestions id="im-tx-categories" values={(isIn ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => t(c))} />
        </Field>
        <Field label={t('Payment method')} error={errors.method}>
          <PaymentMethodPicker value={form.method} onChange={(method) => set({ method })} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('For which service?')} hint={t("Optional: counts in that service's profit")} error={errors.serviceId}>
            <Select value={form.serviceId ?? ''} onChange={(e) => set({ serviceId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t('Whole business')}</option>
              {(services ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={isIn ? t('Received from') : t('Paid to')} hint={t('Optional')} error={errors.contactId}>
            <ContactPicker role={isIn ? 'buyer' : 'seller'} value={form.contactId} onChange={(contactId) => set({ contactId })} placeholder={t('Search contact…')} />
          </Field>
        </div>
        <Field label={t('Note')} error={errors.note}>
          <Input value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('e.g. Rent for November')} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
