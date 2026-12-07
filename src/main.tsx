import '@fontsource-variable/inter/index.css';
import './index.css';
import type { Settings } from '@shared/types';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { api } from './lib/api';
import { applyLook } from './lib/appearance';

// The look chosen in Settings → Appearance is applied before the first screen is drawn, so the standard colors
// never flash. A font the user added gets a moment to load (the standard font is used meanwhile).
async function start(): Promise<void> {
  let settings: Settings | null = null;
  try {
    settings = await api('settings.get');
    await Promise.race([applyLook(settings), new Promise((resolve) => setTimeout(resolve, 1500))]);
  } catch {
    settings = null;
  }
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App initialSettings={settings} />
    </StrictMode>,
  );
}

void start();
