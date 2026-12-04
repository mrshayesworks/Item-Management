import { paymentMethodLabel } from '@shared/constants';
import type { SaleDetail } from '@shared/types';
import { CheckCircle2, FileDown, FolderOpen, Printer, ReceiptText } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { ErrorState, LoadingBlock, useToast } from '@/components/ui/Feedback';
import { Switch } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useFormat, useT } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { contactLabel } from '../shared/contact';

// A sale receipt is printed alone: while it prints, the class "printing" on <html> hides everything but
// #print-root (see index.css). The screens show the receipt in a preview; the copy in #print-root is printed.

function PrintArea({ children }: { children: ReactNode }) {
  const [host] = useState(() => {
    let el = document.getElementById('print-root');
    if (!el) {
      el = document.createElement('div');
      el.id = 'print-root';
      document.body.appendChild(el);
    }
    return el;
  });
  return createPortal(children, host);
}

function startPrinting() {
  document.documentElement.classList.add('printing');
}

function stopPrinting() {
  document.documentElement.classList.remove('printing');
}

/** The receipt of a sale, as the buyer gets it: no costs or profit. Every amount is in the currency of the sale. */
export function SaleReceipt({ sale, showNotes }: { sale: SaleDetail; showNotes?: boolean }) {
  const { settings } = useSettings();
  const money = useMoney();
  const t = useT();
  const f = useFormat();
  const cur = (cents: number) => money(cents, sale.currencyId);
  const buyer = contactLabel(sale.buyerName, sale.buyerCompany);
  const seller = contactLabel(sale.sellerName, sale.sellerCompany);
  const hasBusiness = !!(settings.businessName || settings.businessPhone || settings.businessAddress);
  // The line amount is taken from the total, so that the receipt always adds up.
  const subtotal = sale.total + sale.discount;

  return (
    <div className="receipt mx-auto max-w-[42rem] bg-white text-[13px] leading-relaxed text-slate-800">
      <header className="flex items-start justify-between gap-6 border-b-2 border-slate-800 pb-4">
        <div className="min-w-0">
          {hasBusiness && (
            <>
              {settings.businessName && <div className="text-xl font-bold text-slate-900">{settings.businessName}</div>}
              {settings.businessAddress && <div className="whitespace-pre-line text-slate-600">{settings.businessAddress}</div>}
              {settings.businessPhone && (
                <div className="text-slate-600">
                  {t('Phone')}: {settings.businessPhone}
                </div>
              )}
            </>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-xl font-bold uppercase tracking-wide text-slate-900">{t('Receipt')}</div>
          <div className="font-medium">{t('No. {number}', { number: sale.id })}</div>
          <div>{f.date(sale.saleDate)}</div>
        </div>
      </header>

      {(buyer || sale.buyerPhone || seller || sale.reference) && (
        <section className="mt-4 grid grid-cols-2 gap-6">
          <div>
            {(buyer || sale.buyerPhone) && (
              <>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('Buyer')}</div>
                {sale.buyerName && <div className="font-medium text-slate-900">{sale.buyerName}</div>}
                {sale.buyerCompany && <div>{sale.buyerCompany}</div>}
                {sale.buyerPhone && <div>{sale.buyerPhone}</div>}
              </>
            )}
          </div>
          <div className="text-right">
            {seller && (
              <div>
                <span className="text-slate-500">{t('Seller / provider')}:</span> {seller}
              </div>
            )}
            {sale.reference && (
              <div>
                <span className="text-slate-500">{t('Receipt / reference no.')}:</span> {sale.reference}
              </div>
            )}
          </div>
        </section>
      )}

      <table className="mt-5 w-full border-collapse">
        <thead>
          <tr className="border-b border-slate-300 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th className="py-1.5 pr-3 font-semibold">{t('Description')}</th>
            <th className="py-1.5 pr-3 text-right font-semibold">{t('Quantity')}</th>
            <th className="py-1.5 pr-3 text-right font-semibold">{t('Price')}</th>
            <th className="py-1.5 text-right font-semibold">{t('Amount')}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-slate-200 align-top">
            <td className="py-2 pr-3">
              <div className="font-medium text-slate-900">{sale.serviceName}</div>
              {sale.description && <div className="whitespace-pre-line text-slate-600">{sale.description}</div>}
            </td>
            <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{f.qty(sale.quantity)}</td>
            <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{cur(sale.unitPrice)}</td>
            <td className="whitespace-nowrap py-2 text-right tabular-nums">{cur(subtotal)}</td>
          </tr>
        </tbody>
      </table>

      <div className="ml-auto mt-3 w-full max-w-[24rem] space-y-1 tabular-nums">
        {sale.discount !== 0 && (
          <>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">{t('Subtotal')}</span>
              <span className="whitespace-nowrap">{cur(subtotal)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">{t('Discount')}</span>
              <span className="whitespace-nowrap">−{cur(sale.discount)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between gap-4 border-t-2 border-slate-800 pt-1.5 text-base font-bold text-slate-900">
          <span>{t('Total')}</span>
          <span className="whitespace-nowrap">{cur(sale.total)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-600">{t('Paid')}</span>
          <span className="whitespace-nowrap">{cur(sale.paid)}</span>
        </div>
        {sale.balance > 0 && (
          <div className="flex justify-between gap-4 font-semibold text-slate-900">
            <span>{sale.dueDate ? t('Still owed · pay by {date}', { date: f.date(sale.dueDate) }) : t('Still owed')}</span>
            <span className="whitespace-nowrap">{cur(sale.balance)}</span>
          </div>
        )}
      </div>

      {sale.payments.length > 0 && (
        <section className="mt-5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('Payments')}</div>
          <table className="mt-1 w-full border-collapse">
            <tbody>
              {sale.payments.map((p) => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className="py-1 pr-3">{f.date(p.paymentDate)}</td>
                  <td className="py-1 pr-3">{t(paymentMethodLabel(p.method))}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">{cur(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {showNotes && sale.notes && (
        <section className="mt-5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('Notes')}</div>
          <div className="whitespace-pre-line">{sale.notes}</div>
        </section>
      )}

      <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-slate-500">
        <div className="font-medium text-slate-700">{t('Thank you!')}</div>
        <div className="text-[11px]">{t('Printed on {date}', { date: f.dateTime(new Date().toISOString()) })}</div>
      </footer>
    </div>
  );
}

/** The file name offered when a receipt is saved: "Receipt 12 - Anna Lee - 2026-12-04". */
function receiptFileName(sale: SaleDetail, word: string): string {
  const who = contactLabel(sale.buyerName, sale.buyerCompany) ?? sale.serviceName;
  return `${word} ${sale.id} - ${who} - ${sale.saleDate}`;
}

/** Shows the receipt of a sale, to save it as a PDF file or print it. */
export function ReceiptDialog({ saleId, onClose }: { saleId: number | null; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const { data, error, reload } = useQuery(() => (saleId ? api('sales.get', saleId) : Promise.resolve(null)), [saleId]);
  const sale = data && data.id === saleId ? data : null;
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);

  useEffect(() => {
    setSavedPath(null);
    setShowNotes(false);
    if (!saleId) stopPrinting();
  }, [saleId]);

  // Never leave the page in "printing" mode (the Help guide prints the whole page).
  useEffect(() => stopPrinting, []);
  useEffect(() => {
    window.addEventListener('afterprint', stopPrinting);
    return () => window.removeEventListener('afterprint', stopPrinting);
  }, []);

  const savePdf = async () => {
    if (!sale) return;
    setSaving(true);
    startPrinting();
    try {
      const result = await api('print.savePdf', { name: receiptFileName(sale, t('Receipt')) });
      if (result) {
        setSavedPath(result.path);
        toast.success(t('Receipt saved as PDF'), result.path);
      }
    } catch (err) {
      toast.error(t('Could not save'), errorMessage(err));
    } finally {
      stopPrinting();
      setSaving(false);
    }
  };

  const print = () => {
    startPrinting();
    window.print();
  };

  const openFile = async () => {
    if (!savedPath) return;
    try {
      await api('print.openFile', savedPath);
    } catch (err) {
      toast.error(t('Could not open the file'), errorMessage(err));
    }
  };

  return (
    <Modal
      open={!!saleId}
      onClose={onClose}
      size="lg"
      icon={ReceiptText}
      title={sale ? t('Receipt No. {number}', { number: sale.id }) : t('Receipt')}
      description={t('Save the receipt as a PDF file (to send or keep it), or print it on paper.')}
      footer={
        <>
          <CancelButton>{t('Close')}</CancelButton>
          <Button icon={Printer} disabled={!sale} onClick={print}>
            {t('Print')}
          </Button>
          <Button variant="primary" icon={FileDown} disabled={!sale} loading={saving} onClick={() => void savePdf()}>
            {t('Save as PDF')}
          </Button>
        </>
      }
    >
      {error && !sale ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !sale ? (
        <LoadingBlock />
      ) : (
        <div className="space-y-4">
          {savedPath && (
            <div className="flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-inset ring-emerald-200">
              <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t('Receipt saved as PDF')}</div>
                <div className="truncate text-emerald-800" title={savedPath}>
                  {savedPath}
                </div>
              </div>
              <Button size="sm" icon={FolderOpen} onClick={() => void openFile()}>
                {t('Open the file')}
              </Button>
            </div>
          )}
          {sale.notes && (
            <Switch
              checked={showNotes}
              onChange={setShowNotes}
              label={t('Show the notes on the receipt')}
              description={t('Notes are often only for you, so they are not printed unless you turn this on.')}
            />
          )}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <SaleReceipt sale={sale} showNotes={showNotes} />
          </div>
          <PrintArea>
            <SaleReceipt sale={sale} showNotes={showNotes} />
          </PrintArea>
        </div>
      )}
    </Modal>
  );
}
