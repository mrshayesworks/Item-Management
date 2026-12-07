import type { ContactListItem, ContactRole } from '@shared/types';
import { Building2, Download, HandCoins, Pencil, Plus, Trash2, UserPlus, Users, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/DateRange';
import { Badge, PageHeader, StatCard } from '@/components/ui/Display';
import { EmptyState, ErrorState, LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { SegmentedControl } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCurrencies, useMainMoney } from '@/lib/currencies';
import { useDebounced, useNewParam, useQuery, useSessionState } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { MainCurrencyNote } from '../shared/currency';
import { centsToNumber, useCsvExport } from '../shared/tables';
import { ContactForm } from './ContactForm';

export function RoleBadge({ role }: { role: ContactRole }) {
  const t = useT();
  if (role === 'buyer') return <Badge tone="blue">{t('Buyer')}</Badge>;
  if (role === 'seller') return <Badge tone="amber">{t('Seller')}</Badge>;
  return <Badge tone="gray">{t('Buyer & seller')}</Badge>;
}

export function ContactsPage() {
  // Every amount with a contact is in the main currency (each record at its own exchange rate).
  const money = useMainMoney();
  const { main } = useCurrencies();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const exportCsv = useCsvExport();
  const [isNew, clearNew] = useNewParam();
  const [form, setForm] = useState<{ open: boolean; contact?: ContactListItem }>({ open: false });
  const [role, setRole] = useSessionState<ContactRole | 'all'>('contacts:role', 'all');
  const [search, setSearch] = useSessionState('contacts:search', '');
  const q = useDebounced(search);
  const { data, error, loading, reload } = useQuery(() => api('contacts.list', { search: q, role }), [q, role]);

  useEffect(() => {
    if (isNew) {
      setForm({ open: true });
      clearNew();
    }
  }, [isNew, clearNew]);

  // Totals of all contacts.
  const totals = useMemo(
    () => ({
      receivable: (data ?? []).reduce((sum, c) => sum + c.balance.receivable, 0),
      payable: (data ?? []).reduce((sum, c) => sum + c.balance.payable, 0),
    }),
    [data],
  );

  const exportRows = () =>
    (data ?? []).map((c) => {
      const b = c.balance;
      return [
        c.name,
        c.role,
        c.company,
        c.job,
        c.phone,
        c.address,
        main?.code ?? '',
        centsToNumber(b.salesTotal),
        centsToNumber(b.received + b.otherIn),
        centsToNumber(b.receivable),
        centsToNumber(b.purchasesTotal),
        centsToNumber(b.paid + b.otherOut),
        centsToNumber(b.payable),
        c.lastActivity,
      ];
    });

  const remove = async (c: ContactListItem) => {
    const ok = await confirm({ title: t('Delete "{name}"?', { name: c.name }), message: t('This contact will be removed.'), confirmText: t('Delete contact') });
    if (!ok) return;
    try {
      await api('contacts.delete', c.id);
      toast.success(t('Contact deleted'));
    } catch (err) {
      toast.error(t('Cannot delete'), errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title={t('Contacts')}
        subtitle={t('Your buyers (customers) and sellers (suppliers), with everything you paid and received.')}
        icon={Users}
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => setForm({ open: true })}>
            {t('New contact')}
          </Button>
        }
      />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl<ContactRole | 'all'>
            value={role}
            onChange={setRole}
            options={[
              { value: 'all', label: t('Everyone') },
              { value: 'buyer', label: t('Buyers') },
              { value: 'seller', label: t('Sellers') },
            ]}
          />
          <SearchInput value={search} onChange={setSearch} placeholder={t('Search name, company, phone…')} className="w-80" />
          <Button
            className="ml-auto"
            icon={Download}
            disabled={!data?.length}
            onClick={() =>
              void exportCsv(
                t('Contacts'),
                [
                  t('Name'),
                  t('Type'),
                  t('Company'),
                  t('Job'),
                  t('Phone'),
                  t('Address'),
                  t('Currency'),
                  t('Sales to them'),
                  t('Received from them'),
                  t('They owe you'),
                  t('Orders from them'),
                  t('Paid to them'),
                  t('You owe them'),
                  t('Last activity'),
                ],
                exportRows(),
              )
            }
          >
            {t('Export to Excel')}
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <StatCard label={t('Contacts')} value={data?.length ?? '—'} icon={Users} />
          <StatCard label={t('Customers owe you')} value={money(totals.receivable)} icon={HandCoins} tone={totals.receivable ? 'amber' : 'slate'} />
          <StatCard label={t('You owe sellers')} value={money(totals.payable)} icon={Wallet} tone={totals.payable ? 'red' : 'slate'} />
        </div>
        <MainCurrencyNote className="-mt-2" />
        <div className={cn('card overflow-hidden transition-opacity', loading && data && 'opacity-60')}>
          {error && !data ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data ? (
            <LoadingBlock />
          ) : data.length === 0 ? (
            <EmptyState
              icon={Users}
              title={q ? t('No contact found') : t('No contacts yet')}
              text={t('Add your customers and suppliers. You can also add them while recording a sale or an order.')}
              action={
                <Button variant="primary" icon={Plus} onClick={() => setForm({ open: true })}>
                  {t('New contact')}
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>{t('Name')}</th>
                    <th>{t('Phone')}</th>
                    <th className="text-right">{t('Received from them')}</th>
                    <th className="text-right">{t('Paid to them')}</th>
                    <th className="text-right">{t('They owe you')}</th>
                    <th className="text-right">{t('You owe them')}</th>
                    <th>{t('Last activity')}</th>
                    <th className="col-actions w-20" />
                  </tr>
                </thead>
                <tbody>
                  {data.map((c) => {
                    const received = c.balance.received + c.balance.otherIn;
                    const paid = c.balance.paid + c.balance.otherOut;
                    const owesYou = c.balance.receivable;
                    const youOwe = c.balance.payable;
                    return (
                      <tr key={c.id} className="row-link" onClick={() => navigate(`/contacts/${c.id}`)}>
                        <td className="max-w-[16rem]">
                          <div className="flex items-center gap-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
                              {c.name.trim().charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-slate-900">{c.name}</span>
                                <RoleBadge role={c.role} />
                              </div>
                              {(c.company || c.job) && (
                                <div className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
                                  {c.company && <Building2 size={12} className="shrink-0 text-slate-400" aria-hidden />}
                                  <span className="truncate">{[c.company, c.job].filter(Boolean).join(' · ')}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap">{c.phone ?? <span className="text-slate-400">—</span>}</td>
                        <td className="num">{received ? money(received) : <span className="text-slate-300">—</span>}</td>
                        <td className="num">{paid ? money(paid) : <span className="text-slate-300">—</span>}</td>
                        <td className={cn('num', owesYou ? 'font-semibold text-amber-700' : 'text-slate-300')}>{owesYou ? money(owesYou) : '—'}</td>
                        <td className={cn('num', youOwe ? 'font-semibold text-rose-700' : 'text-slate-300')}>{youOwe ? money(youOwe) : '—'}</td>
                        <td className="whitespace-nowrap text-slate-600">{c.lastActivity ? f.date(c.lastActivity) : '—'}</td>
                        <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-0.5">
                            <IconButton icon={Pencil} label={t('Edit contact')} onClick={() => setForm({ open: true, contact: c })} />
                            <IconButton icon={Trash2} label={t('Delete contact')} tone="danger" onClick={() => void remove(c)} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <ContactForm open={form.open} contact={form.contact} onClose={() => setForm({ open: false })} />
    </>
  );
}
