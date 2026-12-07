import { COMMON_CURRENCIES, currencyCodeFor } from '@shared/constants';
import { formatMoney } from '@shared/money';
import { DEFAULT_TEXT_SIZE, TEXT_SIZES } from '@shared/theme';
import type { CurrencyInput, Settings } from '@shared/types';
import { ArrowRight, Package, ShieldCheck, Sparkles, SquarePen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Feedback';
import { ChoiceCards, Field, Input, SegmentedControl } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { applyTextSize } from '@/lib/appearance';
import { cn } from '@/lib/cn';
import { useCurrencies } from '@/lib/currencies';
import { useI18n } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { LanguageButtons } from './LanguageCard';

type Choice = Required<Pick<CurrencyInput, 'code' | 'position' | 'decimals'>> & { symbol: string; name?: string };

const USD: Choice = { code: 'USD', symbol: '$', position: 'before', decimals: 2 };

/** First start: language, business name, main currency and text size, then empty or sample data. */
export function WelcomeScreen() {
  const { settings, update } = useSettings();
  const { t, payload, language, locale, apply } = useI18n();
  const { list: currencies, defaultId } = useCurrencies();
  const toast = useToast();
  const [name, setName] = useState('');
  // The main currency (more can be added later: each order, service and sale has its own currency).
  const [currency, setCurrency] = useState<Choice>(USD);
  // A currency prepared for this computer that is not in the common list.
  const [custom, setCustom] = useState<Choice | null>(null);
  // The size chosen on this computer before (it stays after "Erase all data"), else the one prepared in config.txt.
  const [textSize, setTextSize] = useState<Settings['textSize']>(settings.textSize);
  const [mode, setMode] = useState<'empty' | 'demo'>('empty');
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);

  // Defaults prepared for this computer (resources/config.txt).
  useEffect(() => {
    api('config.defaults')
      .then((d) => {
        const code = currencyCodeFor(d.currencySymbol);
        const common = COMMON_CURRENCIES.find((c) => c.code === code);
        if (common) {
          setCurrency({ ...common, position: d.currencyPosition, decimals: d.currencyDecimals });
        } else if (d.currencySymbol.trim()) {
          const own: Choice = {
            code: d.currencySymbol.trim().toUpperCase().slice(0, 10),
            symbol: d.currencySymbol.trim(),
            position: d.currencyPosition,
            decimals: d.currencyDecimals,
          };
          setCustom(own);
          setCurrency(own);
        }
        if (settings.textSize === DEFAULT_TEXT_SIZE) setTextSize(d.textSize);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    applyTextSize(textSize);
  }, [textSize]);

  const chooseLanguage = async (code: string) => {
    setSwitching(true);
    try {
      apply(await api('i18n.setLanguage', code));
    } catch (err) {
      toast.error(t('Something went wrong'), errorMessage(err));
    } finally {
      setSwitching(false);
    }
  };

  const start = async () => {
    setBusy(true);
    try {
      if (mode === 'demo') {
        const info = await api('app.info');
        if (info.isEmpty) await api('data.seedDemo');
      }
      // The chosen currency becomes the main one: it is already in the list (its rate converts the others), or the
      // main one becomes it.
      const existing = currencies.find((c) => c.code.toUpperCase() === currency.code.toUpperCase());
      const input: CurrencyInput = {
        code: currency.code,
        symbol: currency.symbol,
        position: currency.position,
        decimals: currency.decimals,
        rate: existing && !existing.isDefault ? existing.rate : undefined,
        isActive: true,
        isDefault: true,
      };
      await api('currencies.update', { id: existing?.id ?? defaultId, input });
      await update({
        businessName: name.trim() || (mode === 'demo' ? t('Sunrise Kitchen & Catering') : ''),
        textSize,
        onboarded: true,
      });
    } catch (err) {
      toast.error(t('Could not start'), errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="h-screen overflow-y-auto bg-gradient-to-br from-slate-900 via-brand-900 to-slate-900">
      <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-center px-6 py-10">
        <div className="mb-6 flex items-center gap-4 text-white">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 shadow-lg shadow-brand-950/50">
            <Package size={28} />
          </div>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{t('Welcome to Item Management')}</h1>
            <p className="text-brand-100/80">{t("Let's set up your business. It takes one minute and you can change everything later.")}</p>
          </div>
        </div>

        <div className="rounded-3xl bg-white p-7 shadow-2xl">
          <div className="space-y-5">
            <Field label={t('Language')}>
              <LanguageButtons languages={payload.languages} value={language} onChange={(code) => void chooseLanguage(code)} disabled={switching} />
            </Field>
            <Field label={t('Business name')}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Sunrise Café')} />
            </Field>
            <Field
              label={t('Main currency')}
              hint={t('You can add other currencies later in Settings: each material order, service and sale keeps its own currency.')}
            >
              <div className="flex flex-wrap gap-1.5">
                {[...(custom ? [custom] : []), ...COMMON_CURRENCIES].map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    title={c.name ? t(c.name) : undefined}
                    onClick={() => setCurrency(c)}
                    className={cn(
                      'h-9 rounded-lg border px-2.5 text-sm transition',
                      currency.code === c.code ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    <span className="font-semibold">{c.symbol}</span> {c.code}
                  </button>
                ))}
              </div>
            </Field>
            <div className="grid grid-cols-3 gap-4">
              <Field label={t('Symbol position')}>
                <SegmentedControl
                  value={currency.position}
                  onChange={(position) => setCurrency((c) => ({ ...c, position }))}
                  options={[
                    { value: 'before', label: `${currency.symbol}100` },
                    { value: 'after', label: `100 ${currency.symbol}` },
                  ]}
                />
              </Field>
              <Field label={t('Cents')}>
                <SegmentedControl
                  value={String(currency.decimals)}
                  onChange={(v) => setCurrency((c) => ({ ...c, decimals: Number(v) }))}
                  options={[
                    { value: '2', label: t('Show') },
                    { value: '0', label: t('Hide') },
                  ]}
                />
              </Field>
              <Field label={t('Example')}>
                <div className="flex h-10 items-center text-lg font-semibold text-slate-900">
                  {formatMoney(
                    123450,
                    { currencySymbol: currency.symbol, currencyPosition: currency.position, currencyDecimals: currency.decimals },
                    locale,
                  )}
                </div>
              </Field>
            </div>
            <Field label={t('Text size')} hint={t('Bigger text is easier to read. You can change it in Settings.')}>
              <SegmentedControl
                value={textSize}
                onChange={setTextSize}
                className="flex-wrap"
                options={TEXT_SIZES.map((s) => ({ value: s.value, label: t(s.label) }))}
              />
            </Field>
            <Field label={t('How do you want to start?')}>
              <ChoiceCards
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'empty', title: t('Start empty'), description: t('Begin with your own services, materials and contacts.'), icon: SquarePen },
                  {
                    value: 'demo',
                    title: t('Practice with sample data'),
                    description: t('See an example café with catering. Erase it later in Settings.'),
                    icon: Sparkles,
                  },
                ]}
              />
            </Field>
          </div>
          <div className="mt-7 flex items-center justify-between gap-4 border-t border-slate-100 pt-5">
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <ShieldCheck size={17} className="text-emerald-600" /> {t('Works offline. Your data stays on this computer.')}
            </p>
            <Button variant="primary" size="lg" iconRight={ArrowRight} loading={busy} onClick={() => void start()}>
              {t('Start')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
