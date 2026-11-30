import { SERVICE_TYPES, type ServiceType } from '@shared/constants';
import { centsToInput, lineTotal, parseMoney, parseQty } from '@shared/money';
import type { ServiceDetail } from '@shared/types';
import { LayoutGrid, Plus, Trash2, UtensilsCrossed, Wrench } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { ChoiceCards, Field, Input, MoneyInput, QtyInput, Switch, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { useMoney, useSettings } from '@/lib/settings';
import { MaterialPicker } from '../materials/MaterialPicker';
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
  description: string;
  isActive: boolean;
  lines: Line[];
}

let seq = 1;
const blank = (): State => ({ name: '', type: 'normal', category: '', unit: '', defaultPrice: '', description: '', isActive: true, lines: [] });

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
  const { settings } = useSettings();
  const money = useMoney();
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
            defaultPrice: s.defaultPrice ? centsToInput(s.defaultPrice, settings.currencyDecimals) : '',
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

  const unitCost = useMemo(
    () =>
      form.lines.reduce((sum, l) => {
        const m = materials?.find((x) => x.id === l.materialId);
        return sum + (m?.currentPrice ? lineTotal(parseQty(l.quantity) ?? 0, m.currentPrice) : 0);
      }, 0),
    [form.lines, materials],
  );
  const price = parseMoney(form.defaultPrice) ?? 0;

  const save = async () => {
    const input = {
      name: form.name,
      type: form.type,
      category: form.category || null,
      unit: form.unit || null,
      defaultPrice: parseMoney(form.defaultPrice) ?? 0,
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
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('Usual price')} hint={form.type === 'restaurant' ? t('Optional for restaurants') : t('Filled in when you record a sale')} error={errors.defaultPrice}>
              <MoneyInput value={form.defaultPrice} onChange={(defaultPrice) => set({ defaultPrice })} invalid={!!errors.defaultPrice} />
            </Field>
            <Field label={t('Sold per')} hint={t('e.g. job, hour, person, cake')} error={errors.unit}>
              <Input value={form.unit} onChange={(e) => set({ unit: e.target.value })} placeholder={form.type === 'restaurant' ? t('day') : t('job')} />
            </Field>
            <div />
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
                        {m?.currentPrice ? money(lineTotal(parseQty(l.quantity) ?? 0, m.currentPrice)) : '—'}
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
                  <b className="text-slate-900">{money(unitCost)}</b>
                  {price > 0 && (
                    <>
                      {' '}
                      · {t('estimated profit')} <b className="text-emerald-700">{money(price - unitCost)}</b> ({f.pct((price - unitCost) / price, 0)})
                    </>
                  )}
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
