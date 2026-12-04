import { useMemo, useState } from 'react';
import { Combobox } from '@/components/ui/Combobox';
import { useMoney } from '@/lib/currencies';
import { useT } from '@/lib/i18n';
import { useMaterialOptions } from '../shared/pickers';
import { MaterialForm } from './MaterialForm';

export function MaterialPicker({
  value,
  onChange,
  invalid,
  placeholder,
  exclude,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  invalid?: boolean;
  placeholder?: string;
  exclude?: number[];
}) {
  const { data } = useMaterialOptions();
  const money = useMoney();
  const t = useT();
  const [creating, setCreating] = useState<string | null>(null);
  const options = useMemo(
    () =>
      (data ?? [])
        .filter((m) => m.id === value || !exclude?.includes(m.id))
        .map((m) => ({
          value: m.id,
          label: m.name,
          hint: [m.currentPrice !== null ? t('{price} per {unit}', { price: money(m.currentPrice, m.currencyId), unit: m.unit }) : m.unit, m.category]
            .filter(Boolean)
            .join(' · '),
          keywords: m.category,
        })),
    [data, exclude, money, value, t],
  );
  return (
    <>
      <Combobox
        options={options}
        value={value}
        onChange={onChange}
        invalid={invalid}
        placeholder={placeholder ?? t('Search material…')}
        onCreate={(text) => setCreating(text)}
        createLabel={(text) => t('Register “{text}” as a new material', { text })}
      />
      <MaterialForm
        open={creating !== null}
        onClose={() => setCreating(null)}
        initialName={creating ?? ''}
        allowFirstOrder={false}
        onSaved={(m) => onChange(m.id)}
      />
    </>
  );
}
