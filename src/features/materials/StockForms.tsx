import { todayLocal } from '@shared/dates';
import { centsToInput, lineTotal, parseMoney, parseQty, quantityUsed, toMain } from '@shared/money';
import type { MaterialListItem, StockCountDraftLine } from '@shared/types';
import { ClipboardList, Info, Tag } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { Field, Input, QtyInput, Select } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useCurrencies, useMainMoney, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { MoneyCurrencyInput, MoneyMain } from '../shared/currency';
import { FormError, useSubmit } from '../shared/forms';
import { useServiceOptions } from '../shared/pickers';

/**
 * How much of a material was used since its last count: last count + bought since − counted now. Red below zero:
 * the count holds more than that, so an order may be missing (or the count is wrong).
 */
export function UsedQty({ lastCount, bought, counted, unit }: { lastCount: number | null; bought: number; counted: number | null; unit: string }) {
  const t = useT();
  const f = useFormat();
  const used = quantityUsed(lastCount, bought, counted);
  if (used === null) return <>—</>;
  if (used >= 0) {
    return (
      <>
        {f.qty(used)} {unit}
      </>
    );
  }
  return (
    <span className="text-rose-700" title={t('More than the last count plus what was bought since. Is an order missing, or is the count wrong?')}>
      {f.qty(used)} {unit}
      <div className="text-xs font-medium">{t('Order missing?')}</div>
    </span>
  );
}

/** Change a material's price from a date (kept in the price history). */
export function PriceForm({ open, onClose, material }: { open: boolean; onClose: () => void; material: MaterialListItem | null }) {
  const money = useMoney();
  const { defaultId } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const [form, setForm] = useState({ date: todayLocal(), price: '', currencyId: defaultId, note: '' });
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();

  useEffect(() => {
    if (!open) return;
    reset();
    // The new price starts as the current one, in its currency.
    const price = material && material.currentPrice !== null ? centsToInput(material.currentPrice, 2) : '';
    const start = { date: todayLocal(), price, currencyId: material?.currencyId ?? defaultId, note: '' };
    setForm(start);
    initial.current = start;
    // Not on every reload of the material (e.g. after a currency is added from this form): that would undo the changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, material?.id]);

  if (!material) return null;
  const save = async () => {
    const ok = await submit(
      () =>
        api('materials.addPrice', {
          materialId: material.id,
          effectiveDate: form.date,
          unitCost: parseMoney(form.price) ?? (undefined as unknown as number),
          currencyId: form.currencyId,
          note: form.note || null,
        }),
      t('Price updated'),
    );
    if (ok !== null) onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(initial.current)}
      size="sm"
      icon={Tag}
      title={t('Change price: {name}', { name: material.name })}
      description={t('The new price applies from the chosen date. Older sales keep the price of their own date.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t('Save price')}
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
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          {t('Current price')}:{' '}
          <b className="text-slate-900">
            {material.currentPrice !== null
              ? t('{price} per {unit}', { price: money(material.currentPrice, material.currencyId), unit: material.unit })
              : t('not set')}
          </b>
          {material.priceDate && <> ({t('since {date}', { date: f.date(material.priceDate) })})</>}
        </div>
        <Field label={t('New price per {unit}', { unit: material.unit })} required error={errors.unitCost ?? errors.currencyId}>
          <MoneyCurrencyInput
            value={form.price}
            onChange={(price) => setForm((f) => ({ ...f, price }))}
            currencyId={form.currencyId}
            onCurrencyChange={(currencyId) => setForm((f) => ({ ...f, currencyId }))}
            invalid={!!errors.unitCost}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('From date')} required error={errors.effectiveDate}>
            <Input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
          </Field>
        </div>
        <Field label={t('Note')} hint={t('Optional, e.g. new price list')} error={errors.note}>
          <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/**
 * Stock count (periodic inventory) for a restaurant service: enter what is left of each material.
 * Food cost = opening stock + purchases − closing stock.
 */
export function StockCountForm({ open, onClose, serviceId: initialServiceId }: { open: boolean; onClose: () => void; serviceId?: number | null }) {
  const money = useMoney();
  const mainMoney = useMainMoney();
  const { rate: currencyRate } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const { data: services } = useServiceOptions();
  const restaurants = useMemo(() => (services ?? []).filter((s) => s.type === 'restaurant'), [services]);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [date, setDate] = useState(todayLocal());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<StockCountDraftLine[] | null>(null);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const { submit, saving, errors, formError, reset } = useSubmit();

  useEffect(() => {
    if (!open) return;
    reset();
    setDate(todayLocal());
    setNotes('');
    setCounts({});
    setServiceId(initialServiceId ?? restaurants[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!serviceId && restaurants.length && open) setServiceId(restaurants[0].id);
  }, [restaurants, serviceId, open]);

  useEffect(() => {
    if (!open || !serviceId || !date) return undefined;
    let cancelled = false;
    setLines(null);
    api('stock.prepare', { serviceId, date })
      .then((l) => {
        if (!cancelled) setLines(l);
      })
      .catch(() => {
        if (!cancelled) setLines([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, serviceId, date]);

  // Each material is valued at its price, in the currency it was bought in; the total is in the main currency, at
  // today's rates (as the count is saved). Unknown while a rate is not set.
  let total: number | null = 0;
  for (const l of lines ?? []) {
    const q = parseQty(counts[l.materialId] ?? '');
    if (q === null || !l.unitCost) continue;
    const inMain = toMain(lineTotal(q, l.unitCost), currencyRate(l.currencyId));
    total = total === null || inMain === null ? null : total + inMain;
  }
  const filled = (lines ?? []).filter((l) => (counts[l.materialId] ?? '').trim() !== '').length;

  const save = async () => {
    if (!serviceId) return;
    const payload = (lines ?? [])
      .filter((l) => (counts[l.materialId] ?? '').trim() !== '')
      .map((l) => ({ materialId: l.materialId, quantity: parseQty(counts[l.materialId]) ?? (undefined as unknown as number) }));
    const saved = await submit(() => api('stock.create', { serviceId, countDate: date, notes: notes || null, lines: payload }), t('Stock count saved'));
    if (saved) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={filled > 0}
      size="xl"
      icon={ClipboardList}
      title={t('Count your stock')}
      description={t('Write down how much of each material is left. Leave a line empty if you did not count it.')}
      footer={
        <>
          <FormError message={formError} />
          <div className="mr-2 text-right text-sm text-slate-500">
            {t('Value of stock')}{' '}
            <span className="ml-1 text-lg font-semibold text-slate-900">{total === null ? '—' : mainMoney(total)}</span>
          </div>
          <CancelButton />
          <Button variant="primary" loading={saving} disabled={!serviceId || !lines?.length} onClick={() => void save()}>
            {t('Save count')}
          </Button>
        </>
      }
    >
      {restaurants.length === 0 ? (
        <Hint icon={Info}>{t('Stock counts are used for restaurant services. Add a restaurant service first (Services & sales → Services).')}</Hint>
      ) : (
        <div className="space-y-5">
          <Hint icon={Info}>
            {t('Restaurants calculate their real food cost like this:')} <b>{t('stock at the start + purchases − stock at the end')}</b>.{' '}
            {t('Count at the end of each week or month (after closing) to get exact numbers in Analysis → Restaurant.')}{' '}
            {t('Food bought after a count is counted at the next count, when you know how much of it was used.')}
          </Hint>
          <div className="grid grid-cols-3 gap-4">
            {restaurants.length > 1 && (
              <Field label={t('Restaurant')} error={errors.serviceId}>
                <Select value={serviceId ?? ''} onChange={(e) => setServiceId(Number(e.target.value))}>
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t('Count date')} required error={errors.countDate} hint={t('The day of the count (end of day)')}>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} invalid={!!errors.countDate} />
            </Field>
            <Field label={t('Notes')} hint={t('Optional')} error={errors.notes}>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('e.g. End of month count')} />
            </Field>
          </div>
          {errors.lines && <p className="text-sm text-rose-600">{errors.lines}</p>}
          {!lines ? (
            <LoadingBlock />
          ) : lines.length === 0 ? (
            <Hint tone="warn" icon={Info}>
              {t('No materials are linked to this restaurant yet. Set “Used for” on your food materials or orders to this restaurant.')}
            </Hint>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>{t('Material')}</th>
                    <th className="text-right">{t('Last count')}</th>
                    <th className="text-right">{t('Bought since')}</th>
                    <th className="w-44">{t('Counted now')}</th>
                    <th className="text-right" title={t('Last count + bought since − counted now')}>
                      {t('Used')}
                    </th>
                    <th className="text-right">{t('Price')}</th>
                    <th className="text-right">{t('Value')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const q = parseQty(counts[l.materialId] ?? '');
                    return (
                      <tr key={l.materialId}>
                        <td>
                          <div className="font-medium text-slate-900">{l.materialName}</div>
                          {l.category && <div className="text-xs text-slate-500">{l.category}</div>}
                        </td>
                        <td className="num text-slate-600">
                          {l.lastCountQty !== null ? (
                            <>
                              {f.qty(l.lastCountQty)} {l.unit}
                              <div className="text-xs text-slate-400">{f.date(l.lastCountDate)}</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="num text-slate-600">
                          {f.qty(l.purchasedSince)} {l.unit}
                        </td>
                        <td>
                          <QtyInput
                            value={counts[l.materialId] ?? ''}
                            unit={l.unit}
                            onChange={(v) => setCounts((c) => ({ ...c, [l.materialId]: v }))}
                            invalid={!!errors[`lines.${i}.quantity`]}
                            aria-label={t('Counted quantity of {name}', { name: l.materialName })}
                          />
                        </td>
                        <td className="num text-slate-600">
                          <UsedQty lastCount={l.lastCountQty} bought={l.purchasedSince} counted={q} unit={l.unit} />
                        </td>
                        <td className="num text-slate-600">{l.unitCost !== null ? money(l.unitCost, l.currencyId) : '—'}</td>
                        <td className="num font-medium">
                          {q !== null && l.unitCost !== null ? (
                            <MoneyMain cents={lineTotal(q, l.unitCost)} currencyId={l.currencyId} rate={currencyRate(l.currencyId)} />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
