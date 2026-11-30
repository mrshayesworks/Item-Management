import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, X, XCircle, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { Button } from './Button';
import { ConfirmContextBridge, type ConfirmFn, type ConfirmOptions } from './confirmBridge';
import { Modal } from './Overlay';

export type { ConfirmOptions };

// ---------------------------------------------------------------- toasts

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
}

interface ToastApi {
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TOAST_STYLE: Record<ToastTone, { icon: LucideIcon; className: string }> = {
  success: { icon: CheckCircle2, className: 'text-emerald-600' },
  error: { icon: XCircle, className: 'text-rose-600' },
  info: { icon: Info, className: 'text-brand-600' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const remove = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback(
    (tone: ToastTone, title: string, message?: string) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-3), { id, tone, title, message }]);
      setTimeout(() => remove(id), tone === 'error' ? 7000 : 3500);
    },
    [remove],
  );

  const apiValue = useMemo<ToastApi>(
    () => ({
      success: (t, m) => push('success', t, m),
      error: (t, m) => push('error', t, m),
      info: (t, m) => push('info', t, m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={apiValue}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed bottom-5 right-5 z-[70] flex w-[380px] flex-col gap-2">
          {toasts.map((item) => {
            const { icon: Icon, className } = TOAST_STYLE[item.tone];
            return (
              <div
                key={item.id}
                role="status"
                className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-pop"
              >
                <Icon size={20} className={cn('mt-0.5 shrink-0', className)} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900">{item.title}</div>
                  {item.message && <div className="mt-0.5 text-sm text-slate-500">{item.message}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => remove(item.id)}
                  className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label={t('Close')}
                >
                  <X size={16} />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

// ---------------------------------------------------------------- confirm dialog

const ConfirmContext = ConfirmContextBridge;

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [current, setCurrent] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) =>
      new Promise<boolean>((resolve) => {
        setCurrent({ ...options, resolve });
      }),
    [],
  );

  const close = (ok: boolean) => {
    current?.resolve(ok);
    setCurrent(null);
  };

  const danger = current?.tone !== 'primary';
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={!!current}
        onClose={() => close(false)}
        size="sm"
        icon={danger ? AlertTriangle : Info}
        iconTone={danger ? 'danger' : 'brand'}
        title={current?.title ?? ''}
        footer={
          <>
            <Button onClick={() => close(false)}>{current?.cancelText ?? t('Cancel')}</Button>
            <Button variant={danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
              {current?.confirmText ?? t('OK')}
            </Button>
          </>
        }
      >
        {current?.message && <div className="text-[0.95rem] leading-relaxed text-slate-600">{current.message}</div>}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ctx;
}

// ---------------------------------------------------------------- loading / empty / error

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cn('animate-spin text-brand-600', className)} />;
}

export function LoadingBlock({ label, className }: { label?: string; className?: string }) {
  const t = useT();
  return (
    <div className={cn('flex items-center justify-center gap-3 py-16 text-slate-500', className)}>
      <Spinner />
      <span>{label ?? t('Loading…')}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
        <Icon size={26} />
      </div>
      <div className="text-base font-semibold text-slate-800">{title}</div>
      {text && <div className="mt-1 max-w-md text-sm leading-relaxed text-slate-500">{text}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
        <AlertTriangle size={26} />
      </div>
      <div className="text-base font-semibold text-slate-800">{t('Something went wrong')}</div>
      <div className="mt-1 max-w-md text-sm text-slate-500">{error.message}</div>
      {onRetry && (
        <Button className="mt-5" icon={RefreshCw} onClick={onRetry}>
          {t('Try again')}
        </Button>
      )}
    </div>
  );
}
