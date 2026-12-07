import { DEFAULT_FONT, DEFAULT_TEXT_SIZE, DEFAULT_THEME_COLOR, TEXT_SIZES, isFontSetting, isTextSize, isThemeColor } from '../../shared/theme';
import type { Settings } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { Validator, msg, tr } from './common';

export const DEFAULT_SETTINGS: Settings = {
  businessName: '',
  businessPhone: '',
  businessAddress: '',
  textSize: DEFAULT_TEXT_SIZE,
  themeColor: DEFAULT_THEME_COLOR,
  sideMenuColored: false,
  font: DEFAULT_FONT,
  onboarded: false,
};

/** Values that are not used any more, or written by hand, are replaced by the default. */
const VALID: Partial<Record<keyof Settings, (value: unknown) => boolean>> = {
  textSize: isTextSize,
  themeColor: isThemeColor,
  font: isFontSetting,
};

export function getSettings(db: AppDatabase): Settings {
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const result: Settings = { ...DEFAULT_SETTINGS };
  const target = result as unknown as Record<string, unknown>;
  for (const row of rows) {
    if (!(row.key in DEFAULT_SETTINGS)) continue;
    try {
      const value = JSON.parse(row.value);
      const valid = VALID[row.key as keyof Settings];
      if (typeof value !== typeof (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[row.key]) continue;
      if (valid && !valid(value)) continue;
      target[row.key] = value;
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
    clean.textSize = v.oneOf('textSize', patch.textSize, TEXT_SIZES.map((s) => s.value), msg('Text size'));
  }
  if (patch.themeColor !== undefined) {
    if (isThemeColor(patch.themeColor)) clean.themeColor = patch.themeColor.toLowerCase();
    else v.fail('themeColor', tr('Choose a color from the list.'));
  }
  if (patch.sideMenuColored !== undefined) clean.sideMenuColored = patch.sideMenuColored === true;
  if (patch.font !== undefined) {
    if (isFontSetting(patch.font)) clean.font = patch.font;
    else v.fail('font', tr('Choose a font from the list.'));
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

/** The look of the program: it belongs to this computer, like the language. */
const APPEARANCE_KEYS: readonly (keyof Settings)[] = ['textSize', 'themeColor', 'sideMenuColored', 'font'];

/**
 * The look chosen on this computer, to keep it when the data is replaced (restore, erase). Only what was chosen:
 * on a new computer where nothing was chosen yet, a restored backup brings its own look.
 */
export function exportAppearance(db: AppDatabase): { key: string; value: string }[] {
  return db.all<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key IN (${APPEARANCE_KEYS.map(() => '?').join(', ')})`,
    [...APPEARANCE_KEYS],
  );
}

export function importAppearance(db: AppDatabase, rows: { key: string; value: string }[]): void {
  if (!rows.length) return;
  db.transaction(() => {
    for (const row of rows) {
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [row.key, row.value]);
    }
  });
}
