import { paymentMethodLabel, type PaymentMethod, type ServiceType } from '@shared/constants';
import type { PaymentStatus } from '@shared/types';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  CircleDot,
  Clock,
  Store,
  UtensilsCrossed,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { PAYMENT_ICONS } from './Form';

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  icon: Icon,
  flush,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  icon?: LucideIcon;
  /** No padding around the content (for tables that touch the card edges). */
  flush?: boolean;
}) {
  return (
    <section className={cn('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center gap-3 px-5 pb-1 pt-4">
          {Icon && <Icon size={18} className="text-slate-400" />}
          <div className="min-w-0 flex-1">
            {title && <h3 className="font-semibold text-slate-900">{title}</h3>}
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(flush ? (title || actions ? 'pt-3' : '') : title || actions ? 'px-5 pb-5 pt-3' : 'p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

const TONES = {
  brand: 'bg-brand-50 text-brand-600',
  green: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  red: 'bg-rose-50 text-rose-600',
  violet: 'bg-violet-50 text-violet-600',
  sky: 'bg-sky-50 text-sky-600',
  slate: 'bg-slate-100 text-slate-500',
};
export type Tone = keyof typeof TONES;

/** A headline number: label, value and a short explanation. */
export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'brand',
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  onClick?: () => void;
  className?: string;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'card flex min-w-0 items-start gap-3.5 p-4 text-left',
        onClick && 'transition hover:border-brand-200 hover:shadow-md',
        className,
      )}
    >
      {Icon && (
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TONES[tone])}>
          <Icon size={20} />
        </div>
      )}
      <div className="min-w-0">
        <div className="text-sm text-slate-500">{label}</div>
        <div className="mt-0.5 truncate text-[1.45rem] font-semibold leading-tight text-slate-900">{value}</div>
        {sub && <div className="mt-1 text-xs leading-snug text-slate-500">{sub}</div>}
      </div>
    </Comp>
  );
}

const BADGE_TONES = {
  gray: 'bg-slate-100 text-slate-600 ring-slate-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export function Badge({
  tone = 'gray',
  icon: Icon,
  children,
  className,
}: {
  tone?: keyof typeof BADGE_TONES;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        BADGE_TONES[tone],
        className,
      )}
    >
      {Icon && <Icon size={12} strokeWidth={2.4} />}
      {children}
    </span>
  );
}

/** Paid / partly paid / unpaid, always with an icon and a word (never color alone). */
export function StatusBadge({ status, overdue }: { status: PaymentStatus; overdue?: boolean }) {
  const t = useT();
  if (overdue) {
    return (
      <Badge tone="red" icon={AlertTriangle}>
        {t('Overdue')}
      </Badge>
    );
  }
  if (status === 'paid') {
    return (
      <Badge tone="green" icon={CheckCircle2}>
        {t('Paid')}
      </Badge>
    );
  }
  if (status === 'partial') {
    return (
      <Badge tone="amber" icon={CircleDashed}>
        {t('Partly paid')}
      </Badge>
    );
  }
  return (
    <Badge tone="red" icon={Clock}>
      {t('Not paid')}
    </Badge>
  );
}

export function TypeBadge({ type }: { type: ServiceType | null | undefined }) {
  const t = useT();
  if (!type) return null;
  return type === 'restaurant' ? (
    <Badge tone="violet" icon={UtensilsCrossed}>
      {t('Restaurant')}
    </Badge>
  ) : (
    <Badge tone="brand" icon={Wrench}>
      {t('Normal')}
    </Badge>
  );
}

export function MethodLabel({ method, className }: { method: PaymentMethod | string; className?: string }) {
  const t = useT();
  const Icon = PAYMENT_ICONS[method as PaymentMethod] ?? CircleDot;
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-slate-600', className)}>
      <Icon size={14} className="text-slate-400" />
      {t(paymentMethodLabel(method))}
    </span>
  );
}

export interface TabItem<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  tabs: TabItem<T>[];
  className?: string;
}) {
  return (
    <div role="tablist" className={cn('flex gap-1 border-b border-slate-200', className)}>
      {tabs.map((t) => {
        const active = t.value === value;
        const Icon = t.icon;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              '-mb-px inline-flex items-center gap-2 border-b-2 px-4 pb-3 pt-2 text-[0.95rem] font-medium transition-colors',
              active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800',
            )}
          >
            {Icon && <Icon size={17} />}
            {t.label}
            {t.count !== undefined && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs tabular-nums',
                  active ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const t = useT();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <span>{t('Showing {first}–{last} of {total}', { first, last, total })}</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
        >
          <ChevronLeft size={16} /> {t('Previous')}
        </button>
        <span className="px-2 tabular-nums">{t('Page {page} of {pages}', { page, pages })}</span>
        <button
          type="button"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
        >
          {t('Next')} <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon: Icon = Store,
  actions,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {back && <div className="mb-3">{back}</div>}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-card ring-1 ring-slate-200/80">
          <Icon size={24} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <div className="mt-0.5 text-[0.95rem] text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Label / value pairs for detail views. */
export function DetailList({ items, columns = 2 }: { items: { label: string; value: ReactNode; wide?: boolean }[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', columns === 1 ? 'grid-cols-1' : columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      {items.map((item) => (
        <div key={item.label} className={cn('min-w-0', item.wide && 'col-span-full')}>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{item.label}</dt>
          <dd className="mt-1 break-words text-[0.95rem] text-slate-800">{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Money in (+, green) or out (−, red), with the sign so color is never the only signal. */
export function SignedAmount({ amount, direction, format }: { amount: number; direction: 'in' | 'out'; format: (c: number) => string }) {
  return (
    <span className={cn('font-semibold tabular-nums', direction === 'in' ? 'text-emerald-700' : 'text-rose-700')}>
      {direction === 'in' ? '+' : '−'}
      {format(amount)}
    </span>
  );
}

export function Hint({ children, tone = 'info', icon: Icon, className }: { children: ReactNode; tone?: 'info' | 'warn'; icon?: LucideIcon; className?: string }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm leading-relaxed',
        tone === 'warn' ? 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200' : 'bg-brand-50/70 text-brand-900 ring-1 ring-inset ring-brand-100',
        className,
      )}
    >
      {Icon && <Icon size={17} className={cn('mt-0.5 shrink-0', tone === 'warn' ? 'text-amber-600' : 'text-brand-600')} />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
