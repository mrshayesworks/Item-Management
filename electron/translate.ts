import { interpolate, type Params, type Translate } from '../shared/i18n';

// The active translation used by the main process (error messages, dialogs, sample data).
// English until the language files are loaded; tests always use English.
let active: Translate = (text, params) => interpolate(text, params);
let activeLocale = 'en-US';

export function setTranslation(translate: Translate, locale: string): void {
  active = translate;
  activeLocale = locale;
}

/** Translates an English text into the active language. */
export function tr(text: string, params?: Params): string {
  return active(text, params);
}

export function currentLocale(): string {
  return activeLocale;
}
