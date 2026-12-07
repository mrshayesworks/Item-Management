import { convertAmount, lineTotal } from '@shared/money';
import { ArrowLeft, BarChart3, CalendarClock, Hash, Pencil, Plus, ReceiptText, Trash2, TrendingUp, UtensilsCrossed, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Badge, Card, Hint, PageHeader, Pagination, StatCard, TypeBadge } from '@/components/ui/Display';
import { ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { api, errorMessage } from '@/lib/api';
import { useCurrencies, useMainMoney, useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { MainCurrencyNote } from '../shared/currency';
import { SalesTable } from '../shared/tables';
import { ServiceForm } from './ServiceForm';

export function ServiceDetailPage() {
  const id = Number(useParams().id);
  const money = useMoney();
  const mainMoney = useMainMoney();
  const { rate: currencyRate } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(1);
  const { data: s, error, reload } = useQuery(() => api('services.get', id), [id]);
  const { data: sales } = useQuery(() => api('sales.list', { serviceId: id, page, pageSize: 25 }), [id, page]);

  if (error && !s) return <ErrorState error={error} onRetry={reload} />;
  if (!s) return <LoadingBlock />;

  // The materials' cost of one unit in the currency of the service: materials bought in another currency are
  // converted at today's rates (unknown while a rate is not set).
  const serviceRate = currencyRate(s.currencyId);
  let unitCost: number | null = 0;
  let converted = false;
  for (const m of s.materials) {
    if (m.currentPrice === null || !m.currencyId) continue;
    const cost = lineTotal(m.quantity, m.currentPrice);
    if (m.currencyId === s.currencyId) {
      if (unitCost !== null) unitCost += cost;
      continue;
    }
    converted = true;
    const rate = currencyRate(m.currencyId);
    unitCost = unitCost !== null && rate && serviceRate ? unitCost + convertAmount(cost, rate, serviceRate) : null;
  }
  const unit = s.unit || t('unit');
  const remove = async () => {
    const ok = await confirm({ title: t('Delete "{name}"?', { name: s.name }), message: t('This service will be removed.'), confirmText: t('Delete service') });
    if (!ok) return;
    try {
      await api('services.delete', s.id);
      toast.success(t('Service deleted'));
      navigate('/sales?tab=services');
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        back={
          <Link to="/sales?tab=services" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
            <ArrowLeft size={16} /> {t('All services')}
          </Link>
        }
        icon={s.type === 'restaurant' ? UtensilsCrossed : Wrench}
        title={s.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <TypeBadge type={s.type} />
            {s.category && <Badge>{s.category}</Badge>}
            {!s.isActive && <Badge tone="amber">{t('Not offered any more')}</Badge>}
            {s.description && <span className="text-slate-500">{s.description}</span>}
          </span>
        }
        actions={
          <>
            {s.isActive && (
              <Button variant="primary" icon={Plus} onClick={() => actions.newSale({ serviceId: s.id })}>
                {t('New sale')}
              </Button>
            )}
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
        {/* Revenue in the main currency (each sale at its own rate; sales can be in another currency than the price). */}
        <StatCard label={t('Revenue this month')} value={mainMoney(s.monthRevenue)} icon={TrendingUp} tone="green" />
        <StatCard label={t('Revenue (all time)')} value={mainMoney(s.revenueTotal)} icon={ReceiptText} />
        <StatCard label={t('Number of sales')} value={s.salesCount} icon={Hash} tone="sky" />
        <StatCard
          label={t('Usual price')}
          value={s.defaultPrice ? money(s.defaultPrice, s.currencyId) : '—'}
          sub={s.lastSaleDate ? t('Last sale {date}', { date: f.date(s.lastSaleDate) }) : t('No sales yet')}
          icon={CalendarClock}
          tone="violet"
        />
      </div>
      <MainCurrencyNote className="-mt-2 mb-5" />

      {s.type === 'normal' ? (
        <Card className="mb-5" title={t('Usual materials for one {unit}', { unit })} subtitle={t('Filled in automatically when you record a sale of this service.')}>
          {s.materials.length === 0 ? (
            <p className="text-sm text-slate-500">{t('No usual materials. You can add them with “Edit”, or enter materials on each sale.')}</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>{t('Material')}</th>
                    <th className="text-right">{t('Quantity')}</th>
                    <th className="text-right">{t("Today's price")}</th>
                    <th className="text-right">{t('Cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.materials.map((m) => (
                    <tr key={m.materialId}>
                      <td>
                        <Link className="link" to={`/materials/${m.materialId}`}>
                          {m.materialName}
                        </Link>
                      </td>
                      <td className="num">
                        {f.qty(m.quantity)} {m.unit}
                      </td>
                      <td className="num">{m.currentPrice !== null ? money(m.currentPrice, m.currencyId) : '—'}</td>
                      <td className="num font-medium">{m.currentPrice !== null ? money(lineTotal(m.quantity, m.currentPrice), m.currencyId) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>
                      {t('Estimated material cost per {unit}', { unit })}
                      {converted && <div className="text-xs font-normal text-slate-500">{t('Converted at today’s exchange rates.')}</div>}
                    </td>
                    <td className="num">{unitCost === null ? '—' : money(unitCost, s.currencyId)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Hint icon={BarChart3} className="mb-5">
          {t('This is a restaurant service: its food cost, profit and best days are in Analysis → Restaurant.')}{' '}
          <Link className="link" to="/analysis?tab=restaurant">
            {t('Open the restaurant report')}
          </Link>
        </Hint>
      )}

      <Card title={t('Sales of this service')} flush>
        {!sales ? (
          <LoadingBlock />
        ) : (
          <>
            <SalesTable rows={sales.rows} hideService />
            <Pagination page={sales.page} pageSize={sales.pageSize} total={sales.total} onPage={setPage} />
          </>
        )}
      </Card>
      <ServiceForm open={editing} serviceId={s.id} onClose={() => setEditing(false)} />
    </>
  );
}
