import { contactRoleLabel } from '@shared/constants';
import type { ContactRole } from '@shared/types';
import { useMemo, useState } from 'react';
import { Combobox } from '@/components/ui/Combobox';
import { Badge, TypeBadge } from '@/components/ui/Display';
import { api } from '@/lib/api';
import { useMoney } from '@/lib/currencies';
import { useQuery } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { ContactForm } from '../contacts/ContactForm';

export function useContactOptions() {
  return useQuery(() => api('contacts.options'), []);
}

export function useMaterialOptions() {
  return useQuery(() => api('materials.options'), []);
}

export function useServiceOptions() {
  return useQuery(() => api('services.options'), []);
}

export function ContactPicker({
  value,
  onChange,
  role,
  invalid,
  placeholder,
  id,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  role: 'buyer' | 'seller';
  invalid?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const { data } = useContactOptions();
  const t = useT();
  const [creating, setCreating] = useState<string | null>(null);
  const options = useMemo(() => {
    const fits = (r: ContactRole) => r === 'both' || r === role;
    return [...(data ?? [])]
      .sort((a, b) => Number(fits(b.role)) - Number(fits(a.role)))
      .map((c) => ({
        value: c.id,
        label: c.name,
        // Company and phone help to pick the right person; the job is used only for searching.
        hint: [c.company, c.phone].filter(Boolean).join(' · ') || c.job || null,
        keywords: [c.company, c.phone, c.job].filter(Boolean).join(' '),
        badge: <Badge tone={c.role === 'seller' ? 'amber' : c.role === 'buyer' ? 'blue' : 'gray'}>{t(contactRoleLabel(c.role))}</Badge>,
      }));
  }, [data, role, t]);
  return (
    <>
      <Combobox
        id={id}
        options={options}
        value={value}
        onChange={onChange}
        invalid={invalid}
        placeholder={placeholder ?? (role === 'buyer' ? t('Search buyer by name or phone…') : t('Search seller by name or phone…'))}
        onCreate={(text) => setCreating(text)}
        createLabel={(text) => (role === 'buyer' ? t('Add “{text}” as a new buyer', { text }) : t('Add “{text}” as a new seller', { text }))}
        emptyText={t('No contact found. Type the full name to add a new one.')}
      />
      <ContactForm
        open={creating !== null}
        onClose={() => setCreating(null)}
        initialName={creating ?? ''}
        defaultRole={role}
        onSaved={(c) => onChange(c.id)}
      />
    </>
  );
}

export function ServicePicker({
  value,
  onChange,
  invalid,
  placeholder,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  invalid?: boolean;
  placeholder?: string;
}) {
  const { data } = useServiceOptions();
  const money = useMoney();
  const t = useT();
  const options = useMemo(
    () =>
      (data ?? [])
        .filter((s) => s.isActive || s.id === value)
        .map((s) => ({
          value: s.id,
          label: s.name,
          hint:
            s.type === 'restaurant'
              ? t('Restaurant sales (no buyer or materials per sale)')
              : s.unit
                ? t('Price {price} per {unit}', { price: money(s.defaultPrice, s.currencyId), unit: s.unit })
                : t('Price {price}', { price: money(s.defaultPrice, s.currencyId) }),
          badge: <TypeBadge type={s.type} />,
        })),
    [data, money, value, t],
  );
  return (
    <Combobox
      options={options}
      value={value}
      onChange={onChange}
      invalid={invalid}
      placeholder={placeholder ?? t('Choose the service…')}
      allowClear={false}
      emptyText={t('No services yet. Add one in Services & sales → Services.')}
    />
  );
}
