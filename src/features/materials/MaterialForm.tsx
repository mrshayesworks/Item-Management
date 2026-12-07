import { DEFAULT_MATERIAL_CATEGORIES, DEFAULT_UNITS } from '@shared/constants';
import { todayLocal } from '@shared/dates';
import { lineTotal, parseMoney, parseQty, toMain } from '@shared/money';
import type { Material, MaterialListItem } from '@shared/types';
import { PackagePlus, PencilLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input, QtyInput, Select, Suggestions, Switch, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { MoneyCurrencyInput, RateField, useRecordRate } from '../shared/currency';
import { FormError, PaymentFields, SimilarNames, amountPaidNow, initialPayment, useSubmit, type PaymentState } from '../shared/forms';
import { ContactPicker } from '../shared/pickers';

interface MaterialFormProps {
  open: boolean;
  onClose: () => void;
  material?: Material | MaterialListItem | null;
  initialName?: string;
  /** Show the "first order" section when registering a new material (default true). */
  allowFirstOrder?: boolean;
  onSaved?: (material: Material) => void;
}

interface FormState {
  name: string;
  unit: string;
  category: string;
  supplierId: number | null;
  serviceId: number | null;
  notes: string;
  buyNow: boolean;
  orderDate: string;
  quantity: string;
  unitCost: string;
  /** The currency of the first order: its price, total and payment. */
  currencyId: number;
  reference: string;
  pay: PaymentState;
}

const blank = (currencyId: number, name = ''): FormState => ({
  name,
  unit: 'kg',
  category: '',
  supplierId: null,
  serviceId: null,
  notes: '',
  buyNow: false,
  orderDate: todayLocal(),
  quantity: '',
  unitCost: '',
  currencyId,
  reference: '',
  pay: initialPayment(),
});

const undef = (v: number | null) => (v === null ? (undefined as unknown as number) : v);

export function MaterialForm({ open, onClose, material, initialName, allowFirstOrder = true, onSaved }: MaterialFormProps) {
  const { defaultId, rate: currencyRate } = useCurrencies();
  const [form, setForm] = useState<FormState>(() => blank(defaultId));
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const money = useMoney();
  const t = useT();
  const { data: categories } = useQuery(() => (open ? api('materials.categories') : Promise.resolve([])), [open]);
  const { data: units } = useQuery(() => (open ? api('materials.units') : Promise.resolve([])), [open]);
  const { data: services } = useQuery(() => (open ? api('services.options') : Promise.resolve([])), [open]);

  useEffect(() => {
    if (!open) return;
    const start = material
      ? {
          ...blank(defaultId),
          name: material.name,
          unit: material.unit,
          category: material.category ?? '',
          supplierId: material.defaultSupplierId,
          serviceId: material.defaultServiceId,
          notes: material.notes ?? '',
        }
      : blank(defaultId, initialName ?? '');
    setForm(start);
    initial.current = start;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, material, initialName]);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const showOrder = !material && allowFirstOrder;
  // The exchange rate of the first order when it is in another currency than the main one (the currency's rate).
  const { isMain, rate, setRate } = useRecordRate(form.currencyId, null, `${open}:${material?.id ?? 'new'}`);
  const dirty =
    JSON.stringify(form) !== JSON.stringify(initial.current) || (showOrder && form.buyNow && !isMain && rate !== currencyRate(form.currencyId));
  const qty = parseQty(form.quantity);
  const cost = parseMoney(form.unitCost);
  const total = qty !== null && cost !== null ? lineTotal(qty, cost) : 0;
  const totalInMain = isMain ? null : toMain(total, rate);
  const categoryList = useMemo(() => Array.from(new Set([...(categories ?? []), ...DEFAULT_MATERIAL_CATEGORIES.map((c) => t(c))])), [categories, t]);
  const unitList = useMemo(() => Array.from(new Set([...DEFAULT_UNITS, ...(units ?? [])])), [units]);

  const save = async () => {
    const fields = {
      name: form.name,
      unit: form.unit,
      category: form.category || null,
      defaultSupplierId: form.supplierId,
      defaultServiceId: form.serviceId,
      notes: form.notes || null,
    };
    const saved = await submit(
      () =>
        material
          ? api('materials.update', { id: material.id, input: fields })
          : api('materials.create', {
              ...fields,
              firstPurchase:
                showOrder && form.buyNow
                  ? {
                      supplierId: form.supplierId,
                      serviceId: form.serviceId,
                      orderDate: form.orderDate,
                      quantity: undef(qty),
                      unitCost: undef(cost),
                      currencyId: form.currencyId,
                      // No rate for the main currency; an empty rate box lets the server ask for it.
                      rate: isMain ? undefined : rate ?? 0,
                      paymentMethod: form.pay.method,
                      amountPaid: amountPaidNow(form.pay, total),
                      dueDate: form.pay.mode === 'full' ? null : form.pay.dueDate || null,
                      reference: form.reference || null,
                    }
                  : null,
            }),
      material ? t('Material updated') : t('Material registered'),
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
      dirty={dirty}
      size="lg"
      icon={material ? PencilLine : PackagePlus}
      title={material ? t('Edit material: {name}', { name: material.name }) : t('Register a material')}
      description={t('Materials are the things you buy: ingredients, parts, supplies…')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {material ? t('Save changes') : form.buyNow ? t('Register and save order') : t('Register material')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-3 gap-4">
          <Field label={t('Material name')} required error={errors.name} className="col-span-2">
            <Input value={form.name} onChange={(e) => set({ name: e.target.value })} invalid={!!errors.name} placeholder={t('e.g. Chicken breast')} />
            <SimilarNames kind="materials" name={form.name} excludeId={material?.id} />
          </Field>
          <Field label={t('Unit')} required error={errors.unit} hint={t('kg, L, pcs, box…')}>
            <Input list="im-units" value={form.unit} onChange={(e) => set({ unit: e.target.value })} invalid={!!errors.unit} />
            <Suggestions id="im-units" values={unitList} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Category')} error={errors.category} hint={t('Pick from the list or type your own')}>
            <Input list="im-categories" value={form.category} onChange={(e) => set({ category: e.target.value })} />
            <Suggestions id="im-categories" values={categoryList} />
          </Field>
          <Field label={t('Used for')} error={errors.defaultServiceId} hint={t('For food ingredients choose your restaurant, so its food cost can be analysed.')}>
            <Select value={form.serviceId ?? ''} onChange={(e) => set({ serviceId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t('General (several services)')}</option>
              {(services ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.type === 'restaurant' ? ` (${t('restaurant')})` : ''}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('Usual seller')} error={errors.defaultSupplierId} hint={t('Where you usually buy it. Contact details are kept in Contacts.')}>
          <ContactPicker role="seller" value={form.supplierId} onChange={(supplierId) => set({ supplierId })} invalid={!!errors.defaultSupplierId} />
        </Field>
        <Field label={t('Notes')} error={errors.notes}>
          <Textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>

        {showOrder && (
          <div className="rounded-2xl border border-slate-200 p-4">
            <Switch
              checked={form.buyNow}
              onChange={(buyNow) => set({ buyNow })}
              label={t('I am buying this material now')}
              description={t('Also record the first order: amount, price, seller and payment.')}
            />
            {form.buyNow && (
              <div className="mt-5 space-y-4 border-t border-slate-100 pt-5">
                <div className="grid grid-cols-4 gap-4">
                  <Field label={t('Order date')} required error={errors['fp.orderDate']}>
                    <Input type="date" value={form.orderDate} onChange={(e) => set({ orderDate: e.target.value })} />
                  </Field>
                  <Field label={t('Quantity')} required error={errors['fp.quantity']}>
                    <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} unit={form.unit} invalid={!!errors['fp.quantity']} />
                  </Field>
                  {/* The price and its currency, which is also the currency of the total and of the payment. */}
                  <Field
                    label={t('Price per {unit}', { unit: form.unit || t('unit') })}
                    required
                    error={errors['fp.unitCost'] ?? errors['fp.currencyId']}
                    className="col-span-2"
                  >
                    <MoneyCurrencyInput
                      value={form.unitCost}
                      onChange={(unitCost) => set({ unitCost })}
                      currencyId={form.currencyId}
                      onCurrencyChange={(currencyId) => set({ currencyId })}
                      invalid={!!errors['fp.unitCost']}
                    />
                  </Field>
                </div>
                <RateField currencyId={form.currencyId} rate={rate} onChange={setRate} error={errors['fp.rate']} />
                <div className="flex items-center justify-between rounded-xl bg-brand-50/70 px-4 py-3">
                  <span className="text-sm text-brand-900">{t('Order total')}</span>
                  <div className="text-right">
                    <div className="text-lg font-semibold text-brand-900">{money(total, form.currencyId)}</div>
                    {!isMain && <div className="text-xs text-slate-500">≈ {totalInMain === null ? '—' : money(totalInMain, defaultId)}</div>}
                  </div>
                </div>
                {errors['fp.supplierId'] && <p className="text-sm text-rose-600">{errors['fp.supplierId']}</p>}
                <PaymentFields
                  value={form.pay}
                  onChange={(pay) => set({ pay })}
                  total={total}
                  direction="out"
                  errors={{ method: errors['fp.paymentMethod'], amount: errors['fp.amountPaid'], dueDate: errors['fp.dueDate'] }}
                  currencyId={form.currencyId}
                />
                <Field label={t('Invoice / reference no.')} hint={t('Optional')} error={errors['fp.reference']}>
                  <Input value={form.reference} onChange={(e) => set({ reference: e.target.value })} />
                </Field>
              </div>
            )}
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
