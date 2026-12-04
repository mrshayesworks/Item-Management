import { PAYMENT_METHODS, type PaymentMethod } from '@shared/constants';
import {
  AlertCircle,
  Banknote,
  ChevronDown,
  CreditCard,
  FileText,
  Landmark,
  MoreHorizontal,
  ScrollText,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '@/lib/cn';
import { useCurrencies } from '@/lib/currencies';
import { useT } from '@/lib/i18n';

interface FieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  labelRight?: ReactNode;
  children: ReactNode;
}

export function Field({ label, hint, error, required, htmlFor, className, labelRight, children }: FieldProps) {
  return (
    <div className={className}>
      {(label || labelRight) && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          {label && (
            <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
              {label}
              {required && <span className="ml-0.5 text-rose-500">*</span>}
            </label>
          )}
          {labelRight}
        </div>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-sm text-rose-600">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-sm text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ invalid, className, ...rest }, ref) {
  return <input ref={ref} className={cn('input', invalid && 'input-error', className)} {...rest} />;
});

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, rows = 3, ...rest },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn('input', invalid && 'input-error', className)} {...rest} />;
});

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean };

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid, className, children, ...rest },
  ref,
) {
  return (
    <div className={cn('relative', className)}>
      <select ref={ref} className={cn('input cursor-pointer appearance-none pr-9', invalid && 'input-error')} {...rest}>
        {children}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
  );
});

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  /** The currency of the amount (its symbol is shown inside the box). */
  currencyId: number | null | undefined;
};

/** Text box for an amount of money with the symbol of its currency shown inside. */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { value, onChange, invalid, className, currencyId, ...rest },
  ref,
) {
  const fmt = useCurrencies().format(currencyId);
  const symbol = fmt.currencySymbol;
  const before = fmt.currencyPosition === 'before';
  const pad = `calc(0.85rem + ${Math.max(symbol.length, 1) * 0.62}em)`;
  return (
    <div className={cn('relative', className)}>
      {symbol && (
        <span
          className={cn(
            'pointer-events-none absolute top-1/2 -translate-y-1/2 text-[0.95rem] text-slate-400',
            before ? 'left-3' : 'right-3',
          )}
        >
          {symbol}
        </span>
      )}
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        placeholder={fmt.currencyDecimals ? '0.00' : '0'}
        className={cn('input tabular-nums', invalid && 'input-error')}
        style={symbol ? (before ? { paddingLeft: pad } : { paddingRight: pad }) : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,\s]/g, ''))}
        onFocus={(e) => e.target.select()}
        {...rest}
      />
    </div>
  );
});

type QtyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  unit?: string | null;
  invalid?: boolean;
};

/** Text box for a quantity, with the unit (kg, pcs ...) shown inside. */
export const QtyInput = forwardRef<HTMLInputElement, QtyInputProps>(function QtyInput(
  { value, onChange, unit, invalid, className, ...rest },
  ref,
) {
  return (
    <div className={cn('relative', className)}>
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        className={cn('input tabular-nums', unit && 'pr-14', invalid && 'input-error')}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))}
        onFocus={(e) => e.target.select()}
        {...rest}
      />
      {unit && (
        <span className="pointer-events-none absolute right-3 top-1/2 max-w-[3.2rem] -translate-y-1/2 truncate text-sm text-slate-400">
          {unit}
        </span>
      )}
    </div>
  );
});

interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: LucideIcon;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div role="tablist" className={cn('inline-flex rounded-xl bg-slate-100 p-1', className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3.5 text-sm',
              active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            {Icon && <Icon size={size === 'sm' ? 13 : 15} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

interface ChoiceCardOption<T extends string> {
  value: T;
  title: string;
  description?: string;
  icon?: LucideIcon;
}

/** Large, easy-to-click choice cards (used for important either/or choices). */
export function ChoiceCards<T extends string>({
  value,
  onChange,
  options,
  disabled,
  columns = 2,
}: {
  value: T;
  onChange: (value: T) => void;
  options: ChoiceCardOption<T>[];
  disabled?: boolean;
  columns?: 2 | 3;
}) {
  const name = useId();
  return (
    <div className={cn('grid gap-3', columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <label
            key={o.value}
            className={cn(
              'relative flex cursor-pointer gap-3 rounded-2xl border-2 p-4 transition',
              active ? 'border-brand-500 bg-brand-50/60' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={active}
              disabled={disabled}
              onChange={() => onChange(o.value)}
            />
            {Icon && (
              <div
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                  active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500',
                )}
              >
                <Icon size={20} />
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">{o.title}</div>
              {o.description && <div className="mt-0.5 text-sm leading-snug text-slate-500">{o.description}</div>}
            </div>
            <span
              className={cn(
                'absolute right-3 top-3 h-4 w-4 rounded-full border-2',
                active ? 'border-brand-600 bg-brand-600 ring-2 ring-inset ring-white' : 'border-slate-300',
              )}
            />
          </label>
        );
      })}
    </div>
  );
}

export const PAYMENT_ICONS: Record<PaymentMethod, LucideIcon> = {
  cash: Banknote,
  card: CreditCard,
  bank: Landmark,
  bill: FileText,
  mobile: Smartphone,
  check: ScrollText,
  other: MoreHorizontal,
};

/** Payment method as big buttons with icons. */
export function PaymentMethodPicker({ value, onChange }: { value: PaymentMethod; onChange: (v: PaymentMethod) => void }) {
  const t = useT();
  return (
    <div className="grid grid-cols-4 gap-2">
      {PAYMENT_METHODS.map((m) => {
        const Icon = PAYMENT_ICONS[m.value];
        const active = value === m.value;
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => onChange(m.value)}
            className={cn(
              'flex h-11 items-center gap-2 rounded-xl border px-3 text-left text-sm font-medium transition',
              active
                ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-500/20'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
            )}
          >
            <Icon size={17} className={active ? 'text-brand-600' : 'text-slate-400'} />
            <span className="truncate">{t(m.label)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition-colors',
          checked ? 'bg-brand-600' : 'bg-slate-300',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
          )}
        />
      </button>
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {description && <span className="mt-0.5 block text-sm text-slate-500">{description}</span>}
      </span>
    </label>
  );
}

/** A datalist (typing suggestions) for a text input. */
export function Suggestions({ id, values }: { id: string; values: string[] }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );
}
