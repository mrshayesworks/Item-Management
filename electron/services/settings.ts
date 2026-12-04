import type { Settings } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { Validator, msg } from './common';

export const DEFAULT_SETTINGS: Settings = {
  businessName: '',
  businessPhone: '',
  businessAddress: '',
  textSize: 'normal',
  onboarded: false,
};

export function getSettings(db: AppDatabase): Settings {
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const result: Settings = { ...DEFAULT_SETTINGS };
  const target = result as unknown as Record<string, unknown>;
  for (const row of rows) {
    if (!(row.key in DEFAULT_SETTINGS)) continue;
    try {
      const value = JSON.parse(row.value);
      if (typeof value === typeof (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[row.key]) target[row.key] = value;
    } catch {
      /* keep default */
    }
  }
  return result;
}

export function updateSettings(db: AppDatabase, patch: Partial<Settings>): Settings {
  const v = new Validator();
  const clean: Partial<Settings> = {};
  if (patch.businessName !== undefined) clean.businessName = v.text('businessName', patch.businessName, { label: 'Business name', max: 80 }) ?? '';
  if (patch.businessPhone !== undefined) clean.businessPhone = v.text('businessPhone', patch.businessPhone, { label: 'Phone', max: 60 }) ?? '';
  if (patch.businessAddress !== undefined) {
    clean.businessAddress = v.text('businessAddress', patch.businessAddress, { label: 'Address', max: 300 }) ?? '';
  }
  if (patch.textSize !== undefined) {
    clean.textSize = v.oneOf('textSize', patch.textSize, ['normal', 'large', 'xlarge'] as const, msg('Text size'));
  }
  if (patch.onboarded !== undefined) clean.onboarded = patch.onboarded === true;
  v.check();

  db.transaction(() => {
    for (const [key, value] of Object.entries(clean)) {
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [key, JSON.stringify(value)],
      );
    }
  });
  return getSettings(db);
}
