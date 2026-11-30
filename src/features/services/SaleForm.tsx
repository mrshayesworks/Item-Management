import { isValidDate, todayLocal } from '@shared/dates';
import { centsToInput, lineTotal, parseMoney, parseQty, roundQty } from '@shared/money';
import type { SaleDetail, ServiceMaterial } from '@shared/types';
import { ChevronDown, ChevronUp, Info, Plus, ReceiptText, RotateCcw, Trash2, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { Field, Input, MoneyInput, QtyInput, Suggestions, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useMoney, useSettings } from '@/lib/settings';
import { MaterialPicker } from '../materials/MaterialPicker';
import { FormError, PaymentFields, amountPaidNow, initialPayment, useSubmit, type PaymentState } from '../shared/forms';
import { ContactPicker, ServicePicker, useMaterialOptions, useServiceOptions } from '../shared/pickers';

interface Line {
  key: number;
  materialId: number | null;
  quantity: string;
  unitCost: string;
  costTouched: boolean;
}

interface SaleFormState {
  serviceId: number | null;
  saleDate: string;
  buyerId: number | null;
  sellerId: number | null;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  pay: PaymentState;
  reference: string;
  notes: string;
  /** null = use the service's default materials (scaled by quantity). */
  lines: Line[] | null;
}

export interface SaleDefaults {
  serviceId?: number;
  buyerId?: number;
}

let lineSeq = 1;

function blank(defaults?: SaleDefaults): SaleFormState {
  return {
    serviceId: defaults?.serviceId ?? null,
    saleDate: todayLocal(),
    buyerId: defaults?.buyerId ?? null,
    sellerId: null,
    description: '',
    quantity: '1',
    unitPrice: '',
    discount: '',
    pay: initialPayment(),
    reference: '',
    notes: '',
    lines: null,
  };
}

function fromSale(s: SaleDetail, decimals: number): SaleFormState {
  return {
    serviceId: s.serviceId,
    saleDate: s.saleDate,
    buyerId: s.buyerId,
    sellerId: s.sellerId,
    description: s.description ?? '',
    quantity: String(s.quantity),
    unitPrice: centsToInput(s.unitPrice, decimals),
    discount: s.discount ? centsToInput(s.discount, decimals) : '',
    pay: { ...initialPayment(s.paymentMethod), mode: 'full' },
    reference: s.reference ?? '',
    notes: s.notes ?? '',
    lines: s.materials.map((m) => ({
      key: lineSeq++,
      materialId: m.materialId,
      quantity: String(m.quantity),
      unitCost: centsToInput(m.unitCost, 2),
      costTouched: true,
    })),
  };
}

export function SaleForm({
  open,
  onClose,
  saleId,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  saleId?: number | null;
  defaults?: SaleDefaults;
}) {
  const { settings } = useSettings();
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const [form, setForm] = useState<SaleFormState>(blank());
  const [loadedSale, setLoadedSale] = useState<SaleDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [recipe, setRecipe] = useState<ServiceMaterial[]>([]);
  const [prices, setPrices] = useState<Record<number, number | null>>({});
  const [showMore, setShowMore] = useState(false);
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const { data: services } = useServiceOptions();
  const { data: materialOptions } = useMaterialOptions();

  const service = useMemo(() => services?.find((s) => s.id === form.serviceId) ?? null, [services, form.serviceId]);
  const isRestaurant = service?.type === 'restaurant';
  const isEdit = !!saleId;

  // Open: start a new sale, or load the one being edited.
  useEffect(() => {
    if (!open) return;
    reset();
    setShowMore(false);
    setRecipe([]);
    setPrices({});
    if (saleId) {
      setLoading(true);
      api('sales.get', saleId)
        .then((s) => {
          const st = fromSale(s, settings.currencyDecimals);
          setLoadedSale(s);
          setForm(st);
          initial.current = st;
          setShowMore(!!(s.sellerId || s.reference || s.notes));
        })
        .finally(() => setLoading(false));
    } else {
      const st = blank(defaults);
      setLoadedSale(null);
      setForm(st);
      initial.current = st;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saleId]);

  // When a new sale starts with a service already chosen, apply its defaults once the list is loaded.
  const appliedDefault = useRef(false);
  useEffect(() => {
    if (!open) {
      appliedDefault.current = false;
      return;
    }
    if (!isEdit && defaults?.serviceId && services && !appliedDefault.current) {
      appliedDefault.current = true;
      void chooseService(defaults.serviceId, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, services]);

  const set = (patch: Partial<SaleFormState>) => setForm((f) => ({ ...f, ...patch }));

  async function chooseService(id: number | null, automatic = false) {
    const svc = services?.find((s) => s.id === id) ?? null;
    setForm((f) => {
      let unitPrice = f.unitPrice;
      // A new sale takes the service's usual price; when editing, the typed price is kept.
      if (!isEdit && svc) unitPrice = svc.defaultPrice > 0 ? centsToInput(svc.defaultPrice, settings.currencyDecimals) : '';
      const next = { ...f, serviceId: id, unitPrice, lines: isEdit && f.lines?.length ? f.lines : null };
      if (automatic) initial.current = next; // filled in automatically: not a change by the user
      return next;
    });
    setRecipe([]);
    if (svc?.type === 'normal' && id) {
      const detail = await api('services.get', id);
      setRecipe(detail.materials);
    }
  }

  const qty = parseQty(form.quantity) ?? 0;
  const autoLines = useMemo<Line[]>(
    () =>
      recipe.map((r, i) => ({
        key: -1 - i,
        materialId: r.materialId,
        quantity: String(roundQty(r.quantity * qty)),
        unitCost: '',
        costTouched: false,
      })),
    [recipe, qty],
  );
  const lines = isRestaurant ? [] : form.lines ?? autoLines;

  // Prices of the materials on the sale date ("the price follows the date").
  const materialIds = useMemo(() => Array.from(new Set(lines.map((l) => l.materialId).filter((x): x is number => !!x))), [lines]);
  const idsKey = materialIds.join(',');
  useEffect(() => {
    if (!open || !materialIds.length || !isValidDate(form.saleDate)) return undefined;
    let cancelled = false;
    api('materials.pricesAt', { materialIds, date: form.saleDate }).then((p) => {
      if (!cancelled) setPrices(p);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, form.saleDate, open]);

  const costOf = (l: Line) => (l.costTouched ? parseMoney(l.unitCost) ?? 0 : l.materialId ? prices[l.materialId] ?? 0 : 0);
  const unitPrice = parseMoney(form.unitPrice) ?? 0;
  const discount = parseMoney(form.discount) ?? 0;
  const total = Math.max(0, lineTotal(qty, unitPrice) - discount);
  const materialCost = lines.reduce((sum, l) => sum + lineTotal(parseQty(l.quantity) ?? 0, costOf(l)), 0);
  const profit = total - materialCost;

  const { data: hints } = useQuery(
    () => (open && form.serviceId ? api('sales.descriptions', form.serviceId) : Promise.resolve([])),
    [open, form.serviceId],
  );

  // Editing any material line switches from "automatic" to the user's own list.
  const editLines = (fn: (current: Line[]) => Line[]) =>
    setForm((f) => ({ ...f, lines: fn((f.lines ?? autoLines).map((l) => (l.key < 0 ? { ...l, key: lineSeq++ } : l))) }));
  const updateLine = (key: number, patch: Partial<Line>) => editLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current);
  const unit = service?.unit || '';

  const save = async () => {
    const input = {
      serviceId: form.serviceId as number,
      saleDate: form.saleDate,
      buyerId: form.buyerId,
      sellerId: form.sellerId,
      description: form.description || null,
      quantity: parseQty(form.quantity) ?? (undefined as unknown as number),
      unitPrice: parseMoney(form.unitPrice) ?? (undefined as unknown as number),
      discount,
      paymentMethod: form.pay.method,
      amountPaid: isEdit ? undefined : amountPaidNow(form.pay, total),
      dueDate: isEdit ? loadedSale?.dueDate ?? null : form.pay.mode === 'full' ? null : form.pay.dueDate || null,
      reference: form.reference || null,
      notes: form.notes || null,
      materials: isRestaurant
        ? []
        : lines
            .filter((l) => l.materialId)
            .map((l) => ({
              materialId: l.materialId as number,
              quantity: parseQty(l.quantity) ?? (undefined as unknown as number),
              unitCost: costOf(l),
            })),
    };
    const saved = await submit(
      (force) => (saleId ? api('sales.update', { id: saleId, input: { ...input, force } }) : api('sales.create', { ...input, force })),
      saleId ? t('Sale updated') : t('Sale saved'),
    );
    if (saved) onClose();
  };

  const payLater = !isEdit && form.pay.mode !== 'full';
  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      size="lg"
      icon={isRestaurant ? UtensilsCrossed : ReceiptText}
      title={isEdit ? t('Edit sale') : t('New sale')}
      description={isRestaurant ? t('Restaurant sale — no buyer or materials needed.') : t('Record a service you sold.')}
      footer={
        <>
          <FormError message={formError} />
          <div className="mr-2 text-right text-sm text-slate-500">
            {t('Total')} <span className="ml-1 text-lg font-semibold text-slate-900">{money(total)}</span>
          </div>
          <CancelButton />
          <Button variant="primary" loading={saving} disabled={!form.serviceId || loading} onClick={() => void save()}>
            {isEdit ? t('Save changes') : t('Save sale')}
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
            <Field label={t('Service')} required error={errors.serviceId} className="col-span-2">
              <ServicePicker value={form.serviceId} onChange={(id) => void chooseService(id)} invalid={!!errors.serviceId} />
            </Field>
            <Field label={t('Date')} required error={errors.saleDate}>
              <Input type="date" value={form.saleDate} onChange={(e) => set({ saleDate: e.target.value })} invalid={!!errors.saleDate} />
            </Field>
          </div>

          {!service && !isEdit && (
            <Hint icon={Info}>{t('Choose the service you sold. Its price and usual materials are filled in for you.')}</Hint>
          )}

          {service && isRestaurant && (
            <>
              <Hint icon={UtensilsCrossed}>
                {t("Tip: you can record each dish, or simply the day's total for each payment method (for example “Daily sales (cash)”).")}
              </Hint>
              <div className="grid grid-cols-3 gap-4">
                <Field label={t('What was sold')} error={errors.description} className="col-span-2" hint={t('Start typing to reuse a previous item and its price')}>
                  <Input
                    list="im-sale-hints"
                    value={form.description}
                    placeholder={t('e.g. Daily sales (cash), Pizza, Coffee')}
                    onChange={(e) => {
                      const description = e.target.value;
                      const hint = hints?.find((h) => h.description.toLowerCase() === description.trim().toLowerCase());
                      set(hint ? { description, unitPrice: centsToInput(hint.unitPrice, settings.currencyDecimals) } : { description });
                    }}
                  />
                  <Suggestions id="im-sale-hints" values={(hints ?? []).map((h) => h.description)} />
                </Field>
                <Field label={t('Quantity')} required error={errors.quantity}>
                  <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} invalid={!!errors.quantity} />
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <Field label={qty === 1 ? t('Amount') : t('Price each')} required error={errors.unitPrice}>
                  <MoneyInput value={form.unitPrice} onChange={(unitPrice) => set({ unitPrice })} invalid={!!errors.unitPrice} />
                </Field>
                <Field label={t('Discount')} hint={t('Optional')} error={errors.discount}>
                  <MoneyInput value={form.discount} onChange={(d) => set({ discount: d })} invalid={!!errors.discount} />
                </Field>
              </div>
            </>
          )}

          {service && !isRestaurant && (
            <>
              <Field
                label={t('Buyer (customer)')}
                required={payLater}
                error={errors.buyerId}
                hint={payLater ? t('Needed because the customer pays later.') : t('Who bought the service. Type a new name to add a customer.')}
              >
                <ContactPicker role="buyer" value={form.buyerId} onChange={(buyerId) => set({ buyerId })} invalid={!!errors.buyerId} />
              </Field>
              <Field label={t('Description')} error={errors.description} hint={t('Optional, e.g. event name or job details')}>
                <Input
                  list="im-sale-hints"
                  value={form.description}
                  onChange={(e) => set({ description: e.target.value })}
                />
                <Suggestions id="im-sale-hints" values={(hints ?? []).map((h) => h.description)} />
              </Field>
              <div className="grid grid-cols-3 gap-4">
                <Field label={t('Quantity')} required error={errors.quantity}>
                  <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} unit={unit} invalid={!!errors.quantity} />
                </Field>
                <Field label={t('Price per {unit}', { unit: unit || t('unit') })} required error={errors.unitPrice}>
                  <MoneyInput value={form.unitPrice} onChange={(p) => set({ unitPrice: p })} invalid={!!errors.unitPrice} />
                </Field>
                <Field label={t('Discount')} hint={t('Optional')} error={errors.discount}>
                  <MoneyInput value={form.discount} onChange={(d) => set({ discount: d })} invalid={!!errors.discount} />
                </Field>
              </div>

              <div className="rounded-2xl border border-slate-200">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                  <div>
                    <div className="font-medium text-slate-800">{t('Materials used')}</div>
                    <div className="text-xs text-slate-500">
                      {form.saleDate
                        ? t("Cost is calculated with each material's price on {date}.", { date: f.date(form.saleDate) })
                        : t("Cost is calculated with each material's price on the sale date.")}
                    </div>
                  </div>
                  {form.lines !== null && recipe.length > 0 && (
                    <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => set({ lines: null })}>
                      {t('Use service defaults')}
                    </Button>
                  )}
                  {form.lines !== null && recipe.length === 0 && form.serviceId && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      onClick={async () => {
                        const detail = await api('services.get', form.serviceId as number);
                        setRecipe(detail.materials);
                        set({ lines: null });
                      }}
                    >
                      {t('Use service defaults')}
                    </Button>
                  )}
                </div>
                <div className="space-y-2 p-3">
                  {lines.length === 0 && (
                    <p className="px-1 py-2 text-sm text-slate-500">{t('No materials. Add the materials used for this sale to know its real profit.')}</p>
                  )}
                  {lines.map((l, i) => {
                    const opt = materialOptions?.find((m) => m.id === l.materialId);
                    const lineCost = lineTotal(parseQty(l.quantity) ?? 0, costOf(l));
                    return (
                      <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_7.5rem_8.5rem_6.5rem_2.25rem] items-start gap-2">
                        <div>
                          <MaterialPicker
                            value={l.materialId}
                            onChange={(materialId) => updateLine(l.key, { materialId, costTouched: false })}
                            invalid={!!errors[`materials.${i}.materialId`]}
                            exclude={lines.filter((x) => x.key !== l.key).map((x) => x.materialId as number)}
                          />
                          {errors[`materials.${i}.materialId`] && (
                            <p className="mt-1 text-xs text-rose-600">{errors[`materials.${i}.materialId`]}</p>
                          )}
                        </div>
                        <QtyInput
                          value={l.quantity}
                          unit={opt?.unit}
                          onChange={(quantity) => updateLine(l.key, { quantity })}
                          invalid={!!errors[`materials.${i}.quantity`]}
                          aria-label={t('Quantity used')}
                        />
                        <MoneyInput
                          value={l.costTouched ? l.unitCost : centsToInput(costOf(l), 2)}
                          onChange={(unitCost) => updateLine(l.key, { unitCost, costTouched: true })}
                          title={t('Cost per unit on the sale date (you can change it)')}
                          aria-label={t('Cost per unit')}
                        />
                        <div className="flex h-10 items-center justify-end text-sm font-medium tabular-nums text-slate-700">{money(lineCost)}</div>
                        <IconButton icon={Trash2} label={t('Remove material')} tone="danger" onClick={() => editLines((ls) => ls.filter((x) => x.key !== l.key))} />
                      </div>
                    );
                  })}
                  <Button
                    size="sm"
                    variant="soft"
                    icon={Plus}
                    onClick={() => editLines((ls) => [...ls, { key: lineSeq++, materialId: null, quantity: '1', unitCost: '', costTouched: false }])}
                  >
                    {t('Add material')}
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
                  <div>
                    <div className="text-slate-500">{t('Sale total')}</div>
                    <div className="font-semibold text-slate-900">{money(total)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">{t('Material cost')}</div>
                    <div className="font-semibold text-slate-900">{money(materialCost)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">{t('Profit')}</div>
                    <div className={cn('font-semibold', profit < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                      {money(profit)}
                      {total > 0 && <span className="ml-1 font-normal text-slate-500">({Math.round((profit / total) * 100)}%)</span>}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {service && !isEdit && (
            <div className="rounded-2xl border border-slate-200 p-4">
              <div className="mb-3 font-medium text-slate-800">{t('Payment')}</div>
              <PaymentFields
                value={form.pay}
                onChange={(pay) => set({ pay })}
                total={total}
                direction="in"
                errors={{ method: errors.paymentMethod, amount: errors.amountPaid, dueDate: errors.dueDate }}
              />
            </div>
          )}
          {isEdit && loadedSale && (
            <Hint icon={Info}>
              {t('Received so far: {paid} of {total}. Payments are added or removed in the sale details (click the sale in the list).', {
                paid: money(loadedSale.paid),
                total: money(loadedSale.total),
              })}
            </Hint>
          )}

          {service && (
            <div>
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-800"
              >
                {showMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />} {t('More details (provider, receipt no., notes)')}
              </button>
              {showMore && (
                <div className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <Field label={t('Seller / provider')} hint={t('Optional: the staff member or partner who did the work')} error={errors.sellerId}>
                      <ContactPicker role="seller" value={form.sellerId} onChange={(sellerId) => set({ sellerId })} placeholder={t('Search…')} />
                    </Field>
                    <Field label={t('Receipt / reference no.')} hint={t('Optional')} error={errors.reference}>
                      <Input value={form.reference} onChange={(e) => set({ reference: e.target.value })} />
                    </Field>
                  </div>
                  <Field label={t('Notes')} error={errors.notes}>
                    <Textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
                  </Field>
                </div>
              )}
            </div>
          )}
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
