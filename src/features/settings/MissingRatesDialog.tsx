import { Coins } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { currencyLabel, useCurrencies } from '@/lib/currencies';
import { useI18n } from '@/lib/i18n';
import { FormError, useSubmit } from '../shared/forms';
import { RateInput } from '../shared/rate';

/**
 * After the login: asks for the exchange rates of the currencies that have none yet (data from the version
 * without rates). Records in them are left out of the totals until their rate is set. "Later" asks again at
 * the next start; the rates can also be set in Settings → Currencies.
 */
export function MissingRatesDialog() {
  const { t } = useI18n();
  const { missingRates, main } = useCurrencies();
  const { submit, saving, errors, formError } = useSubmit();
  const [later, setLater] = useState(false);
  const [rates, setRates] = useState<Record<number, number | null>>({});
  const open = missingRates.length > 0 && !later;

  const save = async () => {
    await submit(
      () => api('currencies.setRates', missingRates.map((c) => ({ currencyId: c.id, rate: rates[c.id] ?? 0 }))),
      t('Exchange rates saved'),
    );
  };

  return (
    <Modal
      open={open}
      onClose={() => setLater(true)}
      icon={Coins}
      title={t('Set the exchange rates')}
      description={t('Totals and analysis are in the main currency, {code}. Enter what each other currency is worth, so its records are counted.', {
        code: main?.code ?? '',
      })}
      footer={
        <>
          <FormError message={formError} />
          <Button onClick={() => setLater(true)}>{t('Later')}</Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t('Save rates')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {missingRates.map((c, i) => (
          <Field
            key={c.id}
            label={currencyLabel(c)}
            required
            error={errors[`rates.${i}.rate`]}
            hint={c.useCount > 0 ? t('Used in {count} records', { count: c.useCount }) : undefined}
          >
            <RateInput
              currencyId={c.id}
              value={rates[c.id] ?? null}
              onChange={(rate) => setRates((r) => ({ ...r, [c.id]: rate }))}
              invalid={!!errors[`rates.${i}.rate`]}
            />
          </Field>
        ))}
        <p className="text-sm text-slate-500">
          {t('The records already made in these currencies take this rate. You can change the rate of a single record when you edit it.')}
        </p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
