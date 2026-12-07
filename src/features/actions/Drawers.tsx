import { convertAmount, formatRate } from '@shared/money';
import type { Payment } from '@shared/types';
import { HandCoins, Pencil, Printer, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, DetailList, MethodLabel, StatusBadge, TypeBadge } from '@/components/ui/Display';
import { ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { Drawer } from '@/components/ui/Overlay';
import { ApiError, api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery } from '@/lib/hooks';
import { currencyLabel, useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useI18n, useT } from '@/lib/i18n';
import { contactLabel } from '../shared/contact';
import { MoneyMain } from '../shared/currency';
import { useActions } from './ActionsProvider';

/** "1 RUB = 0.0108 USD" for a record in another currency than the main one. */
function useRateText(): (currencyId: number, rate: number | null) => string {
  const { t, locale } = useI18n();
  const { get, main } = useCurrencies();
  return (currencyId, rate) =>
    rate ? `1 ${get(currencyId)?.code ?? ''} = ${formatRate(rate, locale)} ${main?.code ?? ''}` : t('Not set');
}

function AmountSummary({
  total,
  paid,
  balance,
  inbound,
  currencyId,
  rate,
}: {
  total: number;
  paid: number;
  balance: number;
  inbound: boolean;
  /** The currency of the sale or order (its payments are in it too), and its rate. */
  currencyId: number;
  rate: number | null;
}) {
  const format = useMoney();
  const money = (cents: number) => format(cents, currencyId);
  const t = useT();
  return (
    <div className="grid grid-cols-3 gap-3 rounded-2xl bg-slate-50 p-4">
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{t('Total')}</div>
        <MoneyMain cents={total} currencyId={currencyId} rate={rate} className="mt-1 text-xl font-semibold text-slate-900" />
      </div>
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{inbound ? t('Received') : t('Amount paid')}</div>
        <div className="mt-1 text-xl font-semibold text-emerald-700">{money(paid)}</div>
      </div>
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{t('Still owed')}</div>
        <MoneyMain
          cents={balance}
          currencyId={currencyId}
          rate={rate}
          className={cn('mt-1 text-xl font-semibold', balance > 0 ? 'text-rose-700' : 'text-slate-400')}
        />
      </div>
    </div>
  );
}

function PaymentsList({
  payments,
  canAdd,
  onAdd,
  addLabel,
}: {
  payments: Payment[];
  canAdd: boolean;
  onAdd: () => void;
  addLabel: string;
}) {
  const money = useMoney();
  const shown = (p: Payment) => money(p.amount, p.currencyId);
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold text-slate-900">{t('Payment history')}</h3>
        {canAdd && (
          <Button size="sm" variant="success" icon={HandCoins} onClick={onAdd}>
            {addLabel}
          </Button>
        )}
      </div>
      {payments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">{t('No payments yet.')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <MoneyMain cents={p.amount} currencyId={p.currencyId} rate={p.rate} stacked={false} className="font-medium tabular-nums text-slate-900" />
                <div className="text-xs text-slate-500">
                  {f.date(p.paymentDate)} · <MethodLabel method={p.method} className="text-xs" />
                  {p.note ? ` · ${p.note}` : ''}
                </div>
              </div>
              <IconButton icon={Pencil} label={t('Edit payment')} onClick={() => actions.editPayment(p)} />
              <IconButton
                icon={Trash2}
                label={t('Delete payment')}
                tone="danger"
                onClick={async () => {
                  const ok = await confirm({
                    title: t('Delete this payment?'),
                    message: t('{amount} on {date} will be removed and the bill will show as unpaid again.', {
                      amount: shown(p),
                      date: f.date(p.paymentDate),
                    }),
                    confirmText: t('Delete payment'),
                  });
                  if (!ok) return;
                  try {
                    await api('payments.delete', p.id);
                    toast.success(t('Payment deleted'));
                  } catch (err) {
                    toast.error(t('Could not delete'), errorMessage(err));
                  }
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SaleDrawer({ saleId, onClose }: { saleId: number | null; onClose: () => void }) {
  const money = useMoney();
  const { get: getCurrency, defaultId } = useCurrencies();
  const rateText = useRateText();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const { data: sale, error, reload } = useQuery(() => (saleId ? api('sales.get', saleId) : Promise.resolve(null)), [saleId]);
  const current = sale && sale.id === saleId ? sale : null;

  const remove = async () => {
    if (!current) return;
    const ok = await confirm({
      title: t('Delete this sale?'),
      message: t('The sale, its materials and its payments will be removed. This cannot be undone.'),
      confirmText: t('Delete sale'),
    });
    if (!ok) return;
    try {
      await api('sales.delete', current.id);
      toast.success(t('Sale deleted'));
      onClose();
    } catch (err) {
      toast.error(t('Could not delete'), errorMessage(err));
    }
  };

  return (
    <Drawer
      open={!!saleId}
      onClose={onClose}
      width="lg"
      title={current ? current.serviceName : t('Sale')}
      subtitle={current ? `${f.date(current.saleDate)}${current.description ? ` · ${current.description}` : ''}` : undefined}
      badges={
        current && (
          <>
            <TypeBadge type={current.serviceType} />
            <StatusBadge status={current.status} overdue={current.overdue} />
          </>
        )
      }
      footer={
        current && (
          <>
            <Button variant="primary" icon={Pencil} onClick={() => actions.editSale(current.id)}>
              {t('Edit sale')}
            </Button>
            <Button icon={Printer} onClick={() => actions.openReceipt(current.id)}>
              {t('Receipt (print or PDF)')}
            </Button>
            <Button variant="ghost" icon={Trash2} className="ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => void remove()}>
              {t('Delete')}
            </Button>
          </>
        )
      }
    >
      {error && !current ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !current ? (
        <LoadingBlock />
      ) : (
        <div className="space-y-6">
          <AmountSummary
            total={current.total}
            paid={current.paid}
            balance={current.balance}
            inbound
            currencyId={current.currencyId}
            rate={current.rate}
          />
          <DetailList
            items={[
              {
                label: t('Buyer'),
                value: current.buyerId ? (
                  <Link to={`/contacts/${current.buyerId}`} className="link" onClick={onClose}>
                    {current.buyerName}
                  </Link>
                ) : (
                  <span className="text-slate-400">{current.serviceType === 'restaurant' ? t('Not tracked (restaurant)') : t('Not recorded')}</span>
                ),
              },
              ...(current.buyerId ? [{ label: t('Company'), value: current.buyerCompany ?? '—' }] : []),
              { label: t('Phone'), value: current.buyerPhone ?? '—' },
              { label: t('Currency'), value: currencyLabel(getCurrency(current.currencyId)) || '—' },
              ...(current.currencyId !== defaultId ? [{ label: t('Exchange rate'), value: rateText(current.currencyId, current.rate) }] : []),
              { label: t('Quantity × price'), value: `${f.qty(current.quantity)} × ${money(current.unitPrice, current.currencyId)}` },
              { label: t('Discount'), value: current.discount ? money(current.discount, current.currencyId) : '—' },
              { label: t('Payment method'), value: <MethodLabel method={current.paymentMethod} /> },
              {
                label: t('Pay-by date'),
                value: current.dueDate ? <span className={current.overdue ? 'font-medium text-rose-700' : ''}>{f.date(current.dueDate)}</span> : '—',
              },
              { label: t('Seller / provider'), value: contactLabel(current.sellerName, current.sellerCompany) ?? '—' },
              { label: t('Receipt / reference no.'), value: current.reference ?? '—' },
              ...(current.notes ? [{ label: t('Notes'), value: current.notes, wide: true }] : []),
              { label: t('Recorded'), value: f.dateTime(current.createdAt), wide: true },
            ]}
          />

          {current.serviceType === 'normal' && (
            <section>
              <h3 className="mb-2 font-semibold text-slate-900">{t('Materials used')}</h3>
              {current.materials.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
                  {t('No materials recorded for this sale.')}
                </p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>{t('Material')}</th>
                        <th className="text-right">{t('Quantity')}</th>
                        <th className="text-right">{t('Cost per unit')}</th>
                        <th className="text-right">{t('Cost')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {current.materials.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <Link to={`/materials/${m.materialId}`} className="link" onClick={onClose}>
                              {m.materialName}
                            </Link>
                          </td>
                          <td className="num">
                            {f.qty(m.quantity)} {m.unit}
                          </td>
                          <td className="num">{money(m.unitCost, m.currencyId)}</td>
                          <td className="num font-medium">
                            {money(m.totalCost, m.currencyId)}
                            {m.currencyId !== current.currencyId && (
                              <div className="text-xs font-normal text-slate-400">
                                ≈{' '}
                                {m.rate && current.rate
                                  ? money(convertAmount(m.totalCost, m.rate, current.rate), current.currencyId)
                                  : t('rate not set')}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3}>{t('Material cost')}</td>
                        <td className="num">{money(current.materialCost, current.currencyId)}</td>
                      </tr>
                      <tr>
                        <td colSpan={3}>
                          {t('Profit')}
                          {current.materials.some((m) => m.currencyId !== current.currencyId) && (
                            <div className="text-xs font-normal text-slate-500">
                              {t('Materials bought in another currency are converted into the currency of the sale at the exchange rates.')}
                            </div>
                          )}
                        </td>
                        <td className="num">
                          <MoneyMain
                            cents={current.profit}
                            currencyId={current.currencyId}
                            rate={current.rate}
                            className={current.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}
                          />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          )}
          {current.serviceType === 'restaurant' && (
            <Badge tone="violet">{t('Restaurant sales: food cost is analysed per day, week and month in Analysis → Restaurant.')}</Badge>
          )}

          <PaymentsList
            payments={current.payments}
            canAdd={current.balance > 0}
            onAdd={() => actions.addPayment({ saleId: current.id })}
            addLabel={t('Receive payment')}
          />
        </div>
      )}
    </Drawer>
  );
}

export function PurchaseDrawer({ purchaseId, onClose }: { purchaseId: number | null; onClose: () => void }) {
  const money = useMoney();
  const { get: getCurrency, defaultId } = useCurrencies();
  const rateText = useRateText();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, reload } = useQuery(() => (purchaseId ? api('purchases.get', purchaseId) : Promise.resolve(null)), [purchaseId]);
  const p = data && data.id === purchaseId ? data : null;

  const remove = async () => {
    if (!p) return;
    const ok = await confirm({
      title: t('Delete this order?'),
      message: t('The order, its price-history entry and its payments will be removed. This cannot be undone.'),
      confirmText: t('Delete order'),
    });
    if (!ok) return;
    try {
      try {
        await api('purchases.delete', p.id);
      } catch (err) {
        // Part of the order is already used in sales: deleting it would push the stock below zero.
        if (!(err instanceof ApiError && err.code === 'CONFIRM')) throw err;
        const sure = await confirm({ title: t('Please confirm'), message: err.message, confirmText: t('Delete order'), cancelText: t('No, go back') });
        if (!sure) return;
        await api('purchases.delete', { id: p.id, force: true });
      }
      toast.success(t('Order deleted'));
      onClose();
    } catch (err) {
      toast.error(t('Could not delete'), errorMessage(err));
    }
  };

  return (
    <Drawer
      open={!!purchaseId}
      onClose={onClose}
      title={p ? p.materialName : t('Material order')}
      subtitle={p ? t('{qty} {unit} · ordered {date}', { qty: f.qty(p.quantity), unit: p.unit, date: f.date(p.orderDate) }) : undefined}
      badges={p && <StatusBadge status={p.status} overdue={p.overdue} />}
      footer={
        p && (
          <>
            <Button variant="primary" icon={Pencil} onClick={() => actions.editPurchase(p.id)}>
              {t('Edit order')}
            </Button>
            <Button variant="ghost" icon={Trash2} className="ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => void remove()}>
              {t('Delete')}
            </Button>
          </>
        )
      }
    >
      {error && !p ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !p ? (
        <LoadingBlock />
      ) : (
        <div className="space-y-6">
          <AmountSummary total={p.total} paid={p.paid} balance={p.balance} inbound={false} currencyId={p.currencyId} rate={p.rate} />
          <DetailList
            items={[
              {
                label: t('Material'),
                value: (
                  <Link to={`/materials/${p.materialId}`} className="link" onClick={onClose}>
                    {p.materialName}
                  </Link>
                ),
              },
              { label: t('Quantity × price'), value: `${f.qty(p.quantity)} ${p.unit} × ${money(p.unitCost, p.currencyId)}` },
              { label: t('Currency'), value: currencyLabel(getCurrency(p.currencyId)) || '—' },
              ...(p.currencyId !== defaultId ? [{ label: t('Exchange rate'), value: rateText(p.currencyId, p.rate) }] : []),
              {
                label: t('Seller'),
                value: p.supplierId ? (
                  <Link to={`/contacts/${p.supplierId}`} className="link" onClick={onClose}>
                    {p.supplierName}
                  </Link>
                ) : (
                  '—'
                ),
              },
              { label: t('Company'), value: p.supplierCompany ?? '—' },
              { label: t('Seller phone'), value: p.supplierPhone ?? '—' },
              { label: t('Used for'), value: p.serviceName ?? t('General') },
              { label: t('Payment method'), value: <MethodLabel method={p.paymentMethod} /> },
              {
                label: t('Pay-by date'),
                value: p.dueDate ? <span className={p.overdue ? 'font-medium text-rose-700' : ''}>{f.date(p.dueDate)}</span> : '—',
              },
              { label: t('Invoice / reference no.'), value: p.reference ?? '—' },
              ...(p.notes ? [{ label: t('Notes'), value: p.notes, wide: true }] : []),
              { label: t('Recorded'), value: f.dateTime(p.createdAt), wide: true },
            ]}
          />
          <PaymentsList payments={p.payments} canAdd={p.balance > 0} onAdd={() => actions.addPayment({ purchaseId: p.id })} addLabel={t('Pay now')} />
        </div>
      )}
    </Drawer>
  );
}
