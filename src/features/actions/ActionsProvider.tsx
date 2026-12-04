import type { Direction, Payment } from '@shared/types';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { PurchaseForm, type PurchaseDefaults } from '../materials/PurchaseForm';
import { SaleForm, type SaleDefaults } from '../services/SaleForm';
import { ReceiptDialog } from '../services/SaleReceipt';
import { BillPaymentForm, OtherTransactionForm, type BillTarget } from '../transactions/PaymentForms';
import { PurchaseDrawer, SaleDrawer } from './Drawers';

/** Actions that can be started from any screen (quick buttons, lists, details). */
export interface Actions {
  openSale(id: number): void;
  openPurchase(id: number): void;
  /** The receipt of a sale, to save as PDF or print. */
  openReceipt(saleId: number): void;
  newSale(defaults?: SaleDefaults): void;
  editSale(id: number): void;
  newPurchase(defaults?: PurchaseDefaults): void;
  editPurchase(id: number): void;
  addPayment(target: BillTarget): void;
  editPayment(payment: Payment): void;
  newOther(direction?: Direction): void;
}

type ModalState =
  | { kind: 'sale'; saleId?: number; defaults?: SaleDefaults }
  | { kind: 'purchase'; purchaseId?: number; defaults?: PurchaseDefaults }
  | { kind: 'bill-payment'; target?: BillTarget; payment?: Payment }
  | { kind: 'other'; direction?: Direction; payment?: Payment }
  | null;

const ActionsContext = createContext<Actions | null>(null);

export function ActionsProvider({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<ModalState>(null);
  const [saleId, setSaleId] = useState<number | null>(null);
  const [purchaseId, setPurchaseId] = useState<number | null>(null);
  const [receiptId, setReceiptId] = useState<number | null>(null);

  const actions = useMemo<Actions>(
    () => ({
      openSale: (id) => setSaleId(id),
      openPurchase: (id) => setPurchaseId(id),
      openReceipt: (id) => setReceiptId(id),
      newSale: (defaults) => setModal({ kind: 'sale', defaults }),
      editSale: (id) => setModal({ kind: 'sale', saleId: id }),
      newPurchase: (defaults) => setModal({ kind: 'purchase', defaults }),
      editPurchase: (id) => setModal({ kind: 'purchase', purchaseId: id }),
      addPayment: (target) => setModal({ kind: 'bill-payment', target }),
      editPayment: (payment) =>
        setModal(payment.saleId || payment.purchaseId ? { kind: 'bill-payment', payment } : { kind: 'other', payment }),
      newOther: (direction) => setModal({ kind: 'other', direction }),
    }),
    [],
  );

  const close = () => setModal(null);
  return (
    <ActionsContext.Provider value={actions}>
      {children}
      <SaleDrawer saleId={saleId} onClose={() => setSaleId(null)} />
      <PurchaseDrawer purchaseId={purchaseId} onClose={() => setPurchaseId(null)} />
      <ReceiptDialog saleId={receiptId} onClose={() => setReceiptId(null)} />
      <SaleForm
        open={modal?.kind === 'sale'}
        onClose={close}
        saleId={modal?.kind === 'sale' ? modal.saleId : undefined}
        defaults={modal?.kind === 'sale' ? modal.defaults : undefined}
      />
      <PurchaseForm
        open={modal?.kind === 'purchase'}
        onClose={close}
        purchaseId={modal?.kind === 'purchase' ? modal.purchaseId : undefined}
        defaults={modal?.kind === 'purchase' ? modal.defaults : undefined}
      />
      <BillPaymentForm
        open={modal?.kind === 'bill-payment'}
        onClose={close}
        target={modal?.kind === 'bill-payment' ? modal.target ?? null : null}
        payment={modal?.kind === 'bill-payment' ? modal.payment : undefined}
      />
      <OtherTransactionForm
        open={modal?.kind === 'other'}
        onClose={close}
        direction={modal?.kind === 'other' ? modal.direction : undefined}
        payment={modal?.kind === 'other' ? modal.payment : undefined}
      />
    </ActionsContext.Provider>
  );
}

export function useActions(): Actions {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error('useActions must be used inside ActionsProvider');
  return ctx;
}
