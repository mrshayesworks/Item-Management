import type { ContactBalance, CurrencyAmount } from '@shared/types';
import { ArrowLeft, Building2, HandCoins, MapPin, Pencil, Phone, Plus, ReceiptText, ShoppingCart, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, StatCard, Tabs } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { api, errorMessage } from '@/lib/api';
import { useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { Amounts } from '../shared/currency';
import { LedgerTable, PurchasesTable, SalesTable } from '../shared/tables';
import { ContactForm } from './ContactForm';
import { RoleBadge, balanceAmounts } from './ContactsPage';

type Tab = 'sales' | 'orders' | 'payments';

export function ContactDetailPage() {
  const id = Number(useParams().id);
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const { data: c, error, reload } = useQuery(() => api('contacts.get', id), [id]);
  const [tab, setTab] = useState<Tab | null>(null);

  if (error && !c) return <ErrorState error={error} onRetry={reload} />;
  if (!c) return <LoadingBlock />;

  const isSeller = c.role !== 'buyer';
  const isBuyer = c.role !== 'seller';
  const current: Tab = tab ?? (c.salesCount || !c.purchasesCount ? 'sales' : 'orders');

  // Every figure by currency: amounts in different currencies are never added together.
  const amounts = (pick: (b: ContactBalance) => number) => balanceAmounts(c.balances, pick);
  const inText = (list: CurrencyAmount[]) => list.map((a) => money(a.amount, a.currencyId)).join(', ');
  const sold = amounts((b) => b.salesTotal);
  const received = amounts((b) => b.received + b.otherIn);
  const otherIn = amounts((b) => b.otherIn);
  const owesYou = amounts((b) => b.receivable);
  const bought = amounts((b) => b.purchasesTotal);
  const paid = amounts((b) => b.paid + b.otherOut);
  const otherOut = amounts((b) => b.otherOut);
  const youOwe = amounts((b) => b.payable);

  const remove = async () => {
    const ok = await confirm({ title: t('Delete "{name}"?', { name: c.name }), message: t('This contact will be removed.'), confirmText: t('Delete contact') });
    if (!ok) return;
    try {
      await api('contacts.delete', c.id);
      toast.success(t('Contact deleted'));
      navigate('/contacts');
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        back={
          <Link to="/contacts" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
            <ArrowLeft size={16} /> {t('All contacts')}
          </Link>
        }
        title={c.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <RoleBadge role={c.role} />
            {c.company && (
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <Building2 size={15} className="text-slate-400" aria-hidden />
                {c.company}
              </span>
            )}
            {c.job && <span>{c.job}</span>}
          </span>
        }
        actions={
          <>
            {isBuyer && (
              <Button variant="primary" icon={Plus} onClick={() => actions.newSale({ buyerId: c.id })}>
                {t('New sale')}
              </Button>
            )}
            {isSeller && (
              <Button variant={isBuyer ? 'secondary' : 'primary'} icon={ShoppingCart} onClick={() => actions.newPurchase({ supplierId: c.id })}>
                {t('New order')}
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

      <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]">
        <Card title={t('Contact details')}>
          <ul className="space-y-3 text-[0.95rem]">
            <li className="flex items-start gap-3">
              <Phone size={17} className="mt-0.5 text-slate-400" />
              <span>{c.phone ?? <span className="text-slate-400">{t('No phone')}</span>}</span>
            </li>
            <li className="flex items-start gap-3">
              <MapPin size={17} className="mt-0.5 text-slate-400" />
              <span>{c.address ?? <span className="text-slate-400">{t('No address')}</span>}</span>
            </li>
          </ul>
          {c.notes && <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">{c.notes}</p>}
          <p className="mt-4 text-xs text-slate-400">
            {t('Added {date}', { date: f.date(c.createdAt.slice(0, 10)) })}
            {c.lastActivity ? ` · ${t('last activity {date}', { date: f.date(c.lastActivity) })}` : ''}
          </p>
        </Card>
        <div className="grid grid-cols-2 content-start gap-3 lg:grid-cols-3">
          <StatCard label={t('Sales to them')} value={<Amounts amounts={sold} />} sub={t('Sales: {count}', { count: c.salesCount })} icon={ReceiptText} />
          <StatCard
            label={t('Received from them')}
            value={<Amounts amounts={received} />}
            sub={otherIn.length ? t('incl. {amount} other income', { amount: inText(otherIn) }) : t('for sales')}
            icon={HandCoins}
            tone="green"
          />
          <StatCard label={t('They owe you')} value={<Amounts amounts={owesYou} />} icon={HandCoins} tone={owesYou.length ? 'amber' : 'slate'} />
          <StatCard
            label={t('Orders from them')}
            value={<Amounts amounts={bought} />}
            sub={t('Orders: {count}', { count: c.purchasesCount })}
            icon={ShoppingCart}
            tone="violet"
          />
          <StatCard
            label={t('Paid to them')}
            value={<Amounts amounts={paid} />}
            sub={otherOut.length ? t('incl. {amount} other payments', { amount: inText(otherOut) }) : t('for orders')}
            icon={Wallet}
            tone="sky"
          />
          <StatCard label={t('You owe them')} value={<Amounts amounts={youOwe} />} icon={Wallet} tone={youOwe.length ? 'red' : 'slate'} />
        </div>
      </div>

      <Tabs
        className="mb-5"
        value={current}
        onChange={setTab}
        tabs={[
          { value: 'sales', label: t('Sales'), icon: ReceiptText, count: c.sales.length },
          { value: 'orders', label: t('Material orders'), icon: ShoppingCart, count: c.purchases.length },
          { value: 'payments', label: t('All payments'), icon: Wallet, count: c.payments.length },
        ]}
      />
      <div className="card overflow-hidden">
        {current === 'sales' && <SalesTable rows={c.sales} empty={<EmptyState icon={ReceiptText} title={t('No sales with this contact')} />} />}
        {current === 'orders' && (
          <PurchasesTable rows={c.purchases} empty={<EmptyState icon={ShoppingCart} title={t('No material orders from this contact')} />} />
        )}
        {current === 'payments' && <LedgerTable rows={c.payments} empty={<EmptyState icon={Wallet} title={t('No payments with this contact')} />} />}
      </div>
      <ContactForm open={editing} contact={c} onClose={() => setEditing(false)} />
    </>
  );
}
