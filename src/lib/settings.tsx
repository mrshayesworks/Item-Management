import { DEFAULT_FONT, DEFAULT_TEXT_SIZE, DEFAULT_THEME_COLOR } from '@shared/theme';
import type { Settings } from '@shared/types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { applyColors, applyFont, applyTextSize } from './appearance';

const DEFAULTS: Settings = {
  businessName: '',
  businessPhone: '',
  businessAddress: '',
  textSize: DEFAULT_TEXT_SIZE,
  themeColor: DEFAULT_THEME_COLOR,
  sideMenuColored: false,
  font: DEFAULT_FONT,
  onboarded: false,
};

interface SettingsContextValue {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<Settings>;
  reload: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

/** `initial`: the settings read before the first screen was drawn (src/main.tsx), with their look already applied. */
export function SettingsProvider({ children, initial }: { children: ReactNode; initial?: Settings | null }) {
  const [settings, setSettings] = useState<Settings>(initial ?? DEFAULTS);
  const [loaded, setLoaded] = useState(!!initial);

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

  // The look of the program (Settings → Appearance).
  useEffect(() => {
    applyColors(settings.themeColor, settings.sideMenuColored);
  }, [settings.themeColor, settings.sideMenuColored]);
  useEffect(() => {
    applyTextSize(settings.textSize);
  }, [settings.textSize]);
  useEffect(() => {
    void applyFont(settings.font);
  }, [settings.font]);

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
