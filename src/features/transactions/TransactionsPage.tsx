import { PAYMENT_METHODS, paymentMethodLabel, type PaymentMethod } from '@shared/constants';
import { sumByCurrency } from '@shared/money';
import type { CurrencyReport, Direction, OpenBill, PaymentKind } from '@shared/types';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Download, FileClock, HandCoins, Plus, Scale, Wallet } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { ChartCard, SERIES } from '@/components/ui/Charts';
import { DateRangePicker, GroupBySelect, SearchInput, resolveGroupBy, useDateRange, type GroupChoice } from '@/components/ui/DateRange';
import { Badge, Card, MethodLabel, PageHeader, Pagination, StatCard, Tabs, TypeBadge } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/Feedback';
import { Select } from '@/components/ui/Form';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCompactMoney, useCurrencies, useMoney } from '@/lib/currencies';
import { useDebounced, useQuery, useSessionState, useTab } from '@/lib/hooks';
import { GROUP_WORDS, useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { ContactCell } from '../shared/contact';
import { CurrencyTabs } from '../shared/currency';
import { LedgerTable, centsToNumber, useCsvExport } from '../shared/tables';

type Tab = 'ledger' | 'bills';

/** The currencies a report can be switched to; also the one it is in, when that one has no records in the period. */
function currencyChoices(report: CurrencyReport): number[] {
  return report.currencies.includes(report.currencyId) ? report.currencies : [...report.currencies, report.currencyId];
}

/**
 * Opens Transactions → All payments showing only the other income (in) or the other expenses (out) of a period,
 * for example from the profit and loss of the Analysis screen. Each line opens to be changed or deleted.
 */
export function showOtherPayments(navigate: NavigateFunction, direction: Direction, from: string, to: string): void {
  const remember = (key: string, value: unknown) => {
    try {
      sessionStorage.setItem(`im:${key}`, JSON.stringify(value));
    } catch {
      /* storage unavailable: the list opens with its usual filters */
    }
  };
  remember('ledger:kind', 'other');
  remember('ledger:direction', direction);
  remember('ledger:method', 'all');
  remember('ledger:search', '');
  remember('range:tx', { preset: 'custom', from, to });
  navigate('/transactions');
}

export function TransactionsPage() {
  const formatMoney = useMoney();
  const compactMoney = useCompactMoney();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  const [tab, setTab] = useTab<Tab>('ledger');
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== 'bills') return undefined;
    const timer = setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(timer);
  }, [tab]);
  const [range, setRange] = useDateRange('tx', 'this_month');
  const [group, setGroup] = useSessionState<GroupChoice>('tx:group', 'auto');
  // The summary is in one currency at a time (amounts in different currencies are never added together).
  const [currency, setCurrency] = useSessionState<number | null>('tx:currency', null);
  const groupBy = resolveGroupBy(group, range);
  const { data: s, error, loading, reload } = useQuery(
    () => api('payments.summary', { from: range.from, to: range.to, groupBy, currencyId: currency }),
    [range.from, range.to, groupBy, currency],
  );
  // Every amount of the summary is in its currency.
  const money = (cents: number) => formatMoney(cents, s?.currencyId);
  const compact = (cents: number) => compactMoney(cents, s?.currencyId);

  const chart = useMemo(
    () => ({
      labels: (s?.series ?? []).map((b) => f.bucket(b.key, groupBy)),
      series: [
        { label: t('Money in'), values: (s?.series ?? []).map((b) => b.moneyIn), color: SERIES.blue },
        { label: t('Money out'), values: (s?.series ?? []).map((b) => b.moneyOut), color: SERIES.orange },
      ],
    }),
    [s?.series, f, groupBy, t],
  );

  return (
    <>
      <PageHeader
        title={t('Transactions')}
        subtitle={t('All money in and out: payments for sales, for material orders, and other income and expenses.')}
        icon={Wallet}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => actions.newOther('out')}>
            {t('Other income / expense')}
          </Button>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <DateRangePicker value={range} onChange={setRange} />
        <GroupBySelect value={group} onChange={setGroup} />
        {s && <CurrencyTabs value={s.currencyId} currencies={currencyChoices(s)} onChange={setCurrency} />}
      </div>

      {error && !s ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !s ? (
        <LoadingBlock />
      ) : (
        <div className={cn('space-y-5 transition-opacity', loading && 'opacity-60')}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
            <StatCard
              label={t('Money in')}
              value={money(s.totals.moneyIn)}
              sub={t('{sales} from sales · {other} other', { sales: money(s.totals.salesIn), other: money(s.totals.otherIn) })}
              icon={ArrowDownLeft}
              tone="green"
            />
            <StatCard
              label={t('Money out')}
              value={money(s.totals.moneyOut)}
              sub={t('{materials} materials · {other} other', { materials: money(s.totals.purchasesOut), other: money(s.totals.otherOut) })}
              icon={ArrowUpRight}
              tone="red"
            />
            <StatCard
              label={t('Net cash flow')}
              value={<span className={s.totals.net < 0 ? 'text-rose-700' : ''}>{money(s.totals.net)}</span>}
              sub={t('money in − money out')}
              icon={Scale}
              tone="brand"
            />
            <StatCard
              label={t('Customers owe you')}
              value={money(s.receivable)}
              sub={s.overdueReceivable ? t('{amount} overdue', { amount: money(s.overdueReceivable) }) : t('nothing overdue')}
              icon={HandCoins}
              tone={s.overdueReceivable ? 'amber' : 'slate'}
              onClick={() => setTab('bills')}
            />
            <StatCard
              label={t('You owe sellers')}
              value={money(s.payable)}
              sub={s.overduePayable ? t('{amount} overdue', { amount: money(s.overduePayable) }) : t('nothing overdue')}
              icon={FileClock}
              tone={s.overduePayable ? 'red' : 'slate'}
              onClick={() => setTab('bills')}
            />
          </div>

          <ChartCard
            title={t('Money in and out')}
            subtitle={t(GROUP_WORDS[groupBy])}
            type="bar"
            labels={chart.labels}
            series={chart.series}
            format={money}
            axisFormat={compact}
            height={250}
          />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card title={t('By payment method')} flush>
              {s.byMethod.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-500">{t('No payments in this period.')}</p>
              ) : (
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>{t('Method')}</th>
                      <th className="text-right">{t('In')}</th>
                      <th className="text-right">{t('Out')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.byMethod.map((m) => (
                      <tr key={m.method}>
                        <td>
                          <MethodLabel method={m.method} />
                        </td>
                        <td className="num text-emerald-700">{m.moneyIn ? money(m.moneyIn) : '—'}</td>
                        <td className="num text-rose-700">{m.moneyOut ? money(m.moneyOut) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title={t('By service')} flush>
              {s.byService.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-500">{t('No payments in this period.')}</p>
              ) : (
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>{t('Service')}</th>
                      <th className="text-right">{t('In')}</th>
                      <th className="text-right">{t('Out')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.byService.map((r) => (
                      <tr key={r.serviceId ?? 'none'}>
                        <td className="max-w-[12rem]">
                          <span className="flex items-center gap-1.5">
                            <span className={cn('truncate', !r.serviceId && 'text-slate-500')}>{r.serviceName}</span>
                            {r.serviceType === 'restaurant' && <TypeBadge type="restaurant" />}
                          </span>
                        </td>
                        <td className="num text-emerald-700">{r.moneyIn ? money(r.moneyIn) : '—'}</td>
                        <td className="num text-rose-700">{r.moneyOut ? money(r.moneyOut) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title={t('Other income & expenses')} subtitle={t('By category')} flush>
              {s.byCategory.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-500">{t('No other income or expenses in this period.')}</p>
              ) : (
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>{t('Category')}</th>
                      <th className="text-right">{t('Amount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.byCategory.map((c) => (
                      <tr key={`${c.direction}-${c.category}`}>
                        <td>
                          <span className="flex items-center gap-1.5">
                            {c.direction === 'in' ? <ArrowDownLeft size={14} className="text-emerald-600" /> : <ArrowUpRight size={14} className="text-rose-600" />}
                            {c.category}
                          </span>
                        </td>
                        <td className={cn('num', c.direction === 'in' ? 'text-emerald-700' : 'text-rose-700')}>
                          {c.direction === 'in' ? '+' : '−'}
                          {money(c.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </div>
      )}

      <div ref={tabsRef} className="scroll-mt-4">
        <Tabs
          className="mb-5 mt-8"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'ledger', label: t('All payments'), icon: Wallet },
            { value: 'bills', label: t('Unpaid bills'), icon: FileClock },
          ]}
        />
      </div>
      {tab === 'ledger' ? <Ledger from={range.from} to={range.to} /> : <UnpaidBills />}
    </>
  );
}

function Ledger({ from, to }: { from: string; to: string }) {
  const exportCsv = useCsvExport();
  const t = useT();
  const [search, setSearch] = useSessionState('ledger:search', '');
  const [direction, setDirection] = useSessionState<Direction | 'all'>('ledger:direction', 'all');
  const [kind, setKind] = useSessionState<PaymentKind | 'all'>('ledger:kind', 'all');
  const [method, setMethod] = useSessionState<PaymentMethod | 'all'>('ledger:method', 'all');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const money = useMoney();
  const { get, defaultId } = useCurrencies();
  const query = useMemo(() => ({ from, to, search: q, direction, kind, method }), [from, to, q, direction, kind, method]);
  useEffect(() => setPage(1), [query]);
  const { data, error, loading, reload } = useQuery(() => api('payments.list', { ...query, page, pageSize: 50 }), [query, page]);
  // Totals by currency, one line each (0 in the default currency when nothing is found).
  const totals = data?.totals.length ? data.totals : [{ currencyId: defaultId, moneyIn: 0, moneyOut: 0 }];

  const doExport = async () => {
    const all = await api('payments.list', { ...query, page: 1, pageSize: 100000 });
    await exportCsv(
      t('Payments {from} to {to}', { from, to }),
      [
        t('Date'),
        t('In / out'),
        t('Type'),
        t('Description'),
        t('Contact'),
        t('Company'),
        t('Service'),
        t('Method'),
        t('Amount'),
        t('Currency'),
        t('Category'),
        t('Note'),
      ],
      all.rows.map((r) => [
        r.paymentDate,
        r.direction === 'in' ? t('In') : t('Out'),
        r.kind === 'sale' ? t('Sale') : r.kind === 'purchase' ? t('Material order') : t('Other'),
        r.description,
        r.contactName,
        r.contactCompany,
        r.serviceName,
        t(paymentMethodLabel(r.method)),
        centsToNumber(r.direction === 'in' ? r.amount : -r.amount),
        get(r.currencyId)?.code ?? '',
        r.category,
        r.note,
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} placeholder={t('Search contact, service, note…')} className="w-72" />
        <Select className="w-40" value={direction} onChange={(e) => setDirection(e.target.value as Direction | 'all')} aria-label={t('In / out')}>
          <option value="all">{t('In and out')}</option>
          <option value="in">{t('Money in')}</option>
          <option value="out">{t('Money out')}</option>
        </Select>
        <Select className="w-48" value={kind} onChange={(e) => setKind(e.target.value as PaymentKind | 'all')} aria-label={t('Type')}>
          <option value="all">{t('All types')}</option>
          <option value="sale">{t('Sales')}</option>
          <option value="purchase">{t('Material orders')}</option>
          <option value="other">{t('Other income / expenses')}</option>
        </Select>
        <Select className="w-44" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | 'all')} aria-label={t('Method')}>
          <option value="all">{t('All methods')}</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {t(m.label)}
            </option>
          ))}
        </Select>
        {data && (
          <span className="ml-2 flex flex-col text-sm text-slate-500">
            {totals.map((x) => (
              <span key={x.currencyId}>
                {t('In')} <b className="text-emerald-700">{money(x.moneyIn, x.currencyId)}</b> · {t('Out')}{' '}
                <b className="text-rose-700">{money(x.moneyOut, x.currencyId)}</b>
              </span>
            ))}
          </span>
        )}
        <Button className="ml-auto" icon={Download} disabled={!data?.total} onClick={() => void doExport()}>
          {t('Export to Excel')}
        </Button>
      </div>
      <div className={cn('card overflow-hidden transition-opacity', loading && data && 'opacity-60')}>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <LoadingBlock />
        ) : (
          <>
            <LedgerTable rows={data.rows} />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

function BillsTable({ bills, inbound }: { bills: OpenBill[]; inbound: boolean }) {
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  if (!bills.length) {
    return (
      <EmptyState
        icon={HandCoins}
        title={inbound ? t('Nobody owes you money') : t('You owe nothing')}
        text={inbound ? t('All sales are fully paid.') : t('All material orders are fully paid.')}
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th>{t('Date')}</th>
            <th>{t('What')}</th>
            <th>{inbound ? t('Buyer') : t('Seller')}</th>
            <th>{t('Pay by')}</th>
            <th className="text-right">{t('Still owed')}</th>
            <th className="col-actions w-32" />
          </tr>
        </thead>
        <tbody>
          {bills.map((b) => (
            <tr
              key={`${b.kind}-${b.id}`}
              className="row-link"
              onClick={() => (b.kind === 'sale' ? actions.openSale(b.id) : actions.openPurchase(b.id))}
            >
              <td className="whitespace-nowrap text-slate-600">{f.date(b.date)}</td>
              <td className="max-w-[16rem]">
                <div className="truncate font-medium text-slate-900">{b.description}</div>
                <div className="text-xs text-slate-500">
                  {t('{paid} of {total} paid', { paid: money(b.paid, b.currencyId), total: money(b.total, b.currencyId) })}
                </div>
              </td>
              <td className="max-w-[12rem]">
                <ContactCell name={b.contactName} company={b.contactCompany} phone={b.contactPhone} />
              </td>
              <td className="whitespace-nowrap">
                {b.overdue ? (
                  <Badge tone="red" icon={AlertTriangle}>
                    {f.date(b.dueDate)}
                  </Badge>
                ) : b.dueDate ? (
                  f.date(b.dueDate)
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </td>
              <td className="num font-semibold text-slate-900">{money(b.balance, b.currencyId)}</td>
              <td onClick={(e) => e.stopPropagation()} className="col-actions text-right">
                <Button size="sm" variant="success" icon={HandCoins} onClick={() => actions.addPayment(b.kind === 'sale' ? { saleId: b.id } : { purchaseId: b.id })}>
                  {inbound ? t('Receive') : t('Pay')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UnpaidBills() {
  const money = useMoney();
  const { list: currencies, defaultId } = useCurrencies();
  const t = useT();
  const { data, error, reload } = useQuery(() => api('payments.openBills'), []);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  /** What is still owed, added up currency by currency (never across currencies), the default currency first. */
  const sum = (list: OpenBill[]): string => {
    const rank = (id: number) => {
      const i = currencies.findIndex((c) => c.id === id);
      return i < 0 ? currencies.length : i;
    };
    const totals = sumByCurrency(list.map((b) => ({ currencyId: b.currencyId, amount: b.balance }))).sort(
      (a, b) => rank(a.currencyId) - rank(b.currencyId),
    );
    return totals.length ? totals.map((a) => money(a.amount, a.currencyId)).join(' · ') : money(0, defaultId);
  };
  return (
    // One table under the other at every width: side by side, the amounts and the Pay/Receive buttons did not fit.
    <div className="grid grid-cols-1 gap-5">
      <Card
        title={t('Customers owe you')}
        subtitle={t('Unpaid sales: {count} · {amount}', { count: data.receivables.length, amount: sum(data.receivables) })}
        flush
      >
        <BillsTable bills={data.receivables} inbound />
      </Card>
      <Card
        title={t('You owe sellers')}
        subtitle={t('Unpaid orders: {count} · {amount}', { count: data.payables.length, amount: sum(data.payables) })}
        flush
      >
        <BillsTable bills={data.payables} inbound={false} />
      </Card>
    </div>
  );
}
