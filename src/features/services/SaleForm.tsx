import { isValidDate, todayLocal } from '@shared/dates';
import { centsToInput, lineTotal, parseMoney, parseQty, roundQty, sumByCurrency } from '@shared/money';
import type { PriceAt, RestockInput, SaleDetail, ServiceMaterial, ServiceOption } from '@shared/types';
import { AlertTriangle, ChevronDown, ChevronUp, Coins, Info, Plus, ReceiptText, RotateCcw, Trash2, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { Field, Input, MoneyInput, QtyInput, Suggestions, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { currencyLabel, useCurrencies, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { MaterialPicker } from '../materials/MaterialPicker';
import { MoneyCurrencyInput } from '../shared/currency';
import { FormError, PaymentFields, amountPaidNow, initialPayment, useSubmit, type PaymentState } from '../shared/forms';
import { ContactPicker, ServicePicker, useMaterialOptions, useServiceOptions } from '../shared/pickers';
import { RestockDialog, type ShortLine } from './RestockDialog';

interface Line {
  key: number;
  materialId: number | null;
  quantity: string;
  unitCost: string;
  costTouched: boolean;
  /**
   * The currency of a cost typed by the user. Otherwise the cost and its currency are the material's price on
   * the sale date (the currency it was bought in).
   */
  currencyId: number | null;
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
  /**
   * The currency of the sale: price, discount, total and payments are in it. A new sale takes the currency of
   * its service; it can be changed (there are no exchange rates: amounts are never converted).
   */
  currencyId: number | null;
  /** The price is the usual price of the service. */
  priceFromService: boolean;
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
    currencyId: null,
    priceFromService: false,
  };
}

/** The form filled with a saved sale. `decimals`: whether its currency shows cents. */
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
      currencyId: m.currencyId,
    })),
    currencyId: s.currencyId,
    priceFromService: false,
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
  const money = useMoney();
  const { defaultId, format, get: getCurrency } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const [form, setForm] = useState<SaleFormState>(blank());
  const [loadedSale, setLoadedSale] = useState<SaleDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [recipe, setRecipe] = useState<ServiceMaterial[]>([]);
  const [prices, setPrices] = useState<Record<number, PriceAt | null>>({});
  const [showMore, setShowMore] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const { data: services } = useServiceOptions();
  const { data: materialOptions } = useMaterialOptions();

  const service = useMemo(() => services?.find((s) => s.id === form.serviceId) ?? null, [services, form.serviceId]);
  const isRestaurant = service?.type === 'restaurant';
  const isEdit = !!saleId;
  // Price, discount, total and payments are in the currency of the sale.
  const saleCurrency = form.currencyId ?? service?.currencyId ?? defaultId;
  const decimalsOf = (currencyId: number) => format(currencyId).currencyDecimals;

  // Open: start a new sale, or load the one being edited.
  useEffect(() => {
    if (!open) return;
    reset();
    setShowMore(false);
    setRestockOpen(false);
    setRecipe([]);
    setPrices({});
    if (saleId) {
      setLoading(true);
      api('sales.get', saleId)
        .then((s) => {
          const st = fromSale(s, decimalsOf(s.currencyId));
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

  // The usual price of a service, in its own currency.
  const usualPrice = (svc: ServiceOption) => (svc.defaultPrice > 0 ? centsToInput(svc.defaultPrice, decimalsOf(svc.currencyId)) : '');

  // Choose the currency of the sale. The usual price is only used in the currency of the service: there is no
  // exchange rate to convert it.
  const applyCurrency = (id: number) =>
    setForm((f) => {
      const next = { ...f, currencyId: id };
      if (service && service.defaultPrice > 0) {
        if (id === service.currencyId) {
          if (f.priceFromService || !f.unitPrice.trim()) {
            next.unitPrice = usualPrice(service);
            next.priceFromService = true;
          }
        } else if (f.priceFromService) {
          next.unitPrice = '';
          next.priceFromService = false;
        }
      }
      return next;
    });

  async function chooseService(id: number | null, automatic = false) {
    const svc = services?.find((s) => s.id === id) ?? null;
    setForm((f) => {
      let { unitPrice, priceFromService, currencyId } = f;
      // A new sale is in the currency of its service, at its usual price; when editing, the typed price and its
      // currency are kept.
      if (!isEdit && svc) {
        currencyId = svc.currencyId;
        unitPrice = usualPrice(svc);
        priceFromService = svc.defaultPrice > 0;
      }
      const next = { ...f, serviceId: id, unitPrice, priceFromService, currencyId, lines: isEdit && f.lines?.length ? f.lines : null };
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
        currencyId: null,
      })),
    [recipe, qty],
  );
  const lines = isRestaurant ? [] : form.lines ?? autoLines;
  // The lines that are sent when saving (the main process reports errors by their position in this list).
  const sentLines = lines.filter((l) => l.materialId);
  // When editing: what the sale used before, by material (only extra use must be in stock).
  const usedBefore = useMemo(() => {
    const m = new Map<number, number>();
    for (const x of isEdit && loadedSale ? loadedSale.materials : []) m.set(x.materialId, (m.get(x.materialId) ?? 0) + x.quantity);
    return m;
  }, [isEdit, loadedSale]);
  // Same rule as when saving: what this sale may use is the stock plus what it used before.
  const stockState = (l: Line) => {
    const opt = materialOptions?.find((m) => m.id === l.materialId);
    const need = parseQty(l.quantity) ?? 0;
    const before = opt ? usedBefore.get(opt.id) ?? 0 : 0;
    const available = opt ? roundQty(opt.stockQty + before) : 0;
    const short = !!opt && roundQty(need - before) > 0 && roundQty(need - available) > 0;
    return { opt, need, available, short };
  };
  const shortLines: ShortLine[] = sentLines.flatMap((l) => {
    const { opt, need, available, short } = stockState(l);
    if (!opt || !short) return [];
    return [
      {
        materialId: opt.id,
        name: opt.name,
        unit: opt.unit,
        available,
        need,
        missing: roundQty(need - available),
        currentPrice: opt.currentPrice,
        currencyId: opt.currencyId,
        defaultSupplierId: opt.defaultSupplierId,
      },
    ];
  });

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

  const priceOf = (l: Line) => (l.materialId ? prices[l.materialId] ?? null : null);
  const costOf = (l: Line) => (l.costTouched ? parseMoney(l.unitCost) ?? 0 : priceOf(l)?.unitCost ?? 0);
  // A material's cost stays in the currency it was bought in (a material never bought: the sale's currency).
  const lineCurrency = (l: Line) => (l.costTouched ? l.currencyId : null) ?? priceOf(l)?.currencyId ?? saleCurrency;
  const unitPrice = parseMoney(form.unitPrice) ?? 0;
  const discount = parseMoney(form.discount) ?? 0;
  const total = Math.max(0, lineTotal(qty, unitPrice) - discount);
  // Only the costs in the currency of the sale are taken from its price; the others are shown apart.
  const costs = sumByCurrency(lines.map((l) => ({ currencyId: lineCurrency(l), amount: lineTotal(parseQty(l.quantity) ?? 0, costOf(l)) })));
  const materialCost = costs.find((c) => c.currencyId === saleCurrency)?.amount ?? 0;
  const otherCosts = costs.filter((c) => c.currencyId !== saleCurrency);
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

  const save = async (restock?: RestockInput[]) => {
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
      currencyId: saleCurrency,
      materials: isRestaurant
        ? []
        : sentLines.map((l) => ({
            materialId: l.materialId as number,
            quantity: parseQty(l.quantity) ?? (undefined as unknown as number),
            unitCost: costOf(l),
            // A cost that follows the price is in the price's currency (found again when saving if not loaded yet).
            currencyId: l.costTouched ? lineCurrency(l) : priceOf(l)?.currencyId ?? null,
            followPrice: !l.costTouched,
          })),
      restock,
    };
    const saved = await submit(
      (force) => (saleId ? api('sales.update', { id: saleId, input: { ...input, force } }) : api('sales.create', { ...input, force })),
      restock?.length ? t('Sale and material order saved') : saleId ? t('Sale updated') : t('Sale saved'),
      (err) => {
        // Not enough in stock: offer to record what was bought; the order is then saved with the sale.
        if (err.code === 'NOT_ENOUGH_STOCK' && !restock && shortLines.length) {
          setRestockOpen(true);
          return true;
        }
        return false;
      },
    );
    if (saved) {
      setRestockOpen(false);
      onClose();
    }
  };

  const payLater = !isEdit && form.pay.mode !== 'full';
  // The usual price of the service, when the sale is in another currency (it cannot be converted).
  const priceHint =
    service && service.defaultPrice > 0 && saleCurrency !== service.currencyId
      ? t('Usual price: {price}', { price: money(service.defaultPrice, service.currencyId) })
      : undefined;
  const priceInput = (
    <MoneyCurrencyInput
      name="unitPrice"
      value={form.unitPrice}
      onChange={(p) => set({ unitPrice: p, priceFromService: false })}
      currencyId={saleCurrency}
      onCurrencyChange={applyCurrency}
      invalid={!!errors.unitPrice}
    />
  );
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
            {t('Total')} <span className="ml-1 text-lg font-semibold text-slate-900">{money(total, saleCurrency)}</span>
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
                      // A previous item in the currency of the sale gives its price.
                      const hint = hints?.find(
                        (h) => h.description.toLowerCase() === description.trim().toLowerCase() && h.currencyId === saleCurrency,
                      );
                      set(
                        hint
                          ? { description, unitPrice: centsToInput(hint.unitPrice, decimalsOf(saleCurrency)), priceFromService: false }
                          : { description },
                      );
                    }}
                  />
                  <Suggestions id="im-sale-hints" values={(hints ?? []).map((h) => h.description)} />
                </Field>
                <Field label={t('Quantity')} required error={errors.quantity}>
                  <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} invalid={!!errors.quantity} />
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <Field
                  label={qty === 1 ? t('Amount') : t('Price each')}
                  required
                  error={errors.unitPrice ?? errors.currencyId}
                  hint={priceHint}
                  className="col-span-2"
                >
                  {priceInput}
                </Field>
                <Field label={t('Discount')} hint={t('Optional')} error={errors.discount}>
                  <MoneyInput value={form.discount} onChange={(d) => set({ discount: d })} invalid={!!errors.discount} currencyId={saleCurrency} />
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
              <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)_minmax(0,0.9fr)] gap-4">
                <Field label={t('Quantity')} required error={errors.quantity}>
                  <QtyInput value={form.quantity} onChange={(quantity) => set({ quantity })} unit={unit} invalid={!!errors.quantity} />
                </Field>
                <Field
                  label={t('Price per {unit}', { unit: unit || t('unit') })}
                  required
                  error={errors.unitPrice ?? errors.currencyId}
                  hint={priceHint}
                >
                  {priceInput}
                </Field>
                <Field label={t('Discount')} hint={t('Optional')} error={errors.discount}>
                  <MoneyInput value={form.discount} onChange={(d) => set({ discount: d })} invalid={!!errors.discount} currencyId={saleCurrency} />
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
                  {lines.map((l) => {
                    // Checked live, so the red mark goes away as soon as the quantity is corrected.
                    const { opt, need, available, short } = stockState(l);
                    const lineCost = lineTotal(need, costOf(l));
                    const costCurrency = lineCurrency(l);
                    const sent = sentLines.indexOf(l);
                    const materialError = sent >= 0 ? errors[`materials.${sent}.materialId`] : undefined;
                    const stockText = opt ? `${f.qty(available)} ${opt.unit}` : '';
                    return (
                      <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_7rem_8.5rem_8.5rem_2.25rem] items-start gap-2">
                        <div>
                          <MaterialPicker
                            value={l.materialId}
                            onChange={(materialId) => updateLine(l.key, { materialId, costTouched: false, currencyId: null })}
                            invalid={!!materialError}
                            exclude={lines.filter((x) => x.key !== l.key).map((x) => x.materialId as number)}
                          />
                          {materialError ? (
                            <p className="mt-1 text-xs text-rose-600">{materialError}</p>
                          ) : (
                            opt && (
                              <p className={cn('mt-1 flex items-center gap-1 text-xs', short ? 'font-medium text-rose-600' : 'text-slate-500')}>
                                {short && <AlertTriangle size={13} className="shrink-0" />}
                                {short ? t('Not enough in stock: {qty}', { qty: stockText }) : t('In stock: {qty}', { qty: stockText })}
                              </p>
                            )
                          )}
                        </div>
                        <QtyInput
                          value={l.quantity}
                          unit={opt?.unit}
                          onChange={(quantity) => updateLine(l.key, { quantity })}
                          invalid={short}
                          aria-label={t('Quantity used')}
                        />
                        <MoneyInput
                          value={l.costTouched ? l.unitCost : centsToInput(costOf(l), 2)}
                          onChange={(unitCost) => updateLine(l.key, { unitCost, costTouched: true, currencyId: costCurrency })}
                          currencyId={costCurrency}
                          title={t('Cost per unit on the sale date, in the currency the material was bought in (you can change it)')}
                          aria-label={t('Cost per unit')}
                        />
                        <div className="flex h-10 items-center justify-end whitespace-nowrap text-sm font-medium tabular-nums text-slate-700">
                          {money(lineCost, costCurrency)}
                        </div>
                        <IconButton icon={Trash2} label={t('Remove material')} tone="danger" onClick={() => editLines((ls) => ls.filter((x) => x.key !== l.key))} />
                      </div>
                    );
                  })}
                  <Button
                    size="sm"
                    variant="soft"
                    icon={Plus}
                    onClick={() =>
                      editLines((ls) => [...ls, { key: lineSeq++, materialId: null, quantity: '1', unitCost: '', costTouched: false, currencyId: null }])
                    }
                  >
                    {t('Add material')}
                  </Button>
                </div>
                <div className="rounded-b-2xl border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <div className="text-slate-500">{t('Sale total')}</div>
                      <div className="font-semibold text-slate-900">{money(total, saleCurrency)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">{t('Material cost')}</div>
                      <div className="font-semibold text-slate-900">
                        {(materialCost !== 0 || !otherCosts.length) && <div>{money(materialCost, saleCurrency)}</div>}
                        {otherCosts.map((c) => (
                          <div key={c.currencyId}>{money(c.amount, c.currencyId)}</div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">{t('Profit')}</div>
                      <div className={cn('font-semibold', profit < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                        {money(profit, saleCurrency)}
                        {/* No margin when part of the cost is in another currency: it cannot be taken from the price. */}
                        {total > 0 && !otherCosts.length && (
                          <span className="ml-1 font-normal text-slate-500">({Math.round((profit / total) * 100)}%)</span>
                        )}
                        {otherCosts.map((c) => (
                          <div key={c.currencyId} className="text-rose-700">
                            −{money(c.amount, c.currencyId)}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  {otherCosts.length > 0 && (
                    <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
                      <Coins size={14} className="mt-px shrink-0" />
                      {t('Materials bought in another currency are not taken from the price: there is no exchange rate.')}
                    </p>
                  )}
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
                currencyId={saleCurrency}
              />
            </div>
          )}
          {isEdit && loadedSale && (
            <Hint icon={Info}>
              {t('Received so far: {paid} of {total}. Payments are added or removed in the sale details (click the sale in the list).', {
                paid: money(loadedSale.paid, loadedSale.currencyId),
                total: money(loadedSale.total, loadedSale.currencyId),
              })}
            </Hint>
          )}
          {isEdit && loadedSale && loadedSale.payments.length > 0 && saleCurrency !== loadedSale.currencyId && (
            <Hint icon={Coins} tone="warn">
              {t('The payments of this sale will be in {currency} too: {amount}.', {
                currency: currencyLabel(getCurrency(saleCurrency)),
                amount: money(loadedSale.paid, saleCurrency),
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
      {/* Opens on top of this dialog (it is rendered at the page level). */}
      <RestockDialog
        open={open && restockOpen}
        lines={shortLines}
        saleDate={form.saleDate}
        saving={saving}
        errors={errors}
        formError={formError}
        onClose={() => {
          setRestockOpen(false);
          reset();
        }}
        onSave={(restock) => void save(restock)}
      />
    </Modal>
  );
}
