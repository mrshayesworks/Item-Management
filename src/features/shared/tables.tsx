import { paymentMethodLabel } from '@shared/constants';
import { toMain } from '@shared/money';
import type { LedgerItem, PurchaseListItem, SaleListItem } from '@shared/types';
import { ArrowDownLeft, ArrowUpRight, HandCoins, Package, Pencil, Printer, ReceiptText, UtensilsCrossed, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui/Button';
import { MethodLabel, SignedAmount, StatusBadge, TypeBadge } from '@/components/ui/Display';
import { EmptyState, useToast } from '@/components/ui/Feedback';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCurrencies, useMoney } from '@/lib/currencies';
import { useFormat, useT } from '@/lib/i18n';
import { useActions } from '../actions/ActionsProvider';
import { ContactCell, contactLabel } from './contact';
import { MoneyMain } from './currency';

function TableShell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto', className)}>{children}</div>;
}

/** Under an amount in another currency than the main one: its value in the main currency, at the record's rate. */
function MainValue({ cents, currencyId, rate }: { cents: number; currencyId: number; rate: number | null }) {
  const t = useT();
  const money = useMoney();
  const { defaultId } = useCurrencies();
  if (currencyId === defaultId) return null;
  const inMain = toMain(cents, rate);
  return (
    <div className="whitespace-nowrap text-xs font-normal text-slate-400">
      ≈ {inMain === null ? t('rate not set') : money(inMain, defaultId)}
    </div>
  );
}

export function SalesTable({
  rows,
  compact,
  hideService,
  empty,
}: {
  rows: SaleListItem[];
  compact?: boolean;
  hideService?: boolean;
  empty?: ReactNode;
}) {
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  if (!rows.length) {
    return <>{empty ?? <EmptyState icon={ReceiptText} title={t('No sales found')} text={t('Try another period or search.')} />}</>;
  }
  return (
    <TableShell>
      <table className="table-base">
        <thead>
          <tr>
            <th>{t('Date')}</th>
            <th>{hideService ? t('Description') : t('Service')}</th>
            {!compact && <th>{t('Buyer')}</th>}
            <th className="text-right">{t('Total')}</th>
            {!compact && <th className="text-right">{t('Material cost')}</th>}
            {!compact && <th className="text-right">{t('Profit')}</th>}
            <th>{t('Payment')}</th>
            {!compact && <th className="col-actions w-32" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="row-link" onClick={() => actions.openSale(s.id)}>
              <td className="text-slate-600">{f.date(s.saleDate)}</td>
              <td className="max-w-[18rem]">
                {!hideService && (
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-slate-900">{s.serviceName}</span>
                    {!compact && <TypeBadge type={s.serviceType} />}
                  </div>
                )}
                {(s.description || hideService) && (
                  <div className={cn('line-clamp-2 break-words', hideService ? 'font-medium text-slate-900' : 'text-xs text-slate-500')}>
                    {s.description || (compact ? contactLabel(s.buyerName, s.buyerCompany) : null) || '—'}
                  </div>
                )}
                {compact && !hideService && s.buyerName && (
                  <div className="truncate text-xs text-slate-500">{contactLabel(s.buyerName, s.buyerCompany)}</div>
                )}
              </td>
              {!compact && (
                <td className="max-w-[12rem]">
                  <ContactCell name={s.buyerName} company={s.buyerCompany} phone={s.buyerPhone} />
                </td>
              )}
              {/* Every amount of a sale is in its own currency; the total also in the main currency, at the sale's rate. */}
              <td className="num font-semibold text-slate-900">
                <MoneyMain cents={s.total} currencyId={s.currencyId} rate={s.rate} />
                {s.quantity !== 1 && (
                  <div className="text-xs font-normal text-slate-500">
                    {f.qty(s.quantity)} × {money(s.unitPrice, s.currencyId)}
                  </div>
                )}
              </td>
              {!compact && (
                <td className="num text-slate-600">
                  {/* Materials bought in another currency are already converted into the currency of the sale. */}
                  {s.serviceType === 'normal' ? (
                    money(s.materialCost, s.currencyId)
                  ) : (
                    <span className="text-slate-300" title={t('Restaurant costs are analysed per period')}>
                      —
                    </span>
                  )}
                </td>
              )}
              {!compact && (
                <td className={cn('num', s.profit < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                  {s.serviceType === 'normal' ? (
                    money(s.profit, s.currencyId)
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
              )}
              <td>
                <StatusBadge status={s.status} overdue={s.overdue} />
                <div className="mt-0.5 text-xs text-slate-500">
                  {s.balance > 0
                    ? t('{amount} owed', { amount: money(s.balance, s.currencyId) })
                    : t(paymentMethodLabel(s.paymentMethod))}
                </div>
              </td>
              {!compact && (
                <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-0.5">
                    {s.balance > 0 && (
                      <IconButton icon={HandCoins} tone="brand" label={t('Receive payment')} onClick={() => actions.addPayment({ saleId: s.id })} />
                    )}
                    <IconButton icon={Printer} label={t('Receipt (print or PDF)')} onClick={() => actions.openReceipt(s.id)} />
                    <IconButton icon={Pencil} label={t('Edit sale')} onClick={() => actions.editSale(s.id)} />
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableShell>
  );
}

export function PurchasesTable({
  rows,
  compact,
  hideMaterial,
  empty,
}: {
  rows: PurchaseListItem[];
  compact?: boolean;
  hideMaterial?: boolean;
  empty?: ReactNode;
}) {
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  if (!rows.length) {
    return <>{empty ?? <EmptyState icon={Package} title={t('No orders found')} text={t('Try another period or search.')} />}</>;
  }
  return (
    <TableShell>
      <table className="table-base">
        <thead>
          <tr>
            <th>{t('Date')}</th>
            {!hideMaterial && <th>{t('Material')}</th>}
            {hideMaterial && <th>{t('Quantity × price')}</th>}
            {!compact && <th>{t('Seller')}</th>}
            {!compact && <th>{t('Used for')}</th>}
            <th className="text-right">{t('Total')}</th>
            <th>{t('Payment')}</th>
            {!compact && <th className="col-actions w-24" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="row-link" onClick={() => actions.openPurchase(p.id)}>
              <td className="text-slate-600">{f.date(p.orderDate)}</td>
              {!hideMaterial && (
                <td className="max-w-[16rem]">
                  <div className="truncate font-medium text-slate-900">{p.materialName}</div>
                  <div className="truncate text-xs text-slate-500">
                    {f.qty(p.quantity)} {p.unit} × {money(p.unitCost, p.currencyId)}
                    {compact && p.supplierName ? ` · ${contactLabel(p.supplierName, p.supplierCompany)}` : ''}
                  </div>
                </td>
              )}
              {hideMaterial && (
                <td className="whitespace-nowrap">
                  {f.qty(p.quantity)} {p.unit} × {money(p.unitCost, p.currencyId)}
                </td>
              )}
              {!compact && (
                <td className="max-w-[12rem]">
                  <ContactCell name={p.supplierName} company={p.supplierCompany} phone={p.supplierPhone} />
                </td>
              )}
              {!compact && (
                <td className="max-w-[10rem]">
                  {p.serviceName ? (
                    <span className="flex items-center gap-1.5" title={p.serviceType === 'restaurant' ? t('Restaurant service') : undefined}>
                      {p.serviceType === 'restaurant' && <UtensilsCrossed size={14} className="shrink-0 text-violet-600" />}
                      <span className="truncate">{p.serviceName}</span>
                    </span>
                  ) : (
                    <span className="text-slate-400">{t('General')}</span>
                  )}
                </td>
              )}
              <td className="num font-semibold text-slate-900">
                <MoneyMain cents={p.total} currencyId={p.currencyId} rate={p.rate} />
              </td>
              <td>
                <StatusBadge status={p.status} overdue={p.overdue} />
                <div className="mt-0.5 text-xs text-slate-500">
                  {p.balance > 0
                    ? p.dueDate
                      ? t('{amount} owed · by {date}', { amount: money(p.balance, p.currencyId), date: f.date(p.dueDate) })
                      : t('{amount} owed', { amount: money(p.balance, p.currencyId) })
                    : t(paymentMethodLabel(p.paymentMethod))}
                </div>
              </td>
              {!compact && (
                <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-0.5">
                    {p.balance > 0 && (
                      <IconButton icon={HandCoins} tone="brand" label={t('Pay this bill')} onClick={() => actions.addPayment({ purchaseId: p.id })} />
                    )}
                    <IconButton icon={Pencil} label={t('Edit order')} onClick={() => actions.editPurchase(p.id)} />
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableShell>
  );
}

const KIND_ICON = { sale: ReceiptText, purchase: Package, other: Wallet };

export function LedgerTable({ rows, empty }: { rows: LedgerItem[]; empty?: ReactNode }) {
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const actions = useActions();
  if (!rows.length) {
    return <>{empty ?? <EmptyState icon={Wallet} title={t('No payments found')} text={t('Try another period or search.')} />}</>;
  }
  return (
    <TableShell>
      <table className="table-base">
        <thead>
          <tr>
            <th>{t('Date')}</th>
            <th>{t('What')}</th>
            <th>{t('Contact')}</th>
            <th>{t('Service')}</th>
            <th>{t('Method')}</th>
            <th className="text-right">{t('Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const Icon = KIND_ICON[r.kind];
            const open = () => {
              if (r.saleId) actions.openSale(r.saleId);
              else if (r.purchaseId) actions.openPurchase(r.purchaseId);
              else
                actions.editPayment({
                  id: r.id,
                  direction: r.direction,
                  paymentDate: r.paymentDate,
                  amount: r.amount,
                  method: r.method,
                  saleId: null,
                  purchaseId: null,
                  contactId: r.contactId,
                  serviceId: r.serviceId,
                  category: r.category,
                  note: r.note,
                  createdAt: r.createdAt,
                  currencyId: r.currencyId,
                  rate: r.rate,
                });
            };
            const kindText =
              r.kind === 'sale'
                ? t('Payment for a sale')
                : r.kind === 'purchase'
                  ? t('Payment for an order')
                  : r.direction === 'in'
                    ? t('Other income')
                    : t('Other expense');
            return (
              <tr key={r.id} className="row-link" onClick={open}>
                <td className="whitespace-nowrap text-slate-600">{f.date(r.paymentDate)}</td>
                <td className="max-w-[20rem]">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        r.direction === 'in' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600',
                      )}
                    >
                      {r.direction === 'in' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-900">{r.description}</div>
                      <div className="flex items-center gap-1 truncate text-xs text-slate-500">
                        <Icon size={12} />
                        {kindText}
                        {r.note ? ` · ${r.note}` : ''}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="max-w-[12rem]">
                  <ContactCell name={r.contactName} company={r.contactCompany} />
                </td>
                <td className="max-w-[10rem] truncate">{r.serviceName ?? <span className="text-slate-400">—</span>}</td>
                <td>
                  <MethodLabel method={r.method} />
                </td>
                <td className="num">
                  <SignedAmount amount={r.amount} direction={r.direction} format={(cents) => money(cents, r.currencyId)} />
                  <MainValue cents={r.amount} currencyId={r.currencyId} rate={r.rate} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableShell>
  );
}

/** Saves rows as a CSV file (opens in Excel). Money is exported as plain numbers. */
export function useCsvExport() {
  const toast = useToast();
  const t = useT();
  return async (defaultName: string, headers: string[], rows: (string | number | null)[][]) => {
    try {
      const result = await api('data.exportCsv', { defaultName, headers, rows });
      if (result) toast.success(t('Exported to Excel file'), result.path);
    } catch (err) {
      toast.error(t('Could not export'), errorMessage(err));
    }
  };
}

export const centsToNumber = (cents: number) => Math.round(cents) / 100;
