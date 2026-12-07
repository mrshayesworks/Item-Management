import { todayLocal } from '@shared/dates';
import { centsToInput, lineTotal, parseMoney, parseQty, toMain } from '@shared/money';
import type { MaterialOption, PurchaseDetail } from '@shared/types';
import { ChevronDown, ChevronUp, Info, PackagePlus, PencilLine, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { Field, Input, QtyInput, Select, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { MoneyCurrencyInput, RateField, useRecordRate } from '../shared/currency';
import { FormError, PaymentFields, amountPaidNow, initialPayment, useSubmit, type PaymentState } from '../shared/forms';
import { ContactPicker, useMaterialOptions, useServiceOptions } from '../shared/pickers';
import { MaterialPicker } from './MaterialPicker';

export interface PurchaseDefaults {
  materialId?: number;
  supplierId?: number;
}

interface State {
  materialId: number | null;
  supplierId: number | null;
  serviceId: number | null;
  orderDate: string;
  quantity: string;
  unitCost: string;
  /** The currency of the order: its price, total and payments. */
  currencyId: number;
  pay: PaymentState;
  reference: string;
  notes: string;
}

const blank = (currencyId: number, d?: PurchaseDefaults): State => ({
  materialId: d?.materialId ?? null,
  supplierId: d?.supplierId ?? null,
  serviceId: null,
  orderDate: todayLocal(),
  quantity: '',
  unitCost: '',
  currencyId,
  pay: initialPayment(),
  reference: '',
  notes: '',
});

export function PurchaseForm({
  open,
  onClose,
  purchaseId,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  purchaseId?: number | null;
  defaults?: PurchaseDefaults;
}) {
  const money = useMoney();
  const { defaultId, rate: currencyRate } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const [form, setForm] = useState<State>(() => blank(defaultId));
  const [loaded, setLoaded] = useState<PurchaseDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const { data: materials } = useMaterialOptions();
  const { data: services } = useServiceOptions();
  const isEdit = !!purchaseId;

  useEffect(() => {
    if (!open) return;
    reset();
    setShowMore(false);
    if (purchaseId) {
      setLoading(true);
      api('purchases.get', purchaseId)
        .then((p) => {
          const st: State = {
            materialId: p.materialId,
            supplierId: p.supplierId,
            serviceId: p.serviceId,
            orderDate: p.orderDate,
            quantity: String(p.quantity),
            unitCost: centsToInput(p.unitCost, 2),
            currencyId: p.currencyId,
            pay: { ...initialPayment(p.paymentMethod), mode: 'full' },
            reference: p.reference ?? '',
            notes: p.notes ?? '',
          };
          setLoaded(p);
          setForm(st);
          initial.current = st;
          setShowMore(!!(p.reference || p.notes));
        })
        .finally(() => setLoading(false));
    } else {
      const st = blank(defaultId, defaults);
      setLoaded(null);
      setForm(st);
      initial.current = st;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, purchaseId]);

  const material = useMemo(() => materials?.find((m) => m.id === form.materialId) ?? null, [materials, form.materialId]);
  // The exchange rate of an order in another currency than the main one: the currency's rate for a new order; an
  // edited order keeps its own rate while its currency stays the same.
  const { isMain, rate, setRate } = useRecordRate(
    form.currencyId,
    loaded ? { currencyId: loaded.currencyId, rate: loaded.rate } : null,
    `${open}:${purchaseId ?? 'new'}`,
  );

  // The price of a new order starts at the material's current price, in the currency of that price.
  const lastPriceFields = (m: MaterialOption): Partial<State> =>
    m.currentPrice !== null
      ? { unitCost: centsToInput(m.currentPrice, 2), currencyId: m.currencyId ?? defaultId }
      : {};

  // A new order with a material chosen in advance: fill in its usual seller, service and price.
  const appliedDefault = useRef(false);
  useEffect(() => {
    if (!open) {
      appliedDefault.current = false;
      return;
    }
    if (!isEdit && material && !appliedDefault.current && defaults?.materialId === material.id) {
      appliedDefault.current = true;
      setForm((f) => {
        const next = {
          ...f,
          supplierId: f.supplierId ?? material.defaultSupplierId,
          serviceId: material.defaultServiceId,
          ...lastPriceFields(material),
        };
        initial.current = next; // filled in automatically: not a change by the user
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEdit, material, defaults]);

  const set = (patch: Partial<State>) => setForm((f) => ({ ...f, ...patch }));
  const chooseMaterial = (id: number | null) => {
    const m = materials?.find((x) => x.id === id) ?? null;
    setForm((f) => ({
      ...f,
      materialId: id,
      ...(m && !isEdit
        ? {
            supplierId: m.defaultSupplierId ?? f.supplierId,
            serviceId: m.defaultServiceId,
            ...lastPriceFields(m),
          }
        : {}),
    }));
  };

  const qty = parseQty(form.quantity);
  const cost = parseMoney(form.unitCost);
  const total = qty !== null && cost !== null ? lineTotal(qty, cost) : 0;
  // Compared with the last price only when both are in the same currency.
  const lastPrice = isEdit || material?.currencyId !== form.currencyId ? null : material?.currentPrice ?? null;
  const change = lastPrice && cost !== null && cost !== lastPrice ? (cost - lastPrice) / lastPrice : null;
  // The total in the main currency, at the rate of the order (unknown while the rate box is empty).
  const totalInMain = isMain ? null : toMain(total, rate);
  const startRate = loaded && loaded.currencyId === form.currencyId && loaded.rate ? loaded.rate : currencyRate(form.currencyId);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current) || (!isMain && rate !== startRate);
  const payLater = !isEdit && form.pay.mode !== 'full';

  const save = async () => {
    const input = {
      materialId: form.materialId as number,
      supplierId: form.supplierId,
      serviceId: form.serviceId,
      orderDate: form.orderDate,
      quantity: qty ?? (undefined as unknown as number),
      unitCost: cost ?? (undefined as unknown as number),
      currencyId: form.currencyId,
      // No rate for the main currency; an empty rate box lets the server ask for it.
      rate: isMain ? undefined : rate ?? 0,
      paymentMethod: form.pay.method,
      amountPaid: isEdit ? undefined : amountPaidNow(form.pay, total),
      dueDate: isEdit ? loaded?.dueDate ?? null : form.pay.mode === 'full' ? null : form.pay.dueDate || null,
      reference: form.reference || null,
      notes: form.notes || null,
    };
    const saved = await submit(
      (force) =>
        purchaseId ? api('purchases.update', { id: purchaseId, input: { ...input, force } }) : api('purchases.create', { ...input, force }),
      purchaseId ? t('Order updated') : t('Order saved'),
    );
    if (saved) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      size="lg"
      icon={isEdit ? PencilLine : PackagePlus}
      title={isEdit ? t('Edit material order') : t('New material order')}
      description={t('Record materials you bought: how much, at what price, from whom, and how it was paid.')}
      footer={
        <>
          <FormError message={formError} />
          <div className="mr-2 text-right text-sm text-slate-500">
            {t('Total')} <span className="ml-1 text-lg font-semibold text-slate-900">{money(total, form.currencyId)}</span>
            {!isMain && <div className="text-xs text-slate-400">≈ {totalInMain === null ? '—' : money(totalInMain, defaultId)}</div>}
          </div>
          <CancelButton />
          <Button variant="primary" loading={saving} disabled={loading} onClick={() => void save()}>
            {isEdit ? t('Save changes') : t('Save order')}
          </Button>
        </>
      }
    >
      {loading ? (
        <LoadingBlock />
      ) : (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('Material')} required error={errors.materialId} className="col-span-2" hint={t('Type a new name to register a new material')}>
              <MaterialPicker value={form.materialId} onChange={chooseMaterial} invalid={!!errors.materialId} />
            </Field>
            <Field label={t('Order date')} required error={errors.orderDate}>
              <Input type="date" value={form.orderDate} onChange={(e) => set({ orderDate: e.target.value })} invalid={!!errors.orderDate} />
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-4">
            <Field label={t('Quantity')} required error={errors.quantity}>
              <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} unit={material?.unit} invalid={!!errors.quantity} />
            </Field>
            {/* The price and its currency, which is also the currency of the total and of the payments. */}
            <Field
              label={t('Price per {unit}', { unit: material?.unit ?? t('unit') })}
              required
              error={errors.unitCost ?? errors.currencyId}
              className="col-span-2"
            >
              <MoneyCurrencyInput
                value={form.unitCost}
                onChange={(unitCost) => set({ unitCost })}
                currencyId={form.currencyId}
                onCurrencyChange={(currencyId) => set({ currencyId })}
                invalid={!!errors.unitCost}
              />
            </Field>
            <Field label={t('Order total')} hint={isMain ? undefined : `≈ ${totalInMain === null ? '—' : money(totalInMain, defaultId)}`}>
              <div className="flex h-10 items-center rounded-xl bg-brand-50 px-3 text-lg font-semibold text-brand-900">{money(total, form.currencyId)}</div>
            </Field>
          </div>
          <RateField currencyId={form.currencyId} rate={rate} onChange={setRate} error={errors.rate} />
          {change !== null && lastPrice !== null && (
            <Hint icon={change > 0 ? TrendingUp : TrendingDown} tone={change > 0.1 ? 'warn' : 'info'}>
              {change > 0
                ? t('The price is higher than the last price ({price}) by {change}.', { price: money(lastPrice, form.currencyId), change: f.pct(Math.abs(change)) })
                : t('The price is lower than the last price ({price}) by {change}.', { price: money(lastPrice, form.currencyId), change: f.pct(Math.abs(change)) })}{' '}
              {t('The price history of this material will follow the new price from {date}.', { date: f.date(form.orderDate) })}
            </Hint>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('Seller')} required={payLater} error={errors.supplierId} hint={payLater ? t('Needed because you pay later.') : t('Type a new name to add a seller.')}>
              <ContactPicker role="seller" value={form.supplierId} onChange={(supplierId) => set({ supplierId })} invalid={!!errors.supplierId} />
            </Field>
            <Field label={t('Used for')} error={errors.serviceId} hint={t('Link food to your restaurant to analyse its food cost.')}>
              <Select value={form.serviceId ?? ''} onChange={(e) => set({ serviceId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{t('General (several services)')}</option>
                {(services ?? [])
                  .filter((s) => s.isActive || s.id === form.serviceId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.type === 'restaurant' ? ` (${t('restaurant')})` : ''}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>

          {!isEdit && (
            <div className="rounded-2xl border border-slate-200 p-4">
              <div className="mb-3 font-medium text-slate-800">{t('Payment')}</div>
              <PaymentFields
                value={form.pay}
                onChange={(pay) => set({ pay })}
                total={total}
                direction="out"
                errors={{ method: errors.paymentMethod, amount: errors.amountPaid, dueDate: errors.dueDate }}
                currencyId={form.currencyId}
              />
            </div>
          )}
          {isEdit && loaded && (
            <Hint icon={Info}>
              {/* In the currency of the order: its payments follow it when it is changed. */}
              {t('Paid so far: {paid} of {total}. Payments are added or removed in the order details.', {
                paid: money(loaded.paid, form.currencyId),
                total: money(loaded.total, form.currencyId),
              })}
            </Hint>
          )}

          <div>
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-800"
            >
              {showMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />} {t('More details (invoice no., notes)')}
            </button>
            {showMore && (
              <div className="mt-4 grid grid-cols-2 gap-4">
                <Field label={t('Invoice / reference no.')} error={errors.reference}>
                  <Input value={form.reference} onChange={(e) => set({ reference: e.target.value })} />
                </Field>
                <Field label={t('Notes')} error={errors.notes}>
                  <Textarea rows={1} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
                </Field>
              </div>
            )}
          </div>
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
