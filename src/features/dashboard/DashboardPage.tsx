import type { CurrencyAmount, DashboardMoney } from '@shared/types';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  FileClock,
  HandCoins,
  LayoutGrid,
  Package,
  PackagePlus,
  ReceiptText,
  ShoppingBasket,
  TrendingUp,
  UserPlus,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChartCard, SERIES } from '@/components/ui/Charts';
import { Card, StatCard } from '@/components/ui/Display';
import { ErrorState, LoadingBlock } from '@/components/ui/Feedback';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCompactMoney, useCurrencies, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { useActions } from '../actions/ActionsProvider';
import { contactLabel } from '../shared/contact';
import { Amounts, CurrencyTabs } from '../shared/currency';
import { PurchasesTable, SalesTable } from '../shared/tables';

function QuickAction({ icon: Icon, title, text, onClick, tone }: { icon: LucideIcon; title: string; text: string; onClick: () => void; tone: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card group flex items-center gap-4 p-4 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
    >
      <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', tone)}>
        <Icon size={23} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-slate-900">{title}</span>
        <span className="block truncate text-sm text-slate-500">{text}</span>
      </span>
      <ArrowRight size={18} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
    </button>
  );
}

export function DashboardPage() {
  const money = useMoney();
  const compact = useCompactMoney();
  const { defaultId } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const { settings } = useSettings();
  const { data: d, error, reload } = useQuery(() => api('dashboard.summary'), []);
  const [chartCurrency, setChartCurrency] = useState<number | null>(null);

  // The chart shows one currency at a time: the default one, or another one with sales or purchases in the 30 days.
  const chartChoices = useMemo(
    () => (d?.money ?? []).filter((m) => m.currencyId === defaultId || m.series.some((s) => s.revenue || s.purchased)),
    [d, defaultId],
  );
  const chartMoney = chartChoices.find((m) => m.currencyId === chartCurrency) ?? chartChoices[0];
  const chartCurrencyId = chartMoney?.currencyId ?? defaultId;
  const chart = useMemo(
    () => ({
      labels: (chartMoney?.series ?? []).map((s) => f.bucket(s.key, 'day')),
      series: [
        { label: t('Sales'), values: (chartMoney?.series ?? []).map((s) => s.revenue), color: SERIES.blue },
        { label: t('Material purchases'), values: (chartMoney?.series ?? []).map((s) => s.purchased), color: SERIES.orange },
      ],
    }),
    [chartMoney, f, t],
  );

  if (error && !d) return <ErrorState error={error} onRetry={reload} />;
  if (!d) return <LoadingBlock />;

  // Amounts in different currencies are never added together: each currency has its own line.
  /** The currencies shown for a figure: the default one always, the others when the figure is not zero in them. */
  const shown = (pick: (m: DashboardMoney) => number) => {
    const list = d.money.filter((m) => m.currencyId === defaultId || pick(m) !== 0);
    return list.length ? list : d.money.slice(0, 1);
  };
  const lines = (pick: (m: DashboardMoney) => number): CurrencyAmount[] =>
    shown(pick).map((m) => ({ currencyId: m.currencyId, amount: pick(m) }));
  /** A figure inside a sentence: its amounts that are not zero, side by side. */
  const inline = (pick: (m: DashboardMoney) => number): string => {
    const list = d.money.filter((m) => pick(m) !== 0);
    return list.length ? list.map((m) => money(pick(m), m.currencyId)).join(' · ') : money(0, defaultId);
  };
  const salesToday = d.money.reduce((n, m) => n + m.todayStats.salesCount, 0);
  const salesThisMonth = d.money.reduce((n, m) => n + m.month.salesCount, 0);
  // Percentages compare amounts of one currency: shown when this month's sales and costs are all in one currency.
  const withActivity = d.money.filter((m) => m.month.revenue || m.month.materialCost);
  const solo = withActivity.length === 1 ? withActivity[0].month : null;
  const cash = shown((m) => m.month.moneyIn || m.month.moneyOut);

  const hour = new Date().getHours();
  const name = settings.businessName;
  // Whole sentences with {name}, so each language places the name and the comma its own way.
  const greeting = name
    ? hour < 12
      ? t('Good morning, {name}', { name })
      : hour < 18
        ? t('Good afternoon, {name}', { name })
        : t('Good evening, {name}', { name })
    : hour < 12
      ? t('Good morning')
      : hour < 18
        ? t('Good afternoon')
        : t('Good evening');
  const restaurant = d.restaurants[0];
  const steps = [
    { done: d.counts.services > 0, label: t('Add the services you sell'), action: () => navigate('/sales?tab=services&new=1'), icon: LayoutGrid },
    { done: d.counts.materials > 0, label: t('Register the materials you buy'), action: () => navigate('/materials?new=1'), icon: Package },
    { done: d.counts.contacts > 0, label: t('Add your buyers and sellers'), action: () => navigate('/contacts?new=1'), icon: UserPlus },
    { done: d.counts.sales > 0, label: t('Record your first sale'), action: () => actions.newSale(), icon: ReceiptText },
  ];
  const showSteps = steps.some((s) => !s.done);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {greeting}
          </h1>
          <p className="mt-0.5 text-slate-500">
            {f.fullDate(d.today)} ·{' '}
            {t('Sales today: {count} · {amount}', { count: salesToday, amount: inline((m) => m.todayStats.revenue) })}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4">
        <QuickAction icon={ReceiptText} title={t('New sale')} text={t('Record a service you sold')} tone="bg-brand-50 text-brand-600" onClick={() => actions.newSale()} />
        {restaurant ? (
          <QuickAction
            icon={UtensilsCrossed}
            title={t('Restaurant sales')}
            text={t("Add today's sales of {name}", { name: restaurant.name })}
            tone="bg-violet-50 text-violet-600"
            onClick={() => actions.newSale({ serviceId: restaurant.id })}
          />
        ) : (
          <QuickAction
            icon={UserPlus}
            title={t('New contact')}
            text={t('Add a buyer or a seller')}
            tone="bg-violet-50 text-violet-600"
            onClick={() => navigate('/contacts?new=1')}
          />
        )}
        <QuickAction
          icon={PackagePlus}
          title={t('New material order')}
          text={t('Record materials you bought')}
          tone="bg-sky-50 text-sky-600"
          onClick={() => actions.newPurchase()}
        />
        <QuickAction icon={Wallet} title={t('Record an expense')} text={t('Rent, salaries, electricity…')} tone="bg-rose-50 text-rose-600" onClick={() => actions.newOther('out')} />
      </div>

      {showSteps && (
        <Card title={t('Getting started')} subtitle={t('Four simple steps to set up your business')}>
          <ol className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.label}>
                <button
                  type="button"
                  onClick={s.action}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition',
                    s.done ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 hover:border-brand-300 hover:bg-brand-50/40',
                  )}
                >
                  {s.done ? <CheckCircle2 size={20} className="shrink-0 text-emerald-600" /> : <Circle size={20} className="shrink-0 text-slate-300" />}
                  <span className={cn('text-sm', s.done ? 'text-emerald-800 line-through decoration-emerald-300' : 'font-medium text-slate-800')}>
                    {i + 1}. {s.label}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">{t('This month')}</h2>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard
            label={t('Sales')}
            value={<Amounts amounts={lines((m) => m.month.revenue)} />}
            sub={t('Sales: {count} · since {date}', { count: salesThisMonth, date: f.date(d.month.from) })}
            icon={ReceiptText}
            onClick={() => navigate('/sales')}
          />
          <StatCard
            label={t('Material cost')}
            value={<Amounts amounts={lines((m) => m.month.materialCost)} />}
            sub={
              solo?.revenue
                ? t('{percent} of sales · bought {amount}', { percent: f.pct(solo.materialCost / solo.revenue), amount: inline((m) => m.month.purchased) })
                : t('bought {amount}', { amount: inline((m) => m.month.purchased) })
            }
            icon={ShoppingBasket}
            tone="amber"
            onClick={() => navigate('/analysis')}
          />
          <StatCard
            label={t('Gross profit')}
            value={
              <span className="inline-flex flex-col">
                {lines((m) => m.month.grossProfit).map((a) => (
                  <span key={a.currencyId} className={a.amount < 0 ? 'text-rose-700' : undefined}>
                    {money(a.amount, a.currencyId)}
                  </span>
                ))}
              </span>
            }
            sub={solo?.revenue ? t('{percent} margin', { percent: f.pct(solo.grossProfit / solo.revenue) }) : t('sales − material cost')}
            icon={TrendingUp}
            tone="green"
            onClick={() => navigate('/analysis')}
          />
          <StatCard
            label={t('Cash in / out')}
            value={<Amounts amounts={cash.map((m) => ({ currencyId: m.currencyId, amount: m.month.moneyIn - m.month.moneyOut }))} />}
            sub={
              <span className="flex flex-col">
                {cash.map((m) => (
                  <span key={m.currencyId} className="inline-flex flex-wrap items-center gap-x-2">
                    <span className="inline-flex items-center text-emerald-700">
                      <ArrowDownLeft size={12} />
                      {money(m.month.moneyIn, m.currencyId)}
                    </span>
                    <span className="inline-flex items-center text-rose-700">
                      <ArrowUpRight size={12} />
                      {money(m.month.moneyOut, m.currencyId)}
                    </span>
                  </span>
                ))}
              </span>
            }
            icon={Wallet}
            tone="violet"
            onClick={() => navigate('/transactions')}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <ChartCard
          title={t('Sales and material purchases')}
          subtitle={t('Last 30 days')}
          type="line"
          labels={chart.labels}
          series={chart.series}
          format={(v) => money(v, chartCurrencyId)}
          axisFormat={(v) => compact(v, chartCurrencyId)}
          height={250}
          firstColumn={t('Day')}
          extraActions={
            <CurrencyTabs value={chartCurrencyId} onChange={setChartCurrency} currencies={chartChoices.map((m) => m.currencyId)} />
          }
        />
        <div className="flex flex-col gap-3">
          <StatCard
            label={t('Customers owe you')}
            value={<Amounts amounts={lines((m) => m.receivable)} />}
            sub={t('Click to see unpaid sales')}
            icon={HandCoins}
            tone={d.money.some((m) => m.receivable) ? 'amber' : 'slate'}
            onClick={() => navigate('/transactions?tab=bills')}
          />
          <StatCard
            label={t('You owe sellers')}
            value={<Amounts amounts={lines((m) => m.payable)} />}
            sub={t('Click to see unpaid orders')}
            icon={FileClock}
            tone={d.money.some((m) => m.payable) ? 'red' : 'slate'}
            onClick={() => navigate('/transactions?tab=bills')}
          />
          <Card title={t('Overdue bills')} icon={AlertTriangle} className="flex-1">
            {d.overdue.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <CheckCircle2 size={16} className="text-emerald-600" /> {t('Nothing is overdue.')}
              </p>
            ) : (
              <ul className="-mx-2 space-y-1">
                {d.overdue.map((b) => (
                  <li key={`${b.kind}-${b.id}`}>
                    <button
                      type="button"
                      onClick={() => (b.kind === 'sale' ? actions.openSale(b.id) : actions.openPurchase(b.id))}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50"
                    >
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', b.kind === 'sale' ? 'bg-amber-500' : 'bg-rose-500')} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{contactLabel(b.contactName, b.contactCompany) ?? b.description}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {b.kind === 'sale' ? t('Owes you · due {date}', { date: f.date(b.dueDate) }) : t('You owe · due {date}', { date: f.date(b.dueDate) })}
                        </span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{money(b.balance, b.currencyId)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
        <Card
          title={t('Recent sales')}
          flush
          actions={
            <Link to="/sales" className="link text-sm">
              {t('See all')}
            </Link>
          }
        >
          <SalesTable rows={d.recentSales} compact empty={<p className="px-5 pb-5 text-sm text-slate-500">{t('No sales yet.')}</p>} />
        </Card>
        <Card
          title={t('Recent material orders')}
          flush
          actions={
            <Link to="/materials?tab=orders" className="link text-sm">
              {t('See all')}
            </Link>
          }
        >
          <PurchasesTable rows={d.recentPurchases} compact empty={<p className="px-5 pb-5 text-sm text-slate-500">{t('No orders yet.')}</p>} />
        </Card>
      </div>
    </div>
  );
}
