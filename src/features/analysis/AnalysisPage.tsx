import { FOOD_COST_BENCHMARK, paymentMethodLabel } from '@shared/constants';
import type { GroupBy } from '@shared/dates';
import { msg } from '@shared/i18n';
import type { AnalysisOverview, CostMethod, CurrencyReport, RestaurantAnalysis } from '@shared/types';
import {
  BarChart3,
  CalendarDays,
  ChefHat,
  ChevronRight,
  ClipboardList,
  Coins,
  Info,
  LayoutGrid,
  PieChart,
  Plus,
  ReceiptText,
  ShoppingBasket,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { ChartCard, FoodCostMeter, RankedBars, SERIES, SegmentedBar } from '@/components/ui/Charts';
import { DateRangePicker, GroupBySelect, resolveGroupBy, useDateRange, type GroupChoice } from '@/components/ui/DateRange';
import { Badge, Card, Hint, PageHeader, StatCard, Tabs, TypeBadge } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/Feedback';
import { SegmentedControl } from '@/components/ui/Form';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCompactMoney, useMoney } from '@/lib/currencies';
import { useQuery, useSessionState, useTab } from '@/lib/hooks';
import { GROUP_WORDS, useFormat, useT } from '@/lib/i18n';
import { StockCountForm } from '../materials/StockForms';
import { Amounts, CurrencyTabs } from '../shared/currency';
import { useServiceOptions } from '../shared/pickers';
import { showOtherPayments } from '../transactions/TransactionsPage';

type Tab = 'overview' | 'services' | 'restaurant';
/** The period of the reports, and their currency (null: the default currency). */
type Period = { from: string; to: string; groupBy: GroupBy; currencyId: number | null };

/** The currencies a report can be switched to; also the one it is in, when that one has no records in the period. */
function currencyChoices(report: CurrencyReport): number[] {
  return report.currencies.includes(report.currencyId) ? report.currencies : [...report.currencies, report.currencyId];
}

const COST_METHOD_TEXT: Record<CostMethod, string> = {
  usage: msg('Materials recorded on each sale'),
  inventory: msg('Opening stock + purchases − closing stock'),
  purchases: msg('Purchases linked to the service (no stock counts)'),
};

const COST_METHOD_SHORT: Record<CostMethod, string> = {
  usage: msg('used'),
  inventory: msg('stock counts'),
  purchases: msg('purchases'),
};

export function AnalysisPage() {
  const t = useT();
  const [tab, setTab] = useTab<Tab>('overview');
  const [range, setRange] = useDateRange('analysis', 'this_month');
  const [group, setGroup] = useSessionState<GroupChoice>('analysis:group', 'auto');
  // Every report is in one currency at a time (amounts in different currencies are never added together).
  const [currency, setCurrency] = useSessionState<number | null>('analysis:currency', null);
  const groupBy = resolveGroupBy(group, range);
  const period = useMemo<Period>(
    () => ({ from: range.from, to: range.to, groupBy, currencyId: currency }),
    [range.from, range.to, groupBy, currency],
  );
  const { data, error, loading, reload } = useQuery(() => api('analysis.overview', period), [period]);
  const { data: services } = useServiceOptions();
  const restaurants = (services ?? []).filter((s) => s.type === 'restaurant');

  return (
    <>
      <PageHeader title={t('Analysis')} subtitle={t('How much you earn and spend, for each service, by day, week, month or year.')} icon={BarChart3} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <DateRangePicker value={range} onChange={setRange} />
        <GroupBySelect value={group} onChange={setGroup} />
        {/* The same currency for the three tabs: they all list the currencies used in the period. */}
        {data && <CurrencyTabs value={data.currencyId} currencies={currencyChoices(data)} onChange={setCurrency} />}
      </div>
      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: t('Overview'), icon: PieChart },
          { value: 'services', label: t('By service'), icon: LayoutGrid },
          { value: 'restaurant', label: t('Restaurant'), icon: UtensilsCrossed, count: restaurants.length || undefined },
        ]}
      />
      {tab === 'restaurant' ? (
        <RestaurantTab period={period} restaurants={restaurants} />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <LoadingBlock />
      ) : (
        <div className={cn('transition-opacity', loading && 'opacity-60')}>
          {tab === 'overview' ? <OverviewTab data={data} /> : <ServicesTab data={data} />}
        </div>
      )}
    </>
  );
}

function PnlRow({
  label,
  value,
  hint,
  strong,
  sign,
  onOpen,
  openLabel,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
  sign?: '+' | '−' | '=';
  /** Makes the label a link to the records behind the amount. */
  onOpen?: () => void;
  openLabel?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 py-2.5', strong && 'border-t border-slate-200')}>
      <div className="min-w-0">
        <div className={cn('flex items-center gap-2', strong ? 'font-semibold text-slate-900' : 'text-slate-700')}>
          {sign && <span className="w-3 text-center text-slate-400">{sign}</span>}
          {onOpen ? (
            <button type="button" onClick={onOpen} title={openLabel} className="group inline-flex items-center gap-0.5 text-left text-brand-700 hover:underline">
              {label}
              <ChevronRight size={15} className="shrink-0 opacity-60 group-hover:opacity-100" aria-hidden />
            </button>
          ) : (
            label
          )}
        </div>
        {hint && <div className="ml-5 text-xs text-slate-500">{hint}</div>}
      </div>
      <div className={cn('whitespace-nowrap tabular-nums', strong ? 'text-lg font-semibold text-slate-900' : 'text-slate-800')}>{value}</div>
    </div>
  );
}

function OverviewTab({ data }: { data: AnalysisOverview }) {
  const formatMoney = useMoney();
  const compactMoney = useCompactMoney();
  // Every amount of the report is in its currency.
  const money = (cents: number) => formatMoney(cents, data.currencyId);
  const compact = (cents: number) => compactMoney(cents, data.currencyId);
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const tot = data.totals;
  const chart = useMemo(
    () => ({
      labels: data.series.map((s) => f.bucket(s.key, data.period.groupBy)),
      series: [
        { label: t('Revenue'), values: data.series.map((s) => s.revenue), color: SERIES.blue },
        { label: t('Material cost'), values: data.series.map((s) => s.materialCost), color: SERIES.orange },
        { label: t('Gross profit'), values: data.series.map((s) => s.grossProfit), color: SERIES.aqua },
      ],
    }),
    [data.series, data.period.groupBy, f, t],
  );
  const normal = data.byType.find((b) => b.type === 'normal');
  const restaurant = data.byType.find((b) => b.type === 'restaurant');

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label={t('Revenue')} value={money(tot.revenue)} sub={t('Sales: {count}', { count: tot.salesCount })} icon={ReceiptText} />
        <StatCard
          label={t('Material cost')}
          value={money(tot.materialCost)}
          sub={tot.revenue ? t('{percent} of revenue', { percent: f.pct(tot.materialCost / tot.revenue) }) : t('materials used')}
          icon={ShoppingBasket}
          tone="amber"
        />
        <StatCard
          label={t('Gross profit')}
          value={money(tot.grossProfit)}
          sub={tot.margin !== null ? t('{percent} margin', { percent: f.pct(tot.margin) }) : '—'}
          icon={TrendingUp}
          tone="green"
        />
        <StatCard
          label={t('Net profit')}
          value={<span className={tot.netProfit < 0 ? 'text-rose-700' : ''}>{money(tot.netProfit)}</span>}
          sub={t('after other income and expenses')}
          icon={Coins}
          tone="violet"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <Card title={t('Profit and loss')} subtitle={`${f.date(data.period.from)} – ${f.date(data.period.to)}`}>
          <PnlRow label={t('Revenue (sales)')} value={money(tot.revenue)} />
          <PnlRow sign="−" label={t('Cost of materials used')} value={money(tot.materialCost)} hint={t('Normal: materials on each sale · Restaurant: food cost')} />
          <PnlRow sign="=" strong label={t('Gross profit')} value={money(tot.grossProfit)} />
          <PnlRow
            sign="+"
            label={t('Other income')}
            value={money(tot.otherIncome)}
            onOpen={() => showOtherPayments(navigate, 'in', data.period.from, data.period.to)}
            openLabel={t('See all')}
          />
          <PnlRow
            sign="−"
            label={t('Other expenses')}
            value={money(tot.otherExpenses)}
            hint={t('Rent, salaries, electricity…')}
            onOpen={() => showOtherPayments(navigate, 'out', data.period.from, data.period.to)}
            openLabel={t('See all')}
          />
          <PnlRow sign="=" strong label={t('Net profit')} value={money(tot.netProfit)} />
          <div className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <div className="flex justify-between gap-2">
              <span>{t('Materials bought in this period')}</span>
              <b className="tabular-nums text-slate-800">{money(tot.purchased)}</b>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t('Cash received / paid')}</span>
              <b className="tabular-nums text-slate-800">
                {money(tot.moneyIn)} / {money(tot.moneyOut)}
              </b>
            </div>
          </div>
        </Card>
        <ChartCard
          title={t('Revenue, material cost and gross profit')}
          subtitle={t(GROUP_WORDS[data.period.groupBy])}
          type="line"
          labels={chart.labels}
          series={chart.series}
          format={money}
          axisFormat={compact}
          height={290}
          footnote={t('In this chart, restaurant material cost per period uses the purchases of that period. Totals use stock counts when available.')}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card title={t('Normal services and restaurant')} subtitle={t('Share of revenue')}>
          <SegmentedBar
            parts={[
              { label: t('Normal services'), value: normal?.revenue ?? 0, color: SERIES.blue },
              { label: t('Restaurant'), value: restaurant?.revenue ?? 0, color: SERIES.orange },
            ]}
          />
          <table className="table-base mt-4">
            <thead>
              <tr>
                <th>{t('Type')}</th>
                <th className="text-right">{t('Revenue')}</th>
                <th className="text-right">{t('Material cost')}</th>
                <th className="text-right">{t('Gross profit')}</th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: 'normal', label: t('Normal services'), row: normal, color: SERIES.blue },
                { key: 'restaurant', label: t('Restaurant'), row: restaurant, color: SERIES.orange },
              ].map(({ key, label, row, color }) => (
                <tr key={key}>
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-[3px]" style={{ background: color }} />
                      {label}
                      <span className="text-xs text-slate-400">{t('Sales: {count}', { count: row?.salesCount ?? 0 })}</span>
                    </span>
                  </td>
                  <td className="num">{money(row?.revenue ?? 0)}</td>
                  <td className="num">{money(row?.materialCost ?? 0)}</td>
                  <td className="num font-medium">{money(row?.grossProfit ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title={t('Materials you spent the most on')} subtitle={t('Orders in this period')}>
          <RankedBars
            format={money}
            items={data.topMaterials.map((m) => ({
              key: m.materialId,
              label: m.materialName,
              value: m.amount,
              sub: `${f.qty(m.quantity)} ${m.unit} · ${f.pct(m.share, 0)}`,
              onClick: () => navigate(`/materials/${m.materialId}`),
            }))}
            emptyText={t('No material orders in this period.')}
          />
        </Card>
      </div>
    </div>
  );
}

function ServicesTab({ data }: { data: AnalysisOverview }) {
  const formatMoney = useMoney();
  const compactMoney = useCompactMoney();
  // Every amount of the report is in its currency.
  const money = (cents: number) => formatMoney(cents, data.currencyId);
  const compact = (cents: number) => compactMoney(cents, data.currencyId);
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const rows = data.services;
  const chart = useMemo(
    () => ({
      labels: rows.map((r) => r.serviceName),
      series: [
        { label: t('Revenue'), values: rows.map((r) => r.revenue), color: SERIES.blue },
        { label: t('Gross profit'), values: rows.map((r) => r.grossProfit), color: SERIES.aqua },
      ],
    }),
    [rows, t],
  );
  if (!rows.length) {
    return (
      <div className="card">
        <EmptyState icon={LayoutGrid} title={t('No services yet')} text={t('Add the services you sell in Services & sales.')} />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <ChartCard
        title={t('Revenue and gross profit by service')}
        type="bar"
        horizontal
        labels={chart.labels}
        series={chart.series}
        format={money}
        axisFormat={compact}
        height={Math.max(160, rows.length * 56 + 40)}
        firstColumn={t('Service')}
      />
      <Card title={t('Profit by service')} subtitle={t('Each service with its material cost and other expenses linked to it')} flush>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>{t('Service')}</th>
                <th className="text-right">{t('Sales')}</th>
                <th className="text-right">{t('Revenue')}</th>
                <th className="text-right">{t('Material cost')}</th>
                <th className="text-right">{t('Gross profit')}</th>
                <th className="text-right">{t('Margin')}</th>
                <th className="text-right">{t('Materials bought')}</th>
                <th className="text-right">{t('Other expenses')}</th>
                <th className="text-right">{t('Net profit')}</th>
                <th className="text-right">{t('Still to receive')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.serviceId} className="row-link" onClick={() => navigate(`/services/${r.serviceId}`)}>
                  <td className="max-w-[14rem]">
                    <div className="line-clamp-2 break-words font-medium text-slate-900">{r.serviceName}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <TypeBadge type={r.serviceType} />
                      {!r.isActive && <Badge tone="amber">{t('Not offered')}</Badge>}
                    </div>
                  </td>
                  <td className="num">{r.salesCount}</td>
                  <td className="num font-medium">{money(r.revenue)}</td>
                  <td className="num" title={t(COST_METHOD_TEXT[r.costMethod])}>
                    {money(r.materialCost)}
                    <div className="text-[11px] text-slate-400">{t(COST_METHOD_SHORT[r.costMethod])}</div>
                  </td>
                  <td className={cn('num font-medium', r.grossProfit < 0 ? 'text-rose-700' : 'text-slate-900')}>{money(r.grossProfit)}</td>
                  <td className="num">{f.pct(r.margin)}</td>
                  <td className="num text-slate-600">{money(r.purchased)}</td>
                  <td className="num text-slate-600">{money(r.otherExpenses)}</td>
                  <td className={cn('num font-semibold', r.netProfit < 0 ? 'text-rose-700' : 'text-emerald-700')}>{money(r.netProfit)}</td>
                  <td className={cn('num', r.outstanding ? 'text-amber-700' : 'text-slate-400')}>{money(r.outstanding)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t('All services')}</td>
                <td className="num">{data.totals.salesCount}</td>
                <td className="num">{money(data.totals.revenue)}</td>
                <td className="num">{money(data.totals.materialCost)}</td>
                <td className="num">{money(data.totals.grossProfit)}</td>
                <td className="num">{f.pct(data.totals.margin)}</td>
                <td className="num">{money(data.totals.purchased - data.totals.purchasedUnassigned)}</td>
                <td className="num">{money(rows.reduce((s, r) => s + r.otherExpenses, 0))}</td>
                <td className="num">{money(rows.reduce((s, r) => s + r.netProfit, 0))}</td>
                <td className="num">{money(rows.reduce((s, r) => s + r.outstanding, 0))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
      <Hint icon={Info}>
        <b>{t('How material cost is calculated.')}</b>{' '}
        {t('Normal services: the materials recorded on each sale, at their price on the sale date.')}{' '}
        {t('Restaurant services: food cost = opening stock + purchases − closing stock (from your stock counts), or the purchases linked to the restaurant when there are no counts.')}{' '}
        {t('Materials bought for general use ({amount} in this period) are not counted for one service.', { amount: money(data.totals.purchasedUnassigned) })}{' '}
        {t('Other expenses not linked to a service are counted only in the business total.')}
        {data.currencies.length > 1 && (
          <>
            {' '}
            {t('Materials bought in another currency are counted in the report of that currency.')}
          </>
        )}
      </Hint>
    </div>
  );
}

function RestaurantTab({ period, restaurants }: { period: Period; restaurants: { id: number; name: string }[] }) {
  const t = useT();
  const navigate = useNavigate();
  const [selected, setSelected] = useSessionState<number | null>('analysis:restaurant', null);
  const serviceId = restaurants.find((r) => r.id === selected)?.id ?? restaurants[0]?.id ?? null;

  if (!restaurants.length) {
    return (
      <div className="card">
        <EmptyState
          icon={UtensilsCrossed}
          title={t('No restaurant service yet')}
          text={t(
            'Add a service of type “Restaurant / food service”. Its sales are recorded without buyer or per-dish materials, and its food cost is analysed here by day, week and month.',
          )}
          action={
            <Button variant="primary" icon={Plus} onClick={() => navigate('/sales?tab=services&new=1')}>
              {t('Add a restaurant service')}
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {restaurants.length > 1 && (
        <SegmentedControl<string>
          value={String(serviceId)}
          onChange={(v) => setSelected(Number(v))}
          options={restaurants.map((r) => ({ value: String(r.id), label: r.name, icon: UtensilsCrossed }))}
        />
      )}
      {serviceId && <RestaurantReport serviceId={serviceId} period={period} />}
    </div>
  );
}

function RestaurantReport({ serviceId, period }: { serviceId: number; period: Period }) {
  const formatMoney = useMoney();
  const compactMoney = useCompactMoney();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const [counting, setCounting] = useState(false);
  const { data: r, error, loading, reload } = useQuery(() => api('analysis.restaurant', { ...period, serviceId }), [period, serviceId]);
  // Every amount of the report is in its currency.
  const money = (cents: number) => formatMoney(cents, r?.currencyId);
  const compact = (cents: number) => compactMoney(cents, r?.currencyId);

  const salesChart = useMemo(
    () => ({
      labels: (r?.series ?? []).map((s) => f.bucket(s.key, r?.period.groupBy ?? 'day')),
      series: [
        { label: t('Sales'), values: (r?.series ?? []).map((s) => s.sales), color: SERIES.blue },
        { label: t('Food purchases'), values: (r?.series ?? []).map((s) => s.purchases), color: SERIES.orange },
      ],
    }),
    [r?.series, r?.period.groupBy, f, t],
  );
  const weekdayChart = useMemo(
    () => ({
      labels: (r?.byWeekday ?? []).map((w) => f.weekdayShort(w.day)),
      series: [{ label: t('Average sales per open day'), values: (r?.byWeekday ?? []).map((w) => w.average), color: SERIES.blue }],
    }),
    [r?.byWeekday, f, t],
  );

  if (error && !r) return <ErrorState error={error} onRetry={reload} />;
  if (!r) return <LoadingBlock />;

  return (
    <div className={cn('space-y-5 transition-opacity', loading && 'opacity-60')}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={t('Sales')}
          value={money(r.sales)}
          sub={t('Entries: {count} · open days: {days}', { count: r.salesCount, days: r.activeDays })}
          icon={ReceiptText}
        />
        <StatCard
          label={t('Food cost')}
          value={money(r.cogs)}
          sub={r.costMethod === 'inventory' ? t('from stock counts') : t('from purchases')}
          icon={ShoppingBasket}
          tone="amber"
        />
        <StatCard
          label={t('Gross profit')}
          value={money(r.grossProfit)}
          sub={r.sales ? t('{percent} of sales', { percent: f.pct(r.grossProfit / r.sales) }) : '—'}
          icon={TrendingUp}
          tone="green"
        />
        <StatCard
          label={t('Average per open day')}
          value={money(r.avgDailySales)}
          sub={t('average entry {amount}', { amount: money(r.avgSale) })}
          icon={CalendarDays}
          tone="sky"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={t('Food cost percentage')} subtitle={t('Cost of food sold ÷ food sales: the key number for restaurants')} icon={ChefHat}>
          <div className="mb-4 text-[3.2rem] font-semibold leading-none tracking-tight text-slate-900">{f.pct(r.foodCostPct)}</div>
          <FoodCostMeter ratio={r.foodCostPct} low={FOOD_COST_BENCHMARK.low} high={FOOD_COST_BENCHMARK.high} />
        </Card>
        <Card
          title={t('How the food cost was calculated')}
          icon={ClipboardList}
          actions={
            <Button size="sm" variant="soft" icon={ClipboardList} onClick={() => setCounting(true)}>
              {t('Count stock')}
            </Button>
          }
        >
          {r.costMethod === 'inventory' && r.openingStock && r.closingStock ? (
            <div className="space-y-1 text-[0.95rem]">
              <CalcRow
                label={
                  r.openingStock.value === 0
                    ? t('Stock at the start (nothing yet)')
                    : t('Stock at the start (count of {date})', { date: f.date(r.openingStock.date) })
                }
                value={money(r.openingStock.value)}
              />
              <CalcRow sign="+" label={t('Food purchases in the period')} value={money(r.purchases)} />
              <CalcRow sign="−" label={t('Stock at the end (count of {date})', { date: f.date(r.closingStock.date) })} value={money(r.closingStock.value)} />
              <CalcRow sign="=" strong label={t('Food cost')} value={money(r.cogs)} />
              {r.closingStock.date < r.period.to && (
                <p className="pt-2 text-xs text-amber-700">
                  {t('The last count is from {date}; purchases after it are counted as used. Count on {end} for an exact result.', {
                    date: f.date(r.closingStock.date),
                    end: f.date(r.period.to),
                  })}
                </p>
              )}
              {r.cogs < 0 && <p className="pt-2 text-xs text-rose-700">{t('The food cost is negative: please check the stock counts and purchases.')}</p>}
            </div>
          ) : (
            <div className="space-y-3 text-[0.95rem] text-slate-600">
              <p>
                {t('There are no stock counts at the start and end of this period, so the food cost is the food bought for this restaurant in the period:')}{' '}
                <b className="text-slate-900">{money(r.purchases)}</b>.
              </p>
              <p className="text-sm">
                {t('For the exact food cost, count your stock at the end of every week or month. Then: stock at the start + purchases − stock at the end.')}
              </p>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ChartCard
          title={t('Sales and food purchases')}
          subtitle={t(GROUP_WORDS[r.period.groupBy])}
          type="bar"
          labels={salesChart.labels}
          series={salesChart.series}
          format={money}
          axisFormat={compact}
          height={260}
        />
        <ChartCard
          title={t('Best days of the week')}
          subtitle={t('Average sales per open day')}
          type="bar"
          labels={weekdayChart.labels}
          series={weekdayChart.series}
          format={money}
          axisFormat={compact}
          height={260}
          firstColumn={t('Day')}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title={t('Top ingredients bought')} className="xl:col-span-2">
          <RankedBars
            format={money}
            items={r.topMaterials.map((m) => ({
              key: m.materialId,
              label: m.materialName,
              value: m.amount,
              sub: t('{qty} {unit} · {percent} of purchases', { qty: f.qty(m.quantity), unit: m.unit, percent: f.pct(m.share, 0) }),
              onClick: () => navigate(`/materials/${m.materialId}`),
            }))}
            emptyText={t('No food purchases linked to this restaurant in this period.')}
          />
        </Card>
        <Card title={t('Money')} icon={Wallet}>
          <div className="space-y-1 text-[0.95rem]">
            <CalcRow label={t('Gross profit')} value={money(r.grossProfit)} />
            <CalcRow sign="+" label={t('Other income')} value={money(r.otherIncome)} />
            <CalcRow sign="−" label={t('Other expenses (staff, rent…)')} value={money(r.otherExpenses)} />
            <CalcRow sign="=" strong label={t('Net profit')} value={money(r.netProfit)} />
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">{t('Received by method')}</div>
            {r.byMethod.length === 0 ? (
              <p className="text-sm text-slate-500">{t('Nothing received in this period.')}</p>
            ) : (
              r.byMethod.map((m) => (
                <div key={m.method} className="flex justify-between py-0.5 text-sm">
                  <span className="text-slate-600">{t(paymentMethodLabel(m.method))}</span>
                  <span className="font-medium tabular-nums text-slate-800">{money(m.amount)}</span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <StockCountList r={r} onNew={() => setCounting(true)} />
      <StockCountForm open={counting} onClose={() => setCounting(false)} serviceId={serviceId} />
    </div>
  );
}

function CalcRow({ label, value, sign, strong }: { label: string; value: string; sign?: string; strong?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-1', strong && 'mt-1 border-t border-slate-200 pt-2')}>
      <span className={cn('flex items-center gap-2', strong ? 'font-semibold text-slate-900' : 'text-slate-600')}>
        <span className="w-3 text-center text-slate-400">{sign ?? ''}</span>
        {label}
      </span>
      <span className={cn('whitespace-nowrap tabular-nums', strong ? 'font-semibold text-slate-900' : 'text-slate-800')}>{value}</span>
    </div>
  );
}

function StockCountList({ r, onNew }: { r: RestaurantAnalysis; onNew: () => void }) {
  const t = useT();
  const f = useFormat();
  return (
    <Card
      title={t('Stock counts')}
      subtitle={t('Used as opening and closing stock for the food cost')}
      flush
      actions={
        <Button size="sm" icon={Plus} onClick={onNew}>
          {t('New count')}
        </Button>
      }
    >
      {r.stockCounts.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-slate-500">{t('No stock counts yet for {name}.', { name: r.service.name })}</p>
      ) : (
        <table className="table-base">
          <thead>
            <tr>
              <th>{t('Date')}</th>
              <th>{t('Notes')}</th>
              <th className="text-right">{t('Materials counted')}</th>
              <th className="text-right">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {r.stockCounts.slice(0, 8).map((c) => (
              <tr key={c.id}>
                <td className="whitespace-nowrap font-medium text-slate-900">{f.date(c.countDate)}</td>
                <td className="text-slate-500">{c.notes ?? ''}</td>
                <td className="num">{c.lineCount}</td>
                <td className="num font-medium">
                  {/* Each material at its price, in the currency it was bought in: one line per currency. */}
                  <Amounts amounts={c.values} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
