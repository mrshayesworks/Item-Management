// Translation system shared by the main process and the screens.
//
// The English text itself is the key: t('New sale') shows "New sale" in English, or the translation
// found in the active language file. Language files are plain text, one line per text:
//
//     New sale = 새 판매
//
// An English text may contain "=": lines are split using the list of known English texts.

export type Params = Record<string, string | number | null | undefined>;
export type Translate = (text: string, params?: Params) => string;

/** Marks a text for translation without translating it yet (lists defined outside components). */
export function msg<T extends string>(text: T): T {
  return text;
}

/** Replaces {name} placeholders with values. Unknown placeholders are left as they are. */
export function interpolate(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value = params[key];
    return value === undefined || value === null ? whole : String(value);
  });
}

export function createTranslate(messages: Record<string, string>): Translate {
  return (text, params) => {
    const translated = messages[text];
    return interpolate(translated !== undefined && translated !== '' ? translated : text, params);
  };
}

export function placeholdersOf(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]))).sort();
}

// ---------------------------------------------------------------- language files

export interface LanguageMeta {
  code: string;
  name: string;
  englishName: string;
  locale: string;
}

export interface LanguageProblem {
  line: number;
  /** English text (translate it with its params). */
  message: string;
  params?: Record<string, string>;
}

export interface ParsedLanguage {
  meta: Partial<LanguageMeta>;
  messages: Record<string, string>;
  problems: LanguageProblem[];
  /** Line number of each text in the file (for helpful error messages). */
  lineOf: Record<string, number>;
}

const META_KEYS: (keyof LanguageMeta)[] = ['code', 'name', 'englishName', 'locale'];

/** Decodes file bytes: UTF-8 (with or without BOM) or UTF-16 (Notepad "Unicode"). */
export function decodeTextFile(bytes: Uint8Array): { text: string; utf8Valid: boolean } {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), utf8Valid: true };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), utf8Valid: true };
  }
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start)), utf8Valid: true };
  } catch {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(start)), utf8Valid: false };
  }
}

export interface ParseOptions {
  /** English texts of the program; lines whose English text contains "=" are split after the whole text. */
  knownKeys?: string[];
  /** The English reference file: every line is "text = same text". */
  selfKeyed?: boolean;
}

function splitLine(line: string, opts: ParseOptions, keysWithEquals: string[]): [string, string] | null {
  if (opts.selfKeyed) {
    for (let p = line.indexOf('='); p >= 0; p = line.indexOf('=', p + 1)) {
      const left = line.slice(0, p).trim();
      if (left && left === line.slice(p + 1).trim()) return [left, left];
    }
  }
  for (const key of keysWithEquals) {
    if (line.startsWith(key)) {
      const rest = line.slice(key.length).trimStart();
      if (rest.startsWith('=')) return [key, rest.slice(1).trim()];
    }
  }
  const eq = line.indexOf('=');
  if (eq < 0) return null;
  return [line.slice(0, eq).trim(), line.slice(eq + 1).trim()];
}

/**
 * Reads a language (or settings) file:
 *   # a note           (ignored)
 *   @name = 한국어      (information about the language)
 *   New sale = 새 판매   (English text = translation)
 */
export function parseLanguageText(text: string, opts: ParseOptions = {}): ParsedLanguage {
  const meta: Partial<LanguageMeta> = {};
  const messages: Record<string, string> = {};
  const problems: LanguageProblem[] = [];
  const lineOf: Record<string, number> = {};
  const keysWithEquals = (opts.knownKeys ?? []).filter((k) => k.includes('=')).sort((a, b) => b.length - a.length);
  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) return;
    const parts = splitLine(line, opts, keysWithEquals);
    if (!parts) {
      problems.push({ line: i + 1, message: msg('The "=" sign is missing on this line.') });
      return;
    }
    const key = parts[0];
    const value = parts[1].replace(/\\n/g, '\n');
    if (!key) {
      problems.push({ line: i + 1, message: msg('There is no text before the "=" sign.') });
      return;
    }
    if (key.startsWith('@')) {
      const name = key.slice(1) as keyof LanguageMeta;
      if (META_KEYS.includes(name)) meta[name] = value;
      return;
    }
    messages[key] = value;
    lineOf[key] = i + 1;
  });
  return { meta, messages, problems, lineOf };
}

/** Writes one "English = translation" line. */
export function languageLine(english: string, translation: string): string {
  return `${english} = ${translation.replace(/\n/g, '\\n')}`;
}

/** Checks a translation against its English text (placeholders like {name} must be kept). */
export function checkTranslation(english: string, translation: string): Omit<LanguageProblem, 'line'> | null {
  const expected = placeholdersOf(english);
  if (!expected.length) return null;
  const found = placeholdersOf(translation);
  const missing = expected.filter((p) => !found.includes(p));
  return missing.length
    ? { message: msg('Keep {names} in the translation.'), params: { names: missing.map((p) => `{${p}}`).join(', ') } }
    : null;
}
