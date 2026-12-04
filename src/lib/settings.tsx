import type { Settings } from '@shared/types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

const DEFAULTS: Settings = {
  businessName: '',
  businessPhone: '',
  businessAddress: '',
  textSize: 'normal',
  onboarded: false,
};

interface SettingsContextValue {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<Settings>;
  reload: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function applyTextSize(size: Settings['textSize']): void {
  const root = document.documentElement;
  root.classList.toggle('text-large', size === 'large');
  root.classList.toggle('text-xlarge', size === 'xlarge');
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const s = await api('settings.get');
      setSettings(s);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    applyTextSize(settings.textSize);
  }, [settings.textSize]);

  const update = useCallback(async (patch: Partial<Settings>) => {
    const s = await api('settings.update', patch);
    setSettings(s);
    return s;
  }, []);

  const value = useMemo(() => ({ settings, loaded, update, reload }), [settings, loaded, update, reload]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
