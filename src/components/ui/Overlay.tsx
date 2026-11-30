import { X, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { Button, IconButton } from './Button';
import { ConfirmContextBridge } from './confirmBridge';

/** Lets buttons inside a dialog close it the safe way (asking first if there are unsaved changes). */
const ModalCloseContext = createContext<(() => void) | null>(null);

export function CancelButton({ children }: { children?: ReactNode }) {
  const close = useContext(ModalCloseContext);
  const t = useT();
  return <Button onClick={() => close?.()}>{children ?? t('Cancel')}</Button>;
}

// Only the top-most dialog reacts to the Escape key.
const overlayStack: number[] = [];
let overlaySeq = 0;

function useOverlay(open: boolean, onEscape: () => void) {
  const idRef = useRef(0);
  if (idRef.current === 0) idRef.current = ++overlaySeq;
  const escRef = useRef(onEscape);
  escRef.current = onEscape;

  useEffect(() => {
    if (!open) return undefined;
    const id = idRef.current;
    overlayStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (overlayStack[overlayStack.length - 1] !== id) return;
      e.preventDefault();
      escRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const i = overlayStack.lastIndexOf(id);
      if (i >= 0) overlayStack.splice(i, 1);
    };
  }, [open]);
}

/** Asks "Discard changes?" before closing a form the user has typed into. */
function useGuardedClose(onClose: () => void, dirty?: boolean) {
  const confirm = useContext(ConfirmContextBridge);
  const t = useT();
  return useCallback(async () => {
    if (dirty && confirm) {
      const ok = await confirm({
        title: t('Discard your changes?'),
        message: t('What you typed in this form has not been saved and will be lost.'),
        confirmText: t('Discard'),
        cancelText: t('Keep editing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    onClose();
  }, [confirm, dirty, onClose, t]);
}

const MODAL_WIDTH = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  iconTone?: 'brand' | 'danger' | 'success';
  size?: keyof typeof MODAL_WIDTH;
  dirty?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
}

export function Modal({ open, onClose, title, description, icon: Icon, iconTone = 'brand', size = 'md', dirty, footer, children }: ModalProps) {
  const requestClose = useGuardedClose(onClose, dirty);
  const t = useT();
  useOverlay(open, () => void requestClose());
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const first = panel.querySelector<HTMLElement>(
        '[data-autofocus], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
      );
      first?.focus();
    }, 30);
    return () => clearTimeout(t);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center overflow-y-auto bg-slate-900/45 p-4 pt-[5vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !dirty) onClose();
      }}
    >
      <ModalCloseContext.Provider value={() => void requestClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        className={cn('flex max-h-[90vh] w-full animate-scale-in flex-col rounded-2xl bg-white shadow-pop', MODAL_WIDTH[size])}
      >
        <header className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          {Icon && (
            <div
              className={cn(
                'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                iconTone === 'danger' && 'bg-rose-50 text-rose-600',
                iconTone === 'brand' && 'bg-brand-50 text-brand-600',
                iconTone === 'success' && 'bg-emerald-50 text-emerald-600',
              )}
            >
              <Icon size={20} />
            </div>
          )}
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="text-lg font-semibold leading-snug text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <IconButton icon={X} label={t('Close')} onClick={() => void requestClose()} />
        </header>
        {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>}
        {footer && (
          <footer className="flex items-center justify-end gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
            {footer}
          </footer>
        )}
      </div>
      </ModalCloseContext.Provider>
    </div>,
    document.body,
  );
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  width?: 'md' | 'lg';
}

/** Panel that slides in from the right, used to show the details of one record. */
export function Drawer({ open, onClose, title, subtitle, badges, footer, children, width = 'md' }: DrawerProps) {
  const t = useT();
  useOverlay(open, onClose);
  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-40 flex animate-fade-in justify-end bg-slate-900/30"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        className={cn(
          'flex h-full w-full animate-slide-in flex-col bg-white shadow-pop',
          width === 'lg' ? 'max-w-[720px]' : 'max-w-[580px]',
        )}
      >
        <header className="flex items-start gap-3 border-b border-slate-100 px-6 py-5">
          <div className="min-w-0 flex-1">
            {badges && <div className="mb-2 flex flex-wrap items-center gap-2">{badges}</div>}
            <h2 className="text-xl font-semibold leading-snug text-slate-900">{title}</h2>
            {subtitle && <div className="mt-1 text-sm text-slate-500">{subtitle}</div>}
          </div>
          <IconButton icon={X} label={t('Close')} onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}
