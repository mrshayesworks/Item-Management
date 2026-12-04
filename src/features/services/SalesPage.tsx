import { SERVICE_TYPES, type ServiceType } from '@shared/constants';
import type { StatusFilter } from '@shared/types';
import { Clock, Coins, Download, History, LayoutGrid, Pencil, Plus, ReceiptText, Trash2, UtensilsCrossed, Wrench } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/Button';
import { DateRangePicker, SearchInput, useDateRange } from '@/components/ui/DateRange';
import { Badge, Card, PageHeader, Pagination, StatCard, Tabs, TypeBadge } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { Select, Switch } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDebounced, useNewParam, useQuery, useSessionState, useTab } from '@/lib/hooks';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { Amounts } from '../shared/currency';
import { useServiceOptions } from '../shared/pickers';
import { SalesTable, centsToNumber, useCsvExport } from '../shared/tables';
import { ServiceForm } from './ServiceForm';

type Tab = 'history' | 'services';

export function SalesPage() {
  const t = useT();
  const [tab, setTab] = useTab<Tab>('history');
  const [isNew, clearNew] = useNewParam();
  const actions = useActions();
  const [serviceForm, setServiceForm] = useState<{ open: boolean; id?: number }>({ open: false });
  const { data: services } = useServiceOptions();

  useEffect(() => {
    if (!isNew) return;
    if (tab === 'history') actions.newSale();
    else setServiceForm({ open: true });
    clearNew();
  }, [isNew, tab, actions, clearNew]);

  return (
    <>
      <PageHeader
        title={t('Services & sales')}
        subtitle={t('Record what you sell, see your selling history and manage your services.')}
        icon={ReceiptText}
        actions={
          tab === 'history' ? (
            <Button variant="primary" icon={Plus} onClick={() => actions.newSale()}>
              {t('New sale')}
            </Button>
          ) : (
            <Button variant="primary" icon={Plus} onClick={() => setServiceForm({ open: true })}>
              {t('New service')}
            </Button>
          )
        }
      />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'history', label: t('Selling history'), icon: History },
          { value: 'services', label: t('Services'), icon: LayoutGrid, count: services?.filter((s) => s.isActive).length },
        ]}
      />
      {tab === 'history' ? (
        <SalesHistory />
      ) : (
        <ServicesCatalog onEdit={(id) => setServiceForm({ open: true, id })} onNew={() => setServiceForm({ open: true })} />
      )}
      <ServiceForm open={serviceForm.open} serviceId={serviceForm.id} onClose={() => setServiceForm({ open: false })} />
    </>
  );
}

function SalesHistory() {
  const money = useMoney();
  const { get: getCurrency } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const exportCsv = useCsvExport();
  const [range, setRange] = useDateRange('sales', 'last_1_month');
  const [search, setSearch] = useSessionState('sales:search', '');
  const [serviceId, setServiceId] = useSessionState<number | ''>('sales:service', '');
  const [type, setType] = useSessionState<ServiceType | 'all'>('sales:type', 'all');
  const [status, setStatus] = useSessionState<StatusFilter>('sales:status', 'all');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const { data: services } = useServiceOptions();

  const query = useMemo(
    () => ({ from: range.from, to: range.to, search: q, serviceId: serviceId || undefined, serviceType: type, status }),
    [range.from, range.to, q, serviceId, type, status],
  );
  useEffect(() => setPage(1), [query]);
  const { data, error, loading, reload } = useQuery(() => api('sales.list', { ...query, page, pageSize: 50 }), [query, page]);

  const statusText = (s: { status: string; overdue: boolean }) =>
    s.overdue ? t('Overdue') : s.status === 'paid' ? t('Paid') : s.status === 'partial' ? t('Partly paid') : t('Not paid');

  const doExport = async () => {
    const all = await api('sales.list', { ...query, page: 1, pageSize: 100000 });
    await exportCsv(
      t('Sales {from} to {to}', { from: range.from, to: range.to }),
      [
        t('Date'),
        t('Service'),
        t('Type'),
        t('Description'),
        t('Buyer'),
        t('Company'),
        t('Quantity'),
        // Every amount of a row is in the currency of its sale.
        t('Currency'),
        t('Price per unit'),
        t('Discount'),
        t('Total'),
        t('Material cost'),
        t('Profit'),
        t('Materials in other currencies'),
        t('Received'),
        t('Still owed'),
        t('Status'),
        t('Payment method'),
        t('Pay-by date'),
        t('Receipt / reference no.'),
      ],
      all.rows.map((s) => [
        s.saleDate,
        s.serviceName,
        s.serviceType === 'restaurant' ? t('Restaurant') : t('Normal'),
        s.description,
        s.buyerName,
        s.buyerCompany,
        s.quantity,
        getCurrency(s.currencyId)?.code ?? null,
        centsToNumber(s.unitPrice),
        centsToNumber(s.discount),
        centsToNumber(s.total),
        s.serviceType === 'normal' ? centsToNumber(s.materialCost) : null,
        s.serviceType === 'normal' ? centsToNumber(s.profit) : null,
        s.otherCosts.length ? s.otherCosts.map((c) => money(c.amount, c.currencyId)).join('; ') : null,
        centsToNumber(s.paid),
        centsToNumber(s.balance),
        statusText(s),
        s.paymentMethod,
        s.dueDate,
        s.reference,
      ]),
    );
  };

  // Totals by currency: amounts in different currencies are never added together.
  const summary = data?.summary;
  const list = (pick: (x: NonNullable<typeof summary>[number]) => number) =>
    (summary ?? []).map((x) => ({ currencyId: x.currencyId, amount: pick(x) }));
  const listText = (pick: (x: NonNullable<typeof summary>[number]) => number) =>
    list(pick)
      .map((a) => money(a.amount, a.currencyId))
      .join(' · ');
  const owed = list((x) => x.balance).filter((a) => a.amount !== 0);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <DateRangePicker value={range} onChange={setRange} />
        <SearchInput value={search} onChange={setSearch} placeholder={t('Search sales…')} className="w-56" />
        <Select className="w-48" value={serviceId} onChange={(e) => setServiceId(e.target.value ? Number(e.target.value) : '')} aria-label={t('Service')}>
          <option value="">{t('All services')}</option>
          {(services ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select className="w-40" value={type} onChange={(e) => setType(e.target.value as ServiceType | 'all')} aria-label={t('Type')}>
          <option value="all">{t('All types')}</option>
          {SERVICE_TYPES.map((st) => (
            <option key={st.value} value={st.value}>
              {t(st.short)}
            </option>
          ))}
        </Select>
        <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label={t('Payment status')}>
          <option value="all">{t('Any payment status')}</option>
          <option value="paid">{t('Paid')}</option>
          <option value="partial">{t('Partly paid')}</option>
          <option value="unpaid">{t('Not paid')}</option>
          <option value="open">{t('Not fully paid')}</option>
        </Select>
        <Button className="ml-auto" icon={Download} onClick={() => void doExport()} disabled={!data?.total}>
          {t('Export to Excel')}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={t('Sales')}
          value={summary ? summary.reduce((n, x) => n + x.count, 0) : '—'}
          sub={`${f.date(range.from)} – ${f.date(range.to)}`}
          icon={ReceiptText}
        />
        <StatCard
          label={t('Revenue')}
          value={summary ? <Amounts amounts={list((x) => x.total)} /> : '—'}
          sub={summary?.length ? t('{amount} received', { amount: listText((x) => x.paid) }) : undefined}
          tone="green"
          icon={Coins}
        />
        <StatCard
          label={t('Profit (normal services)')}
          value={summary ? <Amounts amounts={list((x) => x.profit)} /> : '—'}
          sub={summary?.length ? t('after {amount} of materials', { amount: listText((x) => x.materialCost) }) : undefined}
          tone="sky"
          icon={Wrench}
        />
        <StatCard
          label={t('Still to receive')}
          value={summary ? <Amounts amounts={owed} /> : '—'}
          sub={t('from these sales')}
          tone={owed.length ? 'red' : 'slate'}
          icon={Clock}
        />
      </div>

      <div className={cn('card overflow-hidden transition-opacity', loading && data && 'opacity-60')}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <LoadingBlock />
        ) : (
          <>
            <SalesTable
              rows={data.rows}
              empty={
                <EmptyState
                  icon={ReceiptText}
                  title={t('No sales in this period')}
                  text={t('Change the period or search, or record a new sale.')}
                  action={
                    <Button variant="primary" icon={Plus} onClick={() => actions.newSale()}>
                      {t('New sale')}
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

function ServicesCatalog({ onEdit, onNew }: { onEdit: (id: number) => void; onNew: () => void }) {
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useSessionState('services:inactive', false);
  const q = useDebounced(search);
  const { data, error, reload } = useQuery(() => api('services.list', { search: q, includeInactive: showInactive }), [q, showInactive]);

  const remove = async (id: number, name: string) => {
    const ok = await confirm({ title: t('Delete "{name}"?', { name }), message: t('This service will be removed.'), confirmText: t('Delete service') });
    if (!ok) return;
    try {
      await api('services.delete', id);
      toast.success(t('Service deleted'));
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <SearchInput value={search} onChange={setSearch} placeholder={t('Search services…')} className="w-72" />
        <Switch checked={showInactive} onChange={setShowInactive} label={t('Show services no longer offered')} />
      </div>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <LoadingBlock />
      ) : data.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={LayoutGrid}
            title={q ? t('No service found') : t('No services yet')}
            text={t('Add the services you sell. Choose “Restaurant” for food sold without tracking each customer.')}
            action={
              <Button variant="primary" icon={Plus} onClick={onNew}>
                {t('New service')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {data.map((s) => (
            <Card key={s.id} className={cn('flex flex-col transition hover:shadow-md', !s.isActive && 'opacity-70')} bodyClassName="flex flex-1 flex-col">
              <div className="flex items-start gap-3">
                <div
                  className={cn(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                    s.type === 'restaurant' ? 'bg-violet-50 text-violet-600' : 'bg-brand-50 text-brand-600',
                  )}
                >
                  {s.type === 'restaurant' ? <UtensilsCrossed size={21} /> : <Wrench size={21} />}
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="block max-w-full truncate text-left text-base font-semibold text-slate-900 hover:text-brand-700"
                    onClick={() => navigate(`/services/${s.id}`)}
                  >
                    {s.name}
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <TypeBadge type={s.type} />
                    {s.category && <Badge>{s.category}</Badge>}
                    {!s.isActive && <Badge tone="amber">{t('Not offered')}</Badge>}
                  </div>
                </div>
                <IconButton icon={Pencil} label={t('Edit service')} onClick={() => onEdit(s.id)} />
                <IconButton icon={Trash2} label={t('Delete service')} tone="danger" onClick={() => void remove(s.id, s.name)} />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">{t('Price')}</div>
                  <div className="font-semibold text-slate-900">
                    {s.defaultPrice ? money(s.defaultPrice, s.currencyId) : '—'}
                    {s.unit && s.defaultPrice ? <span className="font-normal text-slate-500"> / {s.unit}</span> : null}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('This month')}</div>
                  <div className="font-semibold text-slate-900">
                    <Amounts amounts={s.monthRevenue} empty={money(0, s.currencyId)} />
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('Sales (all time)')}</div>
                  <div className="font-semibold text-slate-900">{s.salesCount}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-1 items-end justify-between gap-2 text-xs text-slate-500">
                <span>
                  {s.lastSaleDate ? t('Last sale {date}', { date: f.date(s.lastSaleDate) }) : t('No sales yet')}
                  {s.type === 'normal' && s.materialsCount > 0 ? ` · ${t('Usual materials: {count}', { count: s.materialsCount })}` : ''}
                </span>
                {s.isActive && (
                  <Button size="sm" variant="soft" icon={Plus} onClick={() => actions.newSale({ serviceId: s.id })}>
                    {t('Sale')}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
