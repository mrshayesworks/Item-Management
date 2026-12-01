import { Building2, Phone } from 'lucide-react';
import type { ReactNode } from 'react';

interface ContactCellProps {
  name: string | null | undefined;
  company?: string | null;
  phone?: string | null;
  /** Shown when there is no contact. */
  empty?: ReactNode;
}

/**
 * A buyer or a seller as shown in lists: the name, then the company and the phone number on their own
 * lines (each only when it is known), so the right person can be found and called at a glance.
 */
export function ContactCell({ name, company, phone, empty }: ContactCellProps) {
  if (!name) return <span className="text-slate-400">{empty ?? '—'}</span>;
  return (
    <div className="min-w-0">
      <div className="truncate text-slate-800" title={name}>
        {name}
      </div>
      {company && company !== name && (
        <div className="flex min-w-0 items-center gap-1 text-xs text-slate-600" title={company}>
          <Building2 size={12} className="shrink-0 text-slate-400" aria-hidden />
          <span className="truncate">{company}</span>
        </div>
      )}
      {phone && (
        <div className="flex items-center gap-1 whitespace-nowrap text-xs text-slate-500">
          <Phone size={12} className="shrink-0 text-slate-400" aria-hidden />
          {phone}
        </div>
      )}
    </div>
  );
}

/** "Name (Company)" for places with room for one line only. */
export function contactLabel(name: string | null | undefined, company?: string | null): string | null {
  if (!name) return null;
  return company && company !== name ? `${name} (${company})` : name;
}
