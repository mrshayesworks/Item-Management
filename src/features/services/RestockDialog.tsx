import { centsToInput, lineTotal, parseMoney, parseQty, roundQty } from '@shared/money';
import type { PurchaseListItem, RestockInput } from '@shared/types';
import { PackagePlus, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { LoadingBlock } from '@/components/ui/Feedback';
import { Field, Input, QtyInput } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { MoneyCurrencyInput, RateField } from '../shared/currency';
import { FormError, PaymentFields, amountPaidNow, type PaymentState } from '../shared/forms';
import { ContactPicker } from '../shared/pickers';

/** A material of the sale that needs more than the stock. */
export interface ShortLine {
  materialId: number;
  name: string;
  unit: string;
  /** What the sale may use now (stock, plus what an edited sale already used). */
  available: number;
  need: number;
  missing: number;
  currentPrice: number | null;
  /** The currency of the current price (the one the material was last bought in). */
  currencyId: number | null;
  defaultSupplierId: number | null;
}

interface Choice {
  mode: 'add' | 'new';
  /** Seller of the new order, or of the last order when it has none. */
  supplierId: number | null;
  quantity: string;
  unitCost: string;
  /** The currency of a new order: price, total and payment. */
  currencyId: number;
  /** Its exchange rate (the value of 1 unit in the main currency): the currency's rate unless typed. */
  rate: number | null;
  orderDate: string;
  pay: PaymentState;
}

function OptionCard({
  name,
  selected,
  onSelect,
  title,
  children,
}: {
  name: string;
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={cn('rounded-xl border p-3', selected ? 'border-brand-300 bg-brand-50/40 ring-1 ring-brand-200' : 'border-slate-200')}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" checked={selected} onChange={onSelect} />
        <span className="font-medium text-slate-800">{title}</span>
      </label>
      {children && <div className="mt-2 space-y-2 pl-7 text-sm text-slate-600">{children}</div>}
    </div>
  );
}

/**
 * Shown when a sale needs more material than the stock: record what was bought, either added to the
 * last order (at its price; what was paid stays paid, the rest is owed) or as a new order with its own
 * price, seller and payment. The orders are saved together with the sale.
 */
export function RestockDialog({
  open,
  lines,
  saleDate,
  saving,
  errors,
  formError,
  onClose,
  onSave,
}: {
  open: boolean;
  lines: ShortLine[];
  saleDate: string;
  saving: boolean;
  errors: Record<string, string>;
  formError: string | null;
  onClose: () => void;
  onSave: (restock: RestockInput[]) => void;
}) {
  const t = useT();
  const f = useFormat();
  const money = useMoney();
  const { defaultId, rate: currencyRate } = useCurrencies();
  const idsKey = lines.map((l) => l.materialId).join(',');
  // The last order of each material (the one the missing quantity can be added to).
  const { data: lastOrders } = useQuery<Record<number, PurchaseListItem | null>>(
    async () => {
      if (!open) return {};
      const out: Record<number, PurchaseListItem | null> = {};
      for (const l of lines) out[l.materialId] = (await api('purchases.list', { materialId: l.materialId, pageSize: 1 })).rows[0] ?? null;
      return out;
    },
    [open, idsKey],
  );
  const [choices, setChoices] = useState<Record<number, Choice> | null>(null);

  // Defaults, once the last orders are known: add to the last order when there is one.
  useEffect(() => {
    if (!open) {
      setChoices(null);
      return;
    }
    if (choices || !lastOrders || lines.some((l) => !(l.materialId in lastOrders))) return;
    const next: Record<number, Choice> = {};
    for (const l of lines) {
      const last = lastOrders[l.materialId];
      const price = last ? last.unitCost : l.currentPrice;
      const currencyId = last?.currencyId ?? l.currencyId ?? defaultId;
      next[l.materialId] = {
        mode: last ? 'add' : 'new',
        supplierId: last?.supplierId ?? l.defaultSupplierId,
        quantity: String(l.missing),
        unitCost: price !== null ? centsToInput(price, 2) : '',
        // A new order is in the currency the material was last bought in, at the currency's rate today.
        currencyId,
        rate: currencyRate(currencyId),
        orderDate: saleDate,
        pay: { method: 'cash', mode: 'later', part: '', dueDate: '' },
      };
    }
    setChoices(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lastOrders, lines, choices, saleDate, defaultId]);

  const update = (materialId: number, patch: Partial<Choice>) =>
    setChoices((c) => (c ? { ...c, [materialId]: { ...c[materialId], ...patch } } : c));

  const save = () => {
    if (!choices || !lastOrders) return;
    onSave(
      lines.map((l): RestockInput => {
        const c = choices[l.materialId];
        const last = lastOrders[l.materialId];
        if (c.mode === 'add' && last) {
          return { materialId: l.materialId, addToPurchaseId: last.id, quantity: l.missing, supplierId: last.supplierId ? null : c.supplierId };
        }
        const qty = parseQty(c.quantity);
        const cost = parseMoney(c.unitCost);
        const total = qty !== null && cost !== null ? lineTotal(qty, cost) : 0;
        return {
          materialId: l.materialId,
          quantity: qty ?? (undefined as unknown as number),
          unitCost: cost ?? undefined,
          currencyId: c.currencyId,
          rate: c.currencyId === defaultId ? undefined : c.rate ?? 0,
          supplierId: c.supplierId,
          orderDate: c.orderDate,
          paymentMethod: c.pay.method,
          amountPaid: amountPaidNow(c.pay, total),
          dueDate: c.pay.mode === 'full' ? null : c.pay.dueDate || null,
        };
      }),
    );
  };

  const qtyText = (q: number, unit: string) => `${f.qty(q)} ${unit}`;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={PackagePlus}
      title={t('Not enough materials in stock')}
      description={t('Did you buy more than you recorded? Record it here: the order and the sale are saved together.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton>{t('Go back')}</CancelButton>
          <Button variant="primary" loading={saving} disabled={!choices} onClick={save}>
            {lines.length > 1 ? t('Save the orders and the sale') : t('Save the order and the sale')}
          </Button>
        </>
      }
    >
      {!choices || !lastOrders ? (
        <LoadingBlock />
      ) : (
        <div className="space-y-5">
          {lines.map((l, i) => {
            const c = choices[l.materialId];
            const last = lastOrders[l.materialId];
            const err = (field: string) => errors[`restock.${i}.${field}`];
            const qty = parseQty(c.quantity);
            const cost = parseMoney(c.unitCost);
            const total = qty !== null && cost !== null ? lineTotal(qty, cost) : 0;
            const addedTotal = last ? lineTotal(roundQty(last.quantity + l.missing), last.unitCost) : 0;
            // Prices are only compared in the same currency.
            const sameCurrency = l.currencyId === null || l.currencyId === c.currencyId;
            const change =
              sameCurrency && l.currentPrice && cost !== null && cost !== l.currentPrice ? (cost - l.currentPrice) / l.currentPrice : null;
            const inLast = (cents: number) => (last ? money(cents, last.currencyId) : '');
            return (
              <section key={l.materialId} className="rounded-2xl border border-slate-200">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-3">
                  <div className="font-semibold text-slate-900">{l.name}</div>
                  <div className="text-sm text-slate-600">
                    {t('In stock: {qty}', { qty: qtyText(l.available, l.unit) })} · {t('This sale needs: {qty}', { qty: qtyText(l.need, l.unit) })} ·{' '}
                    <b className="text-rose-700">{t('Missing: {qty}', { qty: qtyText(l.missing, l.unit) })}</b>
                  </div>
                </div>
                <div className="space-y-3 p-3">
                  {last && (
                    <OptionCard
                      name={`restock-${l.materialId}`}
                      selected={c.mode === 'add'}
                      onSelect={() => update(l.materialId, { mode: 'add' })}
                      title={t('Add the missing {qty} to the last order', { qty: qtyText(l.missing, l.unit) })}
                    >
                      <p>
                        {last.supplierName
                          ? t('Order of {date} from {seller}: {from} → {to}, at {price} each.', {
                              date: f.date(last.orderDate),
                              seller: last.supplierName,
                              from: qtyText(last.quantity, l.unit),
                              to: qtyText(roundQty(last.quantity + l.missing), l.unit),
                              price: inLast(last.unitCost),
                            })
                          : t('Order of {date}: {from} → {to}, at {price} each.', {
                              date: f.date(last.orderDate),
                              from: qtyText(last.quantity, l.unit),
                              to: qtyText(roundQty(last.quantity + l.missing), l.unit),
                              price: inLast(last.unitCost),
                            })}
                      </p>
                      <p>
                        {t('Already paid: {paid}. Still to pay: {rest}.', {
                          paid: inLast(last.paid),
                          rest: inLast(Math.max(0, addedTotal - last.paid)),
                        })}
                      </p>
                      {c.mode === 'add' && !last.supplierId && addedTotal > last.paid && (
                        <Field label={t('Seller')} required error={err('supplierId')} hint={t('Choose the seller. It is needed while part of this order is unpaid.')}>
                          <ContactPicker role="seller" value={c.supplierId} onChange={(supplierId) => update(l.materialId, { supplierId })} invalid={!!err('supplierId')} />
                        </Field>
                      )}
                      {err('addToPurchaseId') && <p className="text-rose-600">{err('addToPurchaseId')}</p>}
                    </OptionCard>
                  )}
                  <OptionCard
                    name={`restock-${l.materialId}`}
                    selected={c.mode === 'new'}
                    onSelect={() => update(l.materialId, { mode: 'new' })}
                    title={t('Record a new order')}
                  >
                    {c.mode !== 'new' ? (
                      <p>{t('Bought separately, for example at another price or from another seller.')}</p>
                    ) : (
                      <div className="space-y-4 pt-1">
                        <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)_minmax(0,0.9fr)] gap-3">
                          <Field label={t('Quantity')} required error={err('quantity')}>
                            <QtyInput value={c.quantity} unit={l.unit} onChange={(quantity) => update(l.materialId, { quantity })} invalid={!!err('quantity')} />
                          </Field>
                          <Field label={t('Price per {unit}', { unit: l.unit })} required error={err('unitCost') ?? err('currencyId')}>
                            <MoneyCurrencyInput
                              value={c.unitCost}
                              onChange={(unitCost) => update(l.materialId, { unitCost })}
                              currencyId={c.currencyId}
                              onCurrencyChange={(currencyId) => update(l.materialId, { currencyId, rate: currencyRate(currencyId) })}
                              invalid={!!err('unitCost')}
                            />
                          </Field>
                          <Field label={t('Order date')} required error={err('orderDate')}>
                            <Input type="date" value={c.orderDate} onChange={(e) => update(l.materialId, { orderDate: e.target.value })} invalid={!!err('orderDate')} />
                          </Field>
                        </div>
                        <RateField
                          currencyId={c.currencyId}
                          rate={c.rate}
                          onChange={(rate) => update(l.materialId, { rate })}
                          error={err('rate')}
                          amount={total}
                        />
                        {qty !== null && roundQty(qty - l.missing) < 0 && (
                          <p className="text-rose-600">{t('At least {qty} is needed for this sale.', { qty: qtyText(l.missing, l.unit) })}</p>
                        )}
                        {change !== null && l.currentPrice !== null && (
                          <Hint icon={change > 0 ? TrendingUp : TrendingDown} tone={change > 0.1 ? 'warn' : 'info'}>
                            {change > 0
                              ? t('The price is higher than the last price ({price}) by {change}.', {
                                  price: money(l.currentPrice, c.currencyId),
                                  change: f.pct(Math.abs(change)),
                                })
                              : t('The price is lower than the last price ({price}) by {change}.', {
                                  price: money(l.currentPrice, c.currencyId),
                                  change: f.pct(Math.abs(change)),
                                })}{' '}
                            {t('The price history of this material will follow the new price from {date}.', { date: f.date(c.orderDate) })}
                          </Hint>
                        )}
                        <Field
                          label={t('Seller')}
                          required={c.pay.mode !== 'full'}
                          error={err('supplierId')}
                          hint={c.pay.mode !== 'full' ? t('Needed because you pay later.') : t('Type a new name to add a seller.')}
                        >
                          <ContactPicker role="seller" value={c.supplierId} onChange={(supplierId) => update(l.materialId, { supplierId })} invalid={!!err('supplierId')} />
                        </Field>
                        <PaymentFields
                          value={c.pay}
                          onChange={(pay) => update(l.materialId, { pay })}
                          total={total}
                          direction="out"
                          errors={{ method: err('paymentMethod'), amount: err('amountPaid'), dueDate: err('dueDate') }}
                          currencyId={c.currencyId}
                        />
                      </div>
                    )}
                  </OptionCard>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
