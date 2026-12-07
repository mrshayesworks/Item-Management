import { parseRate, rateToInput } from '@shared/money';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/Form';
import { useCurrencies } from '@/lib/currencies';
import { useT } from '@/lib/i18n';

/**
 * An exchange rate in two linked boxes: "1 ₽ = [0.0108] $" and "1 $ = [92.5] ₽". Typing in either fills the
 * other. The value is the first one (the value of 1 unit of the currency in the main currency).
 */
export function RateInput({
  currencyId,
  code: codeProp,
  value,
  onChange,
  invalid,
  id,
  autoFocus,
}: {
  currencyId?: number | null;
  /** The code of the currency, when it is not saved yet (otherwise taken from `currencyId`). */
  code?: string;
  value: number | null;
  onChange: (rate: number | null) => void;
  invalid?: boolean;
  id?: string;
  autoFocus?: boolean;
}) {
  const t = useT();
  const { get, main } = useCurrencies();
  const code = codeProp ?? get(currencyId)?.code ?? '';
  const mainCode = main?.code ?? '';
  const [direct, setDirect] = useState(() => rateToInput(value));
  const [inverse, setInverse] = useState(() => rateToInput(value ? 1 / value : null));
  // The value last typed here: a new value from outside (another currency chosen) replaces both boxes.
  const typed = useRef(value);
  useEffect(() => {
    if (value === typed.current) return;
    typed.current = value;
    setDirect(rateToInput(value));
    setInverse(rateToInput(value ? 1 / value : null));
  }, [value]);
  const change = (rate: number | null) => {
    typed.current = rate;
    onChange(rate);
  };
  const box = 'min-w-0 flex-1 tabular-nums';
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm text-slate-600">1 {code} =</span>
        <Input
          id={id}
          className={box}
          inputMode="decimal"
          autoComplete="off"
          autoFocus={autoFocus}
          aria-label={t('Value of 1 {code} in {main}', { code, main: mainCode })}
          invalid={invalid}
          value={direct}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const text = e.target.value.replace(/[^\d.,\s]/g, '');
            const rate = parseRate(text);
            setDirect(text);
            setInverse(rate ? rateToInput(1 / rate) : '');
            change(rate);
          }}
        />
        <span className="shrink-0 text-sm text-slate-600">{mainCode}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm text-slate-600">1 {mainCode} =</span>
        <Input
          className={box}
          inputMode="decimal"
          autoComplete="off"
          aria-label={t('Value of 1 {code} in {main}', { code: mainCode, main: code })}
          invalid={invalid}
          value={inverse}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const text = e.target.value.replace(/[^\d.,\s]/g, '');
            const typedInverse = parseRate(text);
            const rate = typedInverse ? 1 / typedInverse : null;
            setInverse(text);
            setDirect(rate ? rateToInput(rate) : '');
            change(rate);
          }}
        />
        <span className="shrink-0 text-sm text-slate-600">{code}</span>
      </div>
    </div>
  );
}
