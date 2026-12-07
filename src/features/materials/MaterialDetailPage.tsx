import { ArrowLeft, Boxes, History, Package, Pencil, ReceiptText, ShoppingCart, Tag, Trash2, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/Button';
import { ChartCard, SERIES } from '@/components/ui/Charts';
import { Badge, Card, DetailList, PageHeader, StatCard, Tabs, TypeBadge } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { SegmentedControl } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { currencyLabel, useCurrencies, useMainMoney, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { MainCurrencyNote, MoneyMain } from '../shared/currency';
import { PurchasesTable } from '../shared/tables';
import { MaterialForm } from './MaterialForm';
import { PriceForm } from './StockForms';

type Tab = 'orders' | 'prices' | 'usage';

export function MaterialDetailPage() {
  const id = Number(useParams().id);
  const money = useMoney();
  const mainMoney = useMainMoney();
  const { get: getCurrency } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('orders');
  const [editing, setEditing] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [chartCurrency, setChartCurrency] = useState<number | null>(null);
  const { data: m, error, reload } = useQuery(() => api('materials.get', id), [id]);

  // The chart shows the prices of one currency (a price keeps no exchange rate, so prices in different currencies
  // are not compared): the currency of the current price, or the one chosen above the chart. A line needs two prices.
  const chart = useMemo(() => {
    const prices = m?.prices ?? [];
    const counts = new Map<number, number>(); // the most recent currency first
    for (const p of prices) counts.set(p.currencyId, (counts.get(p.currencyId) ?? 0) + 1);
    const currencies = Array.from(counts.keys()).filter((id) => (counts.get(id) ?? 0) > 1);
    const currencyId = chartCurrency !== null && currencies.includes(chartCurrency) ? chartCurrency : currencies[0] ?? null;
    const asc = prices.filter((p) => p.currencyId === currencyId).reverse();
    return {
      currencies,
      currencyId,
      labels: asc.map((p) => f.date(p.effectiveDate)),
      series: [{ label: t('Price per unit'), values: asc.map((p) => p.unitCost), color: SERIES.blue, area: true }],
    };
  }, [m?.prices, chartCurrency, f, t]);

  if (error && !m) return <ErrorState error={error} onRetry={reload} />;
  if (!m) return <LoadingBlock />;

  // A change in % only between two prices in the same currency.
  const change =
    m.currentPrice !== null && m.previousPrice && m.previousCurrencyId === m.currencyId ? (m.currentPrice - m.previousPrice) / m.previousPrice : null;
  const remove = async () => {
    const ok = await confirm({
      title: t('Delete "{name}"?', { name: m.name }),
      message: t('The material and its manual price changes will be removed.'),
      confirmText: t('Delete material'),
    });
    if (!ok) return;
    try {
      await api('materials.delete', m.id);
      toast.success(t('Material deleted'));
      navigate('/materials');
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };
  const removePrice = async (priceId: number) => {
    const ok = await confirm({ title: t('Delete this price change?'), confirmText: t('Delete') });
    if (!ok) return;
    try {
      await api('materials.deletePrice', priceId);
      toast.success(t('Price change deleted'));
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  const priceSub = m.priceDate
    ? `${t('since {date}', { date: f.date(m.priceDate) })}${
        change !== null && change !== 0
          ? ` · ${change > 0 ? t('up {change}', { change: f.pct(Math.abs(change)) }) : t('down {change}', { change: f.pct(Math.abs(change)) })}`
          : ''
      }`
    : t('No price yet');

  return (
    <>
      <PageHeader
        back={
          <Link to="/materials" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
            <ArrowLeft size={16} /> {t('All materials')}
          </Link>
        }
        icon={Package}
        title={m.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {m.category && <Badge>{m.category}</Badge>}
            <span>{t('Measured in {unit}', { unit: m.unit })}</span>
          </span>
        }
        actions={
          <>
            <Button variant="primary" icon={ShoppingCart} onClick={() => actions.newPurchase({ materialId: m.id })}>
              {t('New order')}
            </Button>
            <Button icon={Tag} onClick={() => setPricing(true)}>
              {t('Change price')}
            </Button>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              {t('Edit')}
            </Button>
            <Button variant="ghost" icon={Trash2} className="text-rose-600 hover:bg-rose-50" onClick={() => void remove()}>
              {t('Delete')}
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={t('Current price')}
          value={m.currentPrice !== null ? `${money(m.currentPrice, m.currencyId)} / ${m.unit}` : '—'}
          sub={priceSub}
          icon={Tag}
        />
        <StatCard
          label={t('Stock (estimated)')}
          value={`${f.qty(m.stockQty)} ${m.unit}`}
          sub={
            m.lastCountDate
              ? t('Last counted {date}', { date: f.date(m.lastCountDate) })
              : t('Bought {bought} · used {used}', { bought: f.qty(m.purchasedQty), used: f.qty(m.usedQty) })
          }
          icon={Boxes}
          tone="sky"
        />
        <StatCard
          label={t('Bought in total')}
          value={mainMoney(m.purchasesTotal)}
          sub={`${t('Orders: {count}', { count: m.ordersCount })} · ${f.qty(m.purchasedQty)} ${m.unit}`}
          icon={ShoppingCart}
          tone="violet"
        />
        <StatCard
          label={t('Still to pay')}
          value={mainMoney(m.unpaidTotal)}
          sub={t('to sellers')}
          icon={Wallet}
          tone={m.unpaidTotal > 0 ? 'red' : 'slate'}
        />
      </div>
      <MainCurrencyNote className="-mt-2 mb-5" />

      <Card className="mb-5">
        <DetailList
          columns={3}
          items={[
            {
              label: t('Usual seller'),
              value: m.defaultSupplierId ? (
                <Link className="link" to={`/contacts/${m.defaultSupplierId}`}>
                  {m.supplierName}
                </Link>
              ) : (
                '—'
              ),
            },
            { label: t('Company'), value: m.supplierCompany ?? '—' },
            { label: t('Seller phone'), value: m.supplierPhone ?? '—' },
            {
              label: t('Used for'),
              value: m.serviceName ? (
                <span className="inline-flex items-center gap-2">
                  {m.serviceName} <TypeBadge type={m.serviceType} />
                </span>
              ) : (
                t('General (several services)')
              ),
            },
            ...(m.notes ? [{ label: t('Notes'), value: m.notes, wide: true }] : []),
          ]}
        />
      </Card>

      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'orders', label: t('Orders'), icon: ShoppingCart, count: m.purchases.length },
          { value: 'prices', label: t('Price history'), icon: History, count: m.prices.length },
          { value: 'usage', label: t('Used in sales'), icon: ReceiptText, count: m.usage.length },
        ]}
      />

      {tab === 'orders' && (
        <div className="card overflow-hidden">
          <PurchasesTable
            rows={m.purchases}
            hideMaterial
            empty={
              <EmptyState
                icon={ShoppingCart}
                title={t('No orders yet')}
                action={
                  <Button variant="primary" icon={ShoppingCart} onClick={() => actions.newPurchase({ materialId: m.id })}>
                    {t('New order')}
                  </Button>
                }
              />
            }
          />
        </div>
      )}

      {tab === 'prices' && (
        <div className="space-y-5">
          {chart.currencies.length > 0 && (
            <ChartCard
              title={t('Price per {unit} over time', { unit: m.unit })}
              subtitle={t('Every order and every manual change is a point.')}
              type="line"
              labels={chart.labels}
              series={chart.series}
              format={(cents) => money(cents, chart.currencyId)}
              height={230}
              firstColumn={t('Date')}
              extraActions={
                chart.currencies.length > 1 ? (
                  <SegmentedControl
                    size="sm"
                    value={String(chart.currencyId ?? '')}
                    onChange={(v) => setChartCurrency(Number(v))}
                    options={chart.currencies.map((cid) => ({ value: String(cid), label: currencyLabel(getCurrency(cid)) }))}
                  />
                ) : undefined
              }
            />
          )}
          <Card
            title={t('All prices')}
            flush
            actions={
              <Button size="sm" icon={Tag} onClick={() => setPricing(true)}>
                {t('Change price')}
              </Button>
            }
          >
            {m.prices.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-slate-500">{t('No price yet. It is set automatically by the first order.')}</p>
            ) : (
              <table className="table-base">
                <thead>
                  <tr>
                    <th>{t('From date')}</th>
                    <th className="text-right">{t('Price')}</th>
                    <th className="text-right">{t('Change')}</th>
                    <th>{t('Source')}</th>
                    <th>{t('Note')}</th>
                    <th className="col-actions w-12" />
                  </tr>
                </thead>
                <tbody>
                  {m.prices.map((p, i) => {
                    const prev = m.prices[i + 1];
                    // No change in % from a price in another currency.
                    const diff = prev && prev.unitCost && prev.currencyId === p.currencyId ? (p.unitCost - prev.unitCost) / prev.unitCost : null;
                    return (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap">{f.date(p.effectiveDate)}</td>
                        <td className="num font-medium">{money(p.unitCost, p.currencyId)}</td>
                        <td className={cn('num', diff === null || diff === 0 ? 'text-slate-400' : diff > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                          {diff === null ? '—' : diff === 0 ? f.pct(0, 0) : `${diff > 0 ? '+' : '−'}${f.pct(Math.abs(diff))}`}
                        </td>
                        <td>
                          {p.source === 'purchase' ? (
                            <button type="button" className="link" onClick={() => p.purchaseId && actions.openPurchase(p.purchaseId)}>
                              {t('Order')}
                            </button>
                          ) : (
                            <Badge tone="blue">{t('Manual change')}</Badge>
                          )}
                        </td>
                        <td className="max-w-[16rem] truncate text-slate-500">{p.note ?? ''}</td>
                        <td className="col-actions">
                          {p.source === 'manual' && <IconButton icon={Trash2} label={t('Delete this price')} tone="danger" onClick={() => void removePrice(p.id)} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {tab === 'usage' && (
        <div className="card overflow-hidden">
          {m.usage.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={t('Not used in any sale yet')}
              text={
                m.serviceType === 'restaurant'
                  ? t('Restaurant materials are not tracked per sale; their cost is analysed per period.')
                  : t('Materials used in normal service sales are listed here.')
              }
            />
          ) : (
            <table className="table-base">
              <thead>
                <tr>
                  <th>{t('Date')}</th>
                  <th>{t('Sale')}</th>
                  <th>{t('Buyer')}</th>
                  <th className="text-right">{t('Quantity')}</th>
                  <th className="text-right">{t('Cost per unit')}</th>
                  <th className="text-right">{t('Cost')}</th>
                </tr>
              </thead>
              <tbody>
                {m.usage.map((u, i) => (
                  <tr key={`${u.saleId}-${i}`} className="row-link" onClick={() => actions.openSale(u.saleId)}>
                    <td className="whitespace-nowrap">{f.date(u.saleDate)}</td>
                    <td>
                      <div className="font-medium text-slate-900">{u.serviceName}</div>
                      {u.description && <div className="text-xs text-slate-500">{u.description}</div>}
                    </td>
                    <td>{u.buyerName ?? '—'}</td>
                    <td className="num">
                      {f.qty(u.quantity)} {m.unit}
                    </td>
                    <td className="num">{money(u.unitCost, u.currencyId)}</td>
                    <td className="num font-medium">
                      <MoneyMain cents={u.totalCost} currencyId={u.currencyId} rate={u.rate} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <MaterialForm open={editing} material={m} onClose={() => setEditing(false)} />
      <PriceForm open={pricing} material={m} onClose={() => setPricing(false)} />
    </>
  );
}
