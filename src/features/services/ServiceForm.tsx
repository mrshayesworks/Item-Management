import { SERVICE_TYPES, type ServiceType } from '@shared/constants';
import { centsToInput, convertAmount, lineTotal, parseMoney, parseQty } from '@shared/money';
import type { ServiceDetail } from '@shared/types';
import { LayoutGrid, Plus, Trash2, UtensilsCrossed, Wrench } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { ChoiceCards, Field, Input, QtyInput, Switch, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { MaterialPicker } from '../materials/MaterialPicker';
import { MoneyCurrencyInput } from '../shared/currency';
import { FormError, SimilarNames, useSubmit } from '../shared/forms';
import { useMaterialOptions } from '../shared/pickers';

interface Line {
  key: number;
  materialId: number | null;
  quantity: string;
}

interface State {
  name: string;
  type: ServiceType;
  category: string;
  unit: string;
  defaultPrice: string;
  /** The currency of the price (and of new sales); null until the user chooses one in a new service. */
  currencyId: number | null;
  description: string;
  isActive: boolean;
  lines: Line[];
}

let seq = 1;
const blank = (): State => ({
  name: '',
  type: 'normal',
  category: '',
  unit: '',
  defaultPrice: '',
  currencyId: null,
  description: '',
  isActive: true,
  lines: [],
});

export function ServiceForm({
  open,
  onClose,
  serviceId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  serviceId?: number | null;
  onSaved?: (id: number) => void;
}) {
  const money = useMoney();
  const { defaultId, format, rate: currencyRate } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const [form, setForm] = useState<State>(blank());
  const [existing, setExisting] = useState<ServiceDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();
  const { data: materials } = useMaterialOptions();

  useEffect(() => {
    if (!open) return;
    reset();
    if (serviceId) {
      setLoading(true);
      api('services.get', serviceId)
        .then((s) => {
          const st: State = {
            name: s.name,
            type: s.type,
            category: s.category ?? '',
            unit: s.unit ?? '',
            defaultPrice: s.defaultPrice ? centsToInput(s.defaultPrice, format(s.currencyId).currencyDecimals) : '',
            currencyId: s.currencyId,
            description: s.description ?? '',
            isActive: s.isActive,
            lines: s.materials.map((m) => ({ key: seq++, materialId: m.materialId, quantity: String(m.quantity) })),
          };
          setExisting(s);
          setForm(st);
          initial.current = st;
        })
        .finally(() => setLoading(false));
    } else {
      const st = blank();
      setExisting(null);
      setForm(st);
      initial.current = st;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, serviceId]);

  const set = (patch: Partial<State>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current);
  const typeLocked = !!existing && existing.salesCount > 0;

  // The materials of the lines that have a price, with the currency of that price.
  const priced = useMemo(
    () =>
      form.lines.flatMap((l) => {
        const m = materials?.find((x) => x.id === l.materialId);
        return m && m.currentPrice !== null && m.currencyId ? [{ line: l, price: m.currentPrice, currencyId: m.currencyId }] : [];
      }),
    [form.lines, materials],
  );
  // A new service is priced in the currency of its materials when they are all bought in one currency, until the user
  // chooses a currency or types a price; otherwise in the default currency.
  const materialsCurrency = useMemo(() => {
    const ids = new Set(priced.map((p) => p.currencyId));
    return form.type === 'normal' && ids.size === 1 ? Array.from(ids)[0] : null;
  }, [priced, form.type]);
  const currencyId = form.currencyId ?? materialsCurrency ?? defaultId;

  // The materials' cost of one unit in the currency of the price: materials bought in another currency are
  // converted at today's rates (unknown while a rate is not set).
  const cost = useMemo(() => {
    const priceRate = currencyRate(currencyId);
    let total: number | null = 0;
    for (const p of priced) {
      const amount = lineTotal(parseQty(p.line.quantity) ?? 0, p.price);
      if (p.currencyId === currencyId) {
        if (total !== null) total += amount;
        continue;
      }
      const rate = currencyRate(p.currencyId);
      total = total !== null && rate && priceRate ? total + convertAmount(amount, rate, priceRate) : null;
    }
    return total;
  }, [priced, currencyId, currencyRate]);
  const converted = priced.some((p) => p.currencyId !== currencyId);
  const price = parseMoney(form.defaultPrice) ?? 0;

  const save = async () => {
    const input = {
      name: form.name,
      type: form.type,
      category: form.category || null,
      unit: form.unit || null,
      defaultPrice: parseMoney(form.defaultPrice) ?? 0,
      currencyId,
      description: form.description || null,
      isActive: form.isActive,
      materials:
        form.type === 'normal'
          ? form.lines.filter((l) => l.materialId).map((l) => ({ materialId: l.materialId as number, quantity: parseQty(l.quantity) ?? (undefined as unknown as number) }))
          : [],
    };
    const saved = await submit(
      () => (serviceId ? api('services.update', { id: serviceId, input }) : api('services.create', input)),
      serviceId ? t('Service updated') : t('Service added'),
    );
    if (saved) {
      onSaved?.(saved.id);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      size="lg"
      icon={LayoutGrid}
      title={serviceId ? t('Edit service: {name}', { name: existing?.name ?? '' }) : t('New service')}
      description={t('A service or product you sell. Choose “Restaurant” for food sold without tracking each customer.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} disabled={loading} onClick={() => void save()}>
            {serviceId ? t('Save changes') : t('Add service')}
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
          <Field label={t('Type of service')} error={errors.type} hint={typeLocked ? t('The type cannot be changed because this service already has sales.') : undefined}>
            <ChoiceCards<ServiceType>
              value={form.type}
              onChange={(type) => set({ type })}
              disabled={typeLocked}
              options={SERVICE_TYPES.map((st) => ({
                value: st.value,
                title: t(st.label),
                description: t(st.description),
                icon: st.value === 'restaurant' ? UtensilsCrossed : Wrench,
              }))}
            />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('Service name')} required error={errors.name} className="col-span-2">
              <Input
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                invalid={!!errors.name}
                placeholder={form.type === 'restaurant' ? t('e.g. Café & Restaurant') : t('e.g. Catering for events')}
              />
              <SimilarNames kind="services" name={form.name} excludeId={serviceId ?? undefined} />
            </Field>
            <Field label={t('Category')} hint={t('Optional')} error={errors.category}>
              <Input value={form.category} onChange={(e) => set({ category: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-4">
            {/* The price and its currency, which is also the currency of new sales of the service. */}
            <Field
              label={t('Usual price')}
              hint={form.type === 'restaurant' ? t('Optional for restaurants') : t('Filled in when you record a sale')}
              error={errors.defaultPrice ?? errors.currencyId}
              className="col-span-2"
            >
              <MoneyCurrencyInput
                value={form.defaultPrice}
                // A typed price keeps the currency it was typed in: adding materials bought in another currency later
                // must not change the currency under the number.
                onChange={(defaultPrice) => set({ defaultPrice, currencyId: form.currencyId ?? (defaultPrice.trim() ? currencyId : null) })}
                currencyId={currencyId}
                onCurrencyChange={(id) => set({ currencyId: id })}
                invalid={!!errors.defaultPrice}
              />
            </Field>
            <Field label={t('Sold per')} hint={t('e.g. job, hour, person, cake')} error={errors.unit}>
              <Input value={form.unit} onChange={(e) => set({ unit: e.target.value })} placeholder={form.type === 'restaurant' ? t('day') : t('job')} />
            </Field>
          </div>
          <Field label={t('Description')} hint={t('Optional')} error={errors.description}>
            <Textarea rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>

          {form.type === 'normal' ? (
            <div className="rounded-2xl border border-slate-200">
              <div className="border-b border-slate-100 px-4 py-3">
                <div className="font-medium text-slate-800">{t('Usual materials for one {unit}', { unit: form.unit || t('unit') })}</div>
                <div className="text-xs text-slate-500">
                  {t('Optional. When you record a sale, these are filled in and multiplied by the quantity. You can still change them per sale.')}
                </div>
              </div>
              <div className="space-y-2 p-3">
                {form.lines.map((l, i) => {
                  const m = materials?.find((x) => x.id === l.materialId);
                  return (
                    <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_8rem_7rem_2.25rem] items-start gap-2">
                      <div>
                        <MaterialPicker
                          value={l.materialId}
                          onChange={(materialId) => set({ lines: form.lines.map((x) => (x.key === l.key ? { ...x, materialId } : x)) })}
                          invalid={!!errors[`materials.${i}.materialId`]}
                          exclude={form.lines.filter((x) => x.key !== l.key).map((x) => x.materialId as number)}
                        />
                        {errors[`materials.${i}.materialId`] && <p className="mt-1 text-xs text-rose-600">{errors[`materials.${i}.materialId`]}</p>}
                      </div>
                      <QtyInput
                        value={l.quantity}
                        unit={m?.unit}
                        onChange={(quantity) => set({ lines: form.lines.map((x) => (x.key === l.key ? { ...x, quantity } : x)) })}
                        invalid={!!errors[`materials.${i}.quantity`]}
                      />
                      <div className="flex h-10 items-center justify-end text-sm tabular-nums text-slate-600">
                        {m?.currentPrice ? money(lineTotal(parseQty(l.quantity) ?? 0, m.currentPrice), m.currencyId) : '—'}
                      </div>
                      <IconButton icon={Trash2} label={t('Remove')} tone="danger" onClick={() => set({ lines: form.lines.filter((x) => x.key !== l.key) })} />
                    </div>
                  );
                })}
                <Button size="sm" variant="soft" icon={Plus} onClick={() => set({ lines: [...form.lines, { key: seq++, materialId: null, quantity: '1' }] })}>
                  {t('Add material')}
                </Button>
              </div>
              {form.lines.length > 0 && (
                <div className="rounded-b-2xl border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  {t("Estimated material cost per {unit} at today's prices:", { unit: form.unit || t('unit') })}{' '}
                  <b className="text-slate-900">{cost === null ? '—' : money(cost, currencyId)}</b>
                  {price > 0 && cost !== null && (
                    <>
                      {' '}
                      · {t('estimated profit')}{' '}
                      <b className={price - cost < 0 ? 'text-rose-700' : 'text-emerald-700'}>{money(price - cost, currencyId)}</b> (
                      {f.pct((price - cost) / price, 0)})
                    </>
                  )}
                  {converted && <div className="mt-0.5 text-xs text-slate-500">{t('Converted at today’s exchange rates.')}</div>}
                </div>
              )}
            </div>
          ) : (
            <Hint icon={UtensilsCrossed}>
              {t(
                'Restaurant sales are recorded without buyer and without materials per dish. Link your food purchases to this service and, if you like, count your stock at the end of each week or month. Analysis → Restaurant then shows your food cost and profit by day, week and month.',
              )}
            </Hint>
          )}

          {serviceId && (
            <Switch
              checked={form.isActive}
              onChange={(isActive) => set({ isActive })}
              label={t('Still offered')}
              description={t('Turn off to hide this service when recording new sales. Its history is kept.')}
            />
          )}
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
