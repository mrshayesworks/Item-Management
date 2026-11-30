import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';

export interface ComboOption {
  value: number;
  label: string;
  hint?: string | null;
  badge?: ReactNode;
  keywords?: string | null;
}

interface ComboboxProps {
  options: ComboOption[];
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  /** When set, typing a new name offers "Add ..." which calls this with the typed text. */
  onCreate?: (text: string) => void;
  createLabel?: (text: string) => string;
  invalid?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  emptyText?: string;
  id?: string;
}

const MAX_SHOWN = 200;

/** A searchable drop-down list: click, type a few letters, pick. */
export function Combobox({
  options,
  value,
  onChange,
  placeholder,
  onCreate,
  createLabel,
  invalid,
  disabled,
  allowClear = true,
  emptyText,
  id,
}: ComboboxProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  const filtered = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length
      ? options.filter((o) => {
          const hay = `${o.label} ${o.hint ?? ''} ${o.keywords ?? ''}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : options;
    return list.slice(0, MAX_SHOWN);
  }, [options, query]);

  const trimmed = query.trim();
  const showCreate = !!onCreate && trimmed.length > 0 && !options.some((o) => o.label.toLowerCase() === trimmed.toLowerCase());
  const total = filtered.length + (showCreate ? 1 : 0);

  const updateRect = useCallback(() => {
    if (inputRef.current) setRect(inputRef.current.getBoundingClientRect());
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updateRect();
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open, updateRect]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const pick = (index: number) => {
    if (index < filtered.length) {
      onChange(filtered[index].value);
      close();
    } else if (showCreate && onCreate) {
      onCreate(trimmed);
      close();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(total - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (open && total > 0) {
        e.preventDefault();
        pick(active);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    } else if (e.key === 'Tab') {
      close();
    }
  };

  const spaceBelow = rect ? window.innerHeight - rect.bottom : 0;
  const openUp = !!rect && spaceBelow < 260 && rect.top > spaceBelow;

  return (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        autoComplete="off"
        disabled={disabled}
        className={cn('input pl-9', allowClear && selected ? 'pr-16' : 'pr-9', invalid && 'input-error', selected && !open && 'font-medium')}
        placeholder={selected ? selected.label : placeholder ?? t('Type to search…')}
        value={open ? query : selected?.label ?? ''}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!open) setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
        {allowClear && selected && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            title={t('Clear')}
            aria-label={t('Clear')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(null)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={15} />
          </button>
        )}
        <ChevronDown size={16} className="pointer-events-none mr-1 text-slate-400" />
      </div>
      {open &&
        rect &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            style={{
              position: 'fixed',
              left: rect.left,
              width: Math.max(rect.width, 260),
              ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
            }}
            className="z-[80] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-pop"
          >
            {filtered.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                data-index={i}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(i)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[0.95rem]',
                  i === active ? 'bg-brand-50 text-brand-900' : 'text-slate-700',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate', o.value === value && 'font-semibold')}>{o.label}</div>
                  {o.hint && <div className="truncate text-xs text-slate-500">{o.hint}</div>}
                </div>
                {o.badge}
                {o.value === value && <Check size={16} className="shrink-0 text-brand-600" />}
              </div>
            ))}
            {showCreate && (
              <div
                role="option"
                aria-selected={false}
                data-index={filtered.length}
                onMouseEnter={() => setActive(filtered.length)}
                onClick={() => pick(filtered.length)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2.5 text-[0.95rem] font-medium text-brand-700',
                  active === filtered.length ? 'bg-brand-50' : '',
                )}
              >
                <Plus size={16} />
                <span className="truncate">{createLabel ? createLabel(trimmed) : t('Add “{text}” as new', { text: trimmed })}</span>
              </div>
            )}
            {total === 0 && <div className="px-3 py-3 text-sm text-slate-500">{emptyText ?? t('Nothing found')}</div>}
          </div>,
          document.body,
        )}
    </div>
  );
}
