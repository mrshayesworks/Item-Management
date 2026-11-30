import { CURRENCY_SUGGESTIONS } from '@shared/constants';
import { formatMoney } from '@shared/money';
import type { Settings } from '@shared/types';
import { ArrowRight, Package, ShieldCheck, Sparkles, SquarePen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Feedback';
import { ChoiceCards, Field, Input, SegmentedControl } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useI18n } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { LanguageButtons } from './LanguageCard';

/** First start: language, business name, currency and text size, then empty or sample data. */
export function WelcomeScreen() {
  const { update } = useSettings();
  const { t, payload, language, locale, apply } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('$');
  const [position, setPosition] = useState<Settings['currencyPosition']>('before');
  const [decimals, setDecimals] = useState(2);
  const [textSize, setTextSize] = useState<Settings['textSize']>('normal');
  const [mode, setMode] = useState<'empty' | 'demo'>('empty');
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);

  // Defaults prepared for this computer (resources/config.txt).
  useEffect(() => {
    api('config.defaults')
      .then((d) => {
        setSymbol(d.currencySymbol);
        setPosition(d.currencyPosition);
        setDecimals(d.currencyDecimals);
        setTextSize(d.textSize);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('text-large', textSize === 'large');
    root.classList.toggle('text-xlarge', textSize === 'xlarge');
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
      await update({
        businessName: name.trim() || (mode === 'demo' ? t('Sunrise Kitchen & Catering') : ''),
        currencySymbol: symbol.trim(),
        currencyPosition: position,
        currencyDecimals: decimals,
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
            <Field label={t('Currency')}>
              <div className="flex flex-wrap items-center gap-2">
                <Input className="w-24" value={symbol} onChange={(e) => setSymbol(e.target.value)} aria-label={t('Currency symbol')} />
                {CURRENCY_SUGGESTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSymbol(c)}
                    className={cn(
                      'h-9 min-w-[2.5rem] rounded-lg border px-2 text-sm font-medium transition',
                      symbol === c ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </Field>
            <div className="grid grid-cols-3 gap-4">
              <Field label={t('Symbol position')}>
                <SegmentedControl
                  value={position}
                  onChange={setPosition}
                  options={[
                    { value: 'before', label: `${symbol}100` },
                    { value: 'after', label: `100 ${symbol}` },
                  ]}
                />
              </Field>
              <Field label={t('Cents')}>
                <SegmentedControl
                  value={String(decimals)}
                  onChange={(v) => setDecimals(Number(v))}
                  options={[
                    { value: '2', label: t('Show') },
                    { value: '0', label: t('Hide') },
                  ]}
                />
              </Field>
              <Field label={t('Example')}>
                <div className="flex h-10 items-center text-lg font-semibold text-slate-900">
                  {formatMoney(123450, { currencySymbol: symbol, currencyPosition: position, currencyDecimals: decimals }, locale)}
                </div>
              </Field>
            </div>
            <Field label={t('Text size')} hint={t('Bigger text is easier to read. You can change it in Settings.')}>
              <SegmentedControl
                value={textSize}
                onChange={setTextSize}
                options={[
                  { value: 'normal', label: t('Normal') },
                  { value: 'large', label: t('Large') },
                  { value: 'xlarge', label: t('Extra large') },
                ]}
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
