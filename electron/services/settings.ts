import type { Settings } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { Validator, msg, tr } from './common';

export const DEFAULT_SETTINGS: Settings = {
  businessName: '',
  currencySymbol: '$',
  currencyPosition: 'before',
  currencyDecimals: 2,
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
  if (patch.currencySymbol !== undefined) {
    clean.currencySymbol = v.text('currencySymbol', patch.currencySymbol, { label: 'Currency symbol', max: 8 }) ?? '';
  }
  if (patch.currencyPosition !== undefined) {
    clean.currencyPosition = v.oneOf('currencyPosition', patch.currencyPosition, ['before', 'after'] as const, msg('Currency position'));
  }
  if (patch.currencyDecimals !== undefined) {
    if (patch.currencyDecimals !== 0 && patch.currencyDecimals !== 2) v.fail('currencyDecimals', tr('Choose 0 or 2 decimals.'));
    else clean.currencyDecimals = patch.currencyDecimals;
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
