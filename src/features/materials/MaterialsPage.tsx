import { toMain } from '@shared/money';
import type { MaterialListItem, StatusFilter } from '@shared/types';
import {
  ArrowDownRight,
  ArrowUpRight,
  ClipboardList,
  Download,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/Button';
import { DateRangePicker, SearchInput, useDateRange } from '@/components/ui/DateRange';
import { Card, Hint, PageHeader, Pagination, StatCard, Tabs } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { Select } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCurrencies, useMainMoney, useMoney } from '@/lib/currencies';
import { useDebounced, useNewParam, useQuery, useSessionState, useTab } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { useServiceOptions } from '../shared/pickers';
import { ContactCell } from '../shared/contact';
import { MainCurrencyNote, MoneyMain } from '../shared/currency';
import { PurchasesTable, centsToNumber, useCsvExport } from '../shared/tables';

/** Non-breaking spaces inside a date, so a small grey line can wrap before the date but not inside it. */
const keepTogether = (text: string) => text.replace(/ /g, '\u00a0');
import { MaterialForm } from './MaterialForm';
import { StockCountForm, UsedQty } from './StockForms';

type Tab = 'list' | 'orders' | 'stock';

export function MaterialsPage() {
  const t = useT();
  const [tab, setTab] = useTab<Tab>('list');
  const [isNew, clearNew] = useNewParam();
  const actions = useActions();
  const [materialForm, setMaterialForm] = useState<{ open: boolean; material?: MaterialListItem }>({ open: false });
  const [countOpen, setCountOpen] = useState(false);

  useEffect(() => {
    if (!isNew) return;
    if (tab === 'orders') actions.newPurchase();
    else if (tab === 'stock') setCountOpen(true);
    else setMaterialForm({ open: true });
    clearNew();
  }, [isNew, tab, actions, clearNew]);

  return (
    <>
      <PageHeader
        title={t('Materials')}
        subtitle={t('Everything you buy: register materials, record orders and follow prices and stock.')}
        icon={Package}
        actions={
          <>
            <Button icon={PackagePlus} onClick={() => setMaterialForm({ open: true })}>
              {t('Register material')}
            </Button>
            <Button variant="primary" icon={ShoppingCart} onClick={() => actions.newPurchase()}>
              {t('New order')}
            </Button>
          </>
        }
      />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'list', label: t('Materials'), icon: Package },
          { value: 'orders', label: t('Orders'), icon: ShoppingCart },
          { value: 'stock', label: t('Stock counts'), icon: ClipboardList },
        ]}
      />
      {tab === 'list' && <MaterialsList onEdit={(material) => setMaterialForm({ open: true, material })} onNew={() => setMaterialForm({ open: true })} />}
      {tab === 'orders' && <OrdersList />}
      {tab === 'stock' && <StockCounts onNew={() => setCountOpen(true)} />}
      <MaterialForm open={materialForm.open} material={materialForm.material} onClose={() => setMaterialForm({ open: false })} />
      <StockCountForm open={countOpen} onClose={() => setCountOpen(false)} />
    </>
  );
}

/** The change from the previous price (pass previous = null when it is in another currency: prices keep no rate). */
function PriceTrend({ current, previous }: { current: number | null; previous: number | null }) {
  const t = useT();
  const f = useFormat();
  if (current === null || previous === null || previous === 0 || current === previous) return null;
  const change = (current - previous) / previous;
  const up = change > 0;
  return (
    <span
      className={cn('ml-1.5 inline-flex items-center text-xs font-medium', up ? 'text-rose-600' : 'text-emerald-600')}
      title={up ? t('Up {change} from the previous price', { change: f.pct(Math.abs(change)) }) : t('Down {change} from the previous price', { change: f.pct(Math.abs(change)) })}
    >
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {f.pct(Math.abs(change), 0)}
    </span>
  );
}

function MaterialsList({ onEdit, onNew }: { onEdit: (m: MaterialListItem) => void; onNew: () => void }) {
  const money = useMoney();
  const mainMoney = useMainMoney();
  const { get, main } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const exportCsv = useCsvExport();
  const [search, setSearch] = useSessionState('materials:search', '');
  const [category, setCategory] = useSessionState('materials:category', '');
  const [serviceId, setServiceId] = useSessionState<number | ''>('materials:service', '');
  const q = useDebounced(search);
  const { data, error, loading, reload } = useQuery(
    () => api('materials.list', { search: q, category: category || undefined, serviceId: serviceId || undefined }),
    [q, category, serviceId],
  );
  const { data: categories } = useQuery(() => api('materials.categories'), []);
  const { data: services } = useServiceOptions();

  // Totals in the main currency (each order at its own exchange rate).
  const totals = useMemo(
    () => ({
      count: data?.length ?? 0,
      unpaid: (data ?? []).reduce((sum, m) => sum + m.unpaidTotal, 0),
      bought: (data ?? []).reduce((sum, m) => sum + m.purchasesTotal, 0),
    }),
    [data],
  );

  // One row per material: the price in its currency; what was bought and is still unpaid in the main currency.
  const exportRows = () =>
    (data ?? []).map((m) => [
      m.name,
      m.category,
      m.unit,
      m.currentPrice !== null ? get(m.currencyId)?.code ?? '' : null,
      m.currentPrice !== null ? centsToNumber(m.currentPrice) : null,
      m.currentPrice !== null ? m.priceDate : null,
      m.stockQty,
      m.purchasedQty,
      m.usedQty,
      centsToNumber(m.purchasesTotal),
      centsToNumber(m.unpaidTotal),
      m.supplierName,
      m.supplierCompany,
      m.supplierPhone,
      m.serviceName,
      m.lastOrderDate,
    ]);

  const remove = async (m: MaterialListItem) => {
    const ok = await confirm({
      title: t('Delete "{name}"?', { name: m.name }),
      message: t('The material and its manual price changes will be removed.'),
      confirmText: t('Delete material'),
    });
    if (!ok) return;
    try {
      await api('materials.delete', m.id);
      toast.success(t('Material deleted'));
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} placeholder={t('Search materials, category or seller…')} className="w-80" />
        <Select className="w-52" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>
          {(categories ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select className="w-52" value={serviceId} onChange={(e) => setServiceId(e.target.value ? Number(e.target.value) : '')} aria-label={t('Used for')}>
          <option value="">{t('Used for: any')}</option>
          {(services ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Button
          className="ml-auto"
          icon={Download}
          disabled={!data?.length}
          onClick={() =>
            void exportCsv(
              t('Materials'),
              [
                t('Material'),
                t('Category'),
                t('Unit'),
                t('Currency'),
                t('Current price'),
                t('Price since'),
                t('Stock (estimated)'),
                t('Bought (quantity)'),
                t('Used (quantity)'),
                `${t('Bought (money)')} (${main?.code ?? ''})`,
                `${t('Unpaid')} (${main?.code ?? ''})`,
                t('Usual seller'),
                t('Company'),
                t('Seller phone'),
                t('Used for'),
                t('Last order'),
              ],
              exportRows(),
            )
          }
        >
          {t('Export to Excel')}
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <StatCard label={t('Registered materials')} value={totals.count} icon={Package} />
        <StatCard label={t('Bought (all orders)')} value={mainMoney(totals.bought)} icon={ShoppingCart} tone="sky" />
        <StatCard
          label={t('Still to pay to sellers')}
          value={mainMoney(totals.unpaid)}
          icon={Wallet}
          tone={totals.unpaid > 0 ? 'red' : 'slate'}
        />
      </div>
      <MainCurrencyNote className="-mt-2" />

      <div className={cn('card overflow-hidden transition-opacity', loading && data && 'opacity-60')}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <LoadingBlock />
        ) : data.length === 0 ? (
          <EmptyState
            icon={Package}
            title={q || category || serviceId ? t('No material found') : t('No materials yet')}
            text={t('Register the materials you buy. You can record the first order at the same time.')}
            action={
              <Button variant="primary" icon={Plus} onClick={onNew}>
                {t('Register material')}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>{t('Material')}</th>
                  <th className="text-right">{t('Current price')}</th>
                  <th className="text-right">{t('Stock (estimated)')}</th>
                  <th>{t('Usual seller')}</th>
                  <th>{t('Used for')}</th>
                  <th className="text-right">{t('Unpaid')}</th>
                  {/* Hidden on narrow windows (e.g. 1366 px laptops) so the table fits; shown on the material page. */}
                  <th className="hidden min-[1440px]:table-cell">{t('Last order')}</th>
                  <th className="col-actions w-28" />
                </tr>
              </thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.id} className="row-link" onClick={() => navigate(`/materials/${m.id}`)}>
                    <td className="max-w-[16rem]">
                      <div className="truncate font-medium text-slate-900">{m.name}</div>
                      <div className="truncate text-xs text-slate-500">
                        {m.category ?? t('No category')} · {t('per {unit}', { unit: m.unit })}
                      </div>
                    </td>
                    <td className="num">
                      {m.currentPrice !== null ? (
                        <>
                          <span className="font-medium text-slate-900">{money(m.currentPrice, m.currencyId)}</span>
                          <PriceTrend current={m.currentPrice} previous={m.previousCurrencyId === m.currencyId ? m.previousPrice : null} />
                          <div className="whitespace-normal text-xs text-slate-400">{t('since {date}', { date: keepTogether(f.date(m.priceDate)) })}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="num">
                      <span className={cn('font-medium', m.stockQty < 0 ? 'text-rose-600' : 'text-slate-800')}>
                        {f.qty(m.stockQty)} {m.unit}
                      </span>
                      {m.lastCountDate && (
                        <div className="whitespace-normal text-xs text-slate-400">{t('counted {date}', { date: keepTogether(f.date(m.lastCountDate)) })}</div>
                      )}
                    </td>
                    <td className="max-w-[12rem]">
                      <ContactCell name={m.supplierName} company={m.supplierCompany} phone={m.supplierPhone} />
                    </td>
                    <td className="max-w-[11rem]">
                      {m.serviceName ? (
                        <span className="flex items-center gap-1.5" title={m.serviceType === 'restaurant' ? t('Restaurant service') : undefined}>
                          {m.serviceType === 'restaurant' && <UtensilsCrossed size={14} className="shrink-0 text-violet-600" />}
                          <span className="truncate">{m.serviceName}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">{t('General')}</span>
                      )}
                    </td>
                    <td className={cn('num', m.unpaidTotal > 0 ? 'font-medium text-rose-700' : 'text-slate-400')}>
                      {m.unpaidTotal > 0 ? mainMoney(m.unpaidTotal) : '—'}
                    </td>
                    <td className="hidden whitespace-nowrap text-slate-600 min-[1440px]:table-cell">{m.lastOrderDate ? f.date(m.lastOrderDate) : '—'}</td>
                    <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-0.5">
                        <IconButton icon={ShoppingCart} tone="brand" label={t('New order of this material')} onClick={() => actions.newPurchase({ materialId: m.id })} />
                        <IconButton icon={Pencil} label={t('Edit material')} onClick={() => onEdit(m)} />
                        <IconButton icon={Trash2} label={t('Delete material')} tone="danger" onClick={() => void remove(m)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">
        {t('Estimated stock: last stock count + bought since − used in sales. Restaurant materials are not reduced per sale, so count their stock regularly.')}
      </p>
    </div>
  );
}

function OrdersList() {
  const mainMoney = useMainMoney();
  const { get, main } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const exportCsv = useCsvExport();
  const [range, setRange] = useDateRange('orders', 'last_3_months');
  const [search, setSearch] = useSessionState('orders:search', '');
  const [status, setStatus] = useSessionState<StatusFilter>('orders:status', 'all');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const query = useMemo(() => ({ from: range.from, to: range.to, search: q, status }), [range.from, range.to, q, status]);
  useEffect(() => setPage(1), [query]);
  const { data, error, loading, reload } = useQuery(() => api('purchases.list', { ...query, page, pageSize: 50 }), [query, page]);

  // Totals in the main currency: each order at its own exchange rate.
  const summary = data?.summary;

  const doExport = async () => {
    const all = await api('purchases.list', { ...query, page: 1, pageSize: 100000 });
    await exportCsv(
      t('Material orders {from} to {to}', { from: range.from, to: range.to }),
      [
        t('Date'),
        t('Material'),
        t('Quantity'),
        t('Unit'),
        t('Currency'),
        t('Exchange rate'),
        t('Price per unit'),
        t('Total'),
        t('Total in {code}', { code: main?.code ?? '' }),
        t('Amount paid'),
        t('Still owed'),
        t('Status'),
        t('Seller'),
        t('Company'),
        t('Seller phone'),
        t('Used for'),
        t('Payment method'),
        t('Pay-by date'),
        t('Invoice / reference no.'),
      ],
      all.rows.map((p) => [
        p.orderDate,
        p.materialName,
        p.quantity,
        p.unit,
        get(p.currencyId)?.code ?? '',
        p.rate,
        centsToNumber(p.unitCost),
        centsToNumber(p.total),
        (() => {
          const inMain = toMain(p.total, p.rate);
          return inMain === null ? null : centsToNumber(inMain);
        })(),
        centsToNumber(p.paid),
        centsToNumber(p.balance),
        p.overdue ? t('Overdue') : p.status === 'paid' ? t('Paid') : p.status === 'partial' ? t('Partly paid') : t('Not paid'),
        p.supplierName,
        p.supplierCompany,
        p.supplierPhone,
        p.serviceName,
        p.paymentMethod,
        p.dueDate,
        p.reference,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <DateRangePicker value={range} onChange={setRange} />
        <SearchInput value={search} onChange={setSearch} placeholder={t('Search material, seller, invoice…')} className="w-72" />
        <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label={t('Payment status')}>
          <option value="all">{t('Any payment status')}</option>
          <option value="paid">{t('Paid')}</option>
          <option value="partial">{t('Partly paid')}</option>
          <option value="unpaid">{t('Not paid')}</option>
          <option value="open">{t('Not fully paid')}</option>
        </Select>
        <Button className="ml-auto" icon={Download} disabled={!data?.total} onClick={() => void doExport()}>
          {t('Export to Excel')}
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <StatCard
          label={t('Orders')}
          value={summary ? summary.count : '—'}
          sub={`${f.date(range.from)} – ${f.date(range.to)}`}
          icon={ShoppingCart}
        />
        <StatCard
          label={t('Total bought')}
          value={summary ? mainMoney(summary.total) : '—'}
          sub={summary ? t('{amount} paid', { amount: mainMoney(summary.paid) }) : undefined}
          icon={Package}
          tone="sky"
        />
        <StatCard
          label={t('Still to pay')}
          value={summary ? mainMoney(summary.balance) : '—'}
          sub={t('for these orders')}
          icon={Wallet}
          tone={summary && summary.balance > 0 ? 'red' : 'slate'}
        />
      </div>
      <MainCurrencyNote className="-mt-2" />
      <div className={cn('card overflow-hidden transition-opacity', loading && data && 'opacity-60')}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <LoadingBlock />
        ) : (
          <>
            <PurchasesTable
              rows={data.rows}
              empty={
                <EmptyState
                  icon={ShoppingCart}
                  title={t('No orders in this period')}
                  text={t('Record the materials you buy to follow prices, stock and what you owe.')}
                  action={
                    <Button variant="primary" icon={Plus} onClick={() => actions.newPurchase()}>
                      {t('New order')}
                    </Button>
                  }
                />
              }
            />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

function StockCounts({ onNew }: { onNew: () => void }) {
  const money = useMoney();
  const mainMoney = useMainMoney();
  const t = useT();
  const f = useFormat();
  const confirm = useConfirm();
  const toast = useToast();
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, error, reload } = useQuery(() => api('stock.list', {}), []);
  const { data: detail } = useQuery(() => (openId ? api('stock.get', openId) : Promise.resolve(null)), [openId]);

  const remove = async (id: number) => {
    const ok = await confirm({
      title: t('Delete this stock count?'),
      message: t('The food cost is then calculated from the counts before and after it.'),
      confirmText: t('Delete count'),
    });
    if (!ok) return;
    try {
      await api('stock.delete', id);
      toast.success(t('Stock count deleted'));
      if (openId === id) setOpenId(null);
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      <Hint icon={ClipboardList}>
        <b>{t('Why count stock?')}</b>{' '}
        {t('In a restaurant you cannot know how much of each ingredient every dish uses. Instead, count what is left at the end of each week or month.')}{' '}
        {t('The food cost of the period is then: stock at the start + purchases − stock at the end. This is the standard method in restaurant accounting.')}
      </Hint>
      <div className="flex justify-end">
        <Button variant="primary" icon={Plus} onClick={onNew}>
          {t('New stock count')}
        </Button>
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <LoadingBlock />
      ) : data.length === 0 ? (
        <div className="card">
          <EmptyState icon={ClipboardList} title={t('No stock counts yet')} text={t('Make your first count at the end of this week or month.')} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title={t('Counts')} flush>
            <table className="table-base">
              <thead>
                <tr>
                  <th>{t('Date')}</th>
                  <th>{t('Restaurant')}</th>
                  <th className="text-right">{t('Materials')}</th>
                  <th className="text-right">{t('Value')}</th>
                  <th className="col-actions w-12" />
                </tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className={cn('row-link', openId === c.id && 'bg-brand-50/60')} onClick={() => setOpenId(c.id)}>
                    <td className="whitespace-nowrap font-medium text-slate-900">{f.date(c.countDate)}</td>
                    <td>{c.serviceName}</td>
                    <td className="num">{c.lineCount}</td>
                    <td className="num font-medium">{mainMoney(c.value)}</td>
                    <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                      <IconButton icon={Trash2} label={t('Delete count')} tone="danger" onClick={() => void remove(c.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title={detail ? t('Count of {date}', { date: f.date(detail.countDate) }) : t('Count details')} subtitle={detail?.notes ?? undefined} flush>
            {!detail ? (
              <p className="px-5 pb-5 text-sm text-slate-500">{t('Click a count to see what was counted.')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>{t('Material')}</th>
                      <th className="text-right">{t('Last count')}</th>
                      <th className="text-right">{t('Bought since')}</th>
                      <th className="text-right">{t('Counted')}</th>
                      <th className="text-right" title={t('Last count + bought since − counted now')}>
                        {t('Used')}
                      </th>
                      <th className="text-right">{t('Value')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.lines.map((l) => (
                      <tr key={l.materialId}>
                        <td>{l.materialName}</td>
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
                        <td className="num font-medium text-slate-900">
                          {f.qty(l.quantity)} {l.unit}
                        </td>
                        <td className="num text-slate-600">
                          <UsedQty lastCount={l.lastCountQty} bought={l.purchasedSince} counted={l.quantity} unit={l.unit} />
                        </td>
                        <td className="num font-medium">
                          <MoneyMain cents={l.value} currencyId={l.currencyId} rate={l.rate} />
                          <div className="text-xs font-normal text-slate-400">
                            {t('{price} per {unit}', { price: money(l.unitCost, l.currencyId), unit: l.unit })}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5}>{t('Total value')}</td>
                      <td className="num">{mainMoney(detail.value)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
      {data && data.length > 0 && <MainCurrencyNote />}
    </div>
  );
}
