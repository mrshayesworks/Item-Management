import fs from 'fs';
import { DEFAULT_TEXT_SIZE, isTextSize } from '../shared/theme';
import path from 'path';
import {
  checkTranslation,
  createTranslate,
  decodeTextFile,
  languageLine,
  msg,
  parseLanguageText,
  type LanguageMeta,
  type LanguageProblem,
  type Translate,
} from '../shared/i18n';
import type { ConfigDefaults, LanguageInfo } from '../shared/types';
import { AppError } from './services/common';
import { tr } from './translate';

const CODE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;
const BOM = '﻿';
/** Folder (inside the editable languages folder) with the built-in files as they were installed. */
export const ORIGINALS_DIR = '.builtin';
const META_LINE_KEYS = ['name', 'englishName', 'locale'] as const;

/** Text files for Windows Notepad (also Windows 7): UTF-8 with BOM and CRLF line endings. */
export function writeNotepadFile(file: string, lines: string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, BOM + lines.join('\r\n') + '\r\n', 'utf8');
}

function isLanguageFile(name: string): boolean {
  return /\.txt$/i.test(name) && name.toLowerCase() !== 'readme.txt';
}

function codeOf(file: string): string {
  return path.basename(file, path.extname(file)).toLowerCase();
}

interface LoadedLanguage {
  meta: Partial<LanguageMeta>;
  messages: Record<string, string>;
  problems: LanguageProblem[];
  file: string;
}

export interface LanguagePaths {
  /** Language files shipped with the program (read-only). */
  builtinDir: string;
  /** Editable language files on this computer. */
  userDir: string;
  /** Settings file of this computer (language). */
  configPath: string;
  /** Default settings shipped with the program (can be changed before building or in the program folder). */
  defaultConfigPath: string | null;
}

/**
 * Language files and the settings file (config.txt). Translation of a language =
 * the built-in file, overridden line by line by the editable file on this computer.
 * Missing texts are shown in English.
 */
export class LanguageManager {
  private builtin = new Map<string, LoadedLanguage>();
  private local = new Map<string, LoadedLanguage>();
  private invalidFiles: string[] = [];
  private english: string[] = [];
  private lang = 'en';

  constructor(private readonly paths: LanguagePaths) {}

  init(): void {
    this.loadBuiltin();
    fs.mkdirSync(this.paths.userDir, { recursive: true });
    // Pre-install the built-in languages so they can be edited without internet, and bring
    // the copies up to date after a program update.
    for (const code of this.builtin.keys()) {
      try {
        this.syncBuiltinCopy(code);
      } catch {
        /* The built-in translation is used anyway; the copy is updated at the next start. */
      }
    }
    this.removeRetiredCopies();
    const guide = path.join(this.paths.builtinDir, 'README.txt');
    if (fs.existsSync(guide)) fs.copyFileSync(guide, path.join(this.paths.userDir, 'README.txt'));
    const fallback = this.defaults().language;
    if (!fs.existsSync(this.paths.configPath)) this.writeConfig({ language: fallback });
    this.loadLocal();
    const configured = (this.readConfig().language ?? '').toLowerCase();
    this.lang = this.has(configured) ? configured : this.has(fallback) ? fallback : 'en';
  }

  reload(): void {
    this.loadBuiltin();
    this.loadLocal();
    if (!this.has(this.lang)) this.lang = 'en';
  }

  get language(): string {
    return this.lang;
  }

  get folder(): string {
    return this.paths.userDir;
  }

  has(code: string): boolean {
    return this.builtin.has(code) || this.local.has(code);
  }

  meta(code = this.lang): LanguageMeta {
    const m = { ...this.builtin.get(code)?.meta, ...this.local.get(code)?.meta };
    return {
      code,
      name: m.name || m.englishName || code,
      englishName: m.englishName || m.name || code,
      locale: m.locale || code,
    };
  }

  messages(code = this.lang): Record<string, string> {
    const merged = { ...this.builtin.get(code)?.messages };
    for (const [english, translation] of Object.entries(this.local.get(code)?.messages ?? {})) {
      if (translation !== '') merged[english] = translation;
    }
    return merged;
  }

  translate(code = this.lang): Translate {
    return createTranslate(this.messages(code));
  }

  list(): LanguageInfo[] {
    const codes = Array.from(new Set([...this.builtin.keys(), ...this.local.keys()]));
    const total = this.english.length;
    const infos = codes.map((code) => {
      const messages = this.messages(code);
      const translated = code === 'en' ? total : this.english.filter((e) => messages[e]).length;
      const local = this.local.get(code);
      return {
        ...this.meta(code),
        builtin: this.builtin.has(code),
        file: local?.file ?? null,
        problems: local?.problems ?? [],
        translated,
        total,
      };
    });
    infos.sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.englishName.localeCompare(b.englishName)));
    return infos;
  }

  /** Language files whose name is not a language code (e.g. "en - Copy.txt"). */
  get badFileNames(): string[] {
    return this.invalidFiles;
  }

  setLanguage(code: string): void {
    const c = code.toLowerCase();
    if (!this.has(c)) throw new AppError('VALIDATION', tr('This language was not found.'));
    this.lang = c;
    this.writeConfig({ ...this.readConfig(), language: c });
  }

  /** Creates "<code>.txt" with every English text and an empty translation after the "=" sign. */
  createLanguage(input: { code: string; name: string; englishName?: string }): void {
    const code = (input.code ?? '').trim().toLowerCase();
    const name = (input.name ?? '').trim();
    if (!CODE_RE.test(code)) {
      throw new AppError('VALIDATION', tr('Use a short language code of 2 or 3 letters, for example uz, vi or pt-br.'), {
        code: tr('Use a short language code of 2 or 3 letters, for example uz, vi or pt-br.'),
      });
    }
    if (!name) throw new AppError('VALIDATION', tr('Please write the name of the language.'), { name: tr('Please write the name of the language.') });
    if (this.has(code)) {
      throw new AppError('DUPLICATE', tr('A language with the code "{code}" already exists.', { code }), {
        code: tr('A language with the code "{code}" already exists.', { code }),
      });
    }
    const file = path.join(this.paths.userDir, `${code}.txt`);
    writeNotepadFile(file, [
      ...this.fileHeader(name),
      `@code = ${code}`,
      `@name = ${name}`,
      `@englishName = ${(input.englishName ?? '').trim() || name}`,
      `@locale = ${code}`,
      '',
      ...this.english.map((e) => languageLine(e, '')),
    ]);
    this.loadLocal();
  }

  /** Adds the English texts that are missing from a language file, with an empty translation. */
  addMissing(code: string): number {
    const local = this.local.get(code);
    if (!local) throw new AppError('NOT_FOUND', tr('This language was not found.'));
    const missing = this.english.filter((e) => !(e in local.messages));
    if (!missing.length) return 0;
    const stamp = new Date().toISOString().slice(0, 10);
    const addition = [
      '',
      `# ---- New texts (${stamp}): write the translation after the "=" sign ----`,
      ...missing.map((e) => languageLine(e, this.builtin.get(code)?.messages[e] ?? '')),
    ];
    fs.appendFileSync(local.file, addition.join('\r\n') + '\r\n', 'utf8');
    this.loadLocal();
    return missing.length;
  }

  // ---------------------------------------------------------------- settings file (config.txt)

  readConfig(): Record<string, string> {
    try {
      return parseLanguageText(decodeTextFile(fs.readFileSync(this.paths.configPath)).text).messages;
    } catch {
      return {};
    }
  }

  writeConfig(values: Record<string, string>): void {
    const languages = this.list()
      .map((l) => `${l.code} = ${l.name}`)
      .join(', ');
    writeNotepadFile(this.paths.configPath, [
      '# =============================================================',
      '#  Item-Management - settings of this computer',
      '# =============================================================',
      '#  You can change the values below with Notepad.',
      '#  Save the file, then close and open the program again.',
      '#',
      '#  language      : the language of the program. Write the code of a',
      '#                  file in the "languages" folder next to this file.',
      `#                  Available now: ${languages || 'en = English'}`,
      '#',
      '#  resetPassword : forgot the password? Write yes, save this file and',
      '#                  start the program: the password is admin123 again',
      '#                  (user admin). It goes back to no by itself.',
      '# =============================================================',
      '',
      `language = ${values.language || 'en'}`,
      `resetPassword = ${(values.resetPassword ?? '').trim().toLowerCase() === 'yes' ? 'yes' : 'no'}`,
    ]);
  }

  /** Defaults shipped with the program (pre-fill the first-start screen). */
  defaults(): ConfigDefaults {
    let values: Record<string, string> = {};
    if (this.paths.defaultConfigPath && fs.existsSync(this.paths.defaultConfigPath)) {
      values = parseLanguageText(decodeTextFile(fs.readFileSync(this.paths.defaultConfigPath)).text).messages;
    }
    const decimals = Number(values.currencyDecimals);
    return {
      language: (values.language || 'en').toLowerCase(),
      currencySymbol: values.currencySymbol || '$',
      currencyPosition: values.currencyPosition === 'after' ? 'after' : 'before',
      currencyDecimals: decimals === 0 ? 0 : 2,
      textSize: isTextSize(values.textSize) ? values.textSize : DEFAULT_TEXT_SIZE,
    };
  }

  // ---------------------------------------------------------------- copies of the built-in languages

  /**
   * The editable copy of a built-in language (for example ko.txt) is made at the first start. After a program
   * update, the new built-in file may have new texts and better translations. A line of the copy that still has
   * the translation that was installed (kept in the ".builtin" folder) was not changed by the user, so it gets
   * the new translation; lines changed by the user are kept; new texts are added at the end of the file.
   */
  private syncBuiltinCopy(code: string): void {
    const builtin = this.builtin.get(code);
    if (!builtin) return;
    const target = path.join(this.paths.userDir, `${code}.txt`);
    const original = path.join(this.paths.userDir, ORIGINALS_DIR, `${code}.txt`);
    const shipped = fs.readFileSync(builtin.file);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, shipped);
    } else {
      const before = fs.existsSync(original) ? fs.readFileSync(original) : null;
      if (before?.equals(shipped)) return;
      const previous = before ? parseLanguageText(decodeTextFile(before).text, { knownKeys: this.english }) : null;
      if (!this.upgradeCopy(target, builtin, previous)) return;
    }
    fs.mkdirSync(path.dirname(original), { recursive: true });
    fs.writeFileSync(original, shipped);
  }

  /**
   * A language that is no longer part of the program (its original is in ".builtin" but the program does not
   * ship it any more): the copy is removed so the language is no longer offered, unless the user changed it.
   * A changed copy stays as one of the user's own languages.
   */
  private removeRetiredCopies(): void {
    const originalsDir = path.join(this.paths.userDir, ORIGINALS_DIR);
    if (!fs.existsSync(originalsDir)) return;
    for (const name of fs.readdirSync(originalsDir).filter(isLanguageFile)) {
      const code = codeOf(name);
      if (this.builtin.has(code)) continue;
      const original = path.join(originalsDir, name);
      const copy = path.join(this.paths.userDir, `${code}.txt`);
      try {
        if (fs.existsSync(copy) && !this.changedByUser(copy, original)) fs.unlinkSync(copy);
        fs.unlinkSync(original);
      } catch {
        /* Tried again at the next start. */
      }
    }
  }

  /** True when the copy has a translation or an information line that differs from the installed original. */
  private changedByUser(copyFile: string, originalFile: string): boolean {
    const copy = decodeTextFile(fs.readFileSync(copyFile));
    if (!copy.utf8Valid) return true;
    const mine = parseLanguageText(copy.text, { knownKeys: this.english });
    const original = parseLanguageText(decodeTextFile(fs.readFileSync(originalFile)).text, { knownKeys: this.english });
    if (META_LINE_KEYS.some((key) => (mine.meta[key] ?? '') !== (original.meta[key] ?? ''))) return true;
    return Object.entries(mine.messages).some(([english, value]) => value !== (original.messages[english] ?? ''));
  }

  /** Returns false when the copy cannot be updated safely (it is not saved as UTF-8). */
  private upgradeCopy(target: string, next: LoadedLanguage, previous: { meta: Partial<LanguageMeta>; messages: Record<string, string> } | null): boolean {
    const { text, utf8Valid } = decodeTextFile(fs.readFileSync(target));
    if (!utf8Valid) return false;
    const current = parseLanguageText(text, { knownKeys: this.english });
    const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    let changed = false;

    if (previous) {
      // Translations the user did not change get the new built-in translation.
      for (const [english, lineNo] of Object.entries(current.lineOf)) {
        const value = current.messages[english];
        const updated = next.messages[english];
        if (updated === undefined || updated === value || value !== (previous.messages[english] ?? '')) continue;
        lines[lineNo - 1] = languageLine(english, updated);
        changed = true;
      }
      for (const key of META_LINE_KEYS) {
        const updated = next.meta[key];
        if (!updated || updated === current.meta[key] || current.meta[key] !== previous.meta[key]) continue;
        const index = lines.findIndex((l) => new RegExp(`^\\s*@${key}\\s*=`).test(l));
        if (index >= 0) {
          lines[index] = `@${key} = ${updated}`;
          changed = true;
        }
      }
    }

    // Texts that are new in this version of the program.
    const added = Object.keys(next.messages).filter((english) => !(english in current.messages));
    if (added.length) {
      const stamp = new Date().toISOString().slice(0, 10);
      lines.push('', `# ---- New texts of the program (${stamp}) ----`, ...added.map((e) => languageLine(e, next.messages[e])));
      changed = true;
    }
    if (changed) writeNotepadFile(target, lines);
    return true;
  }

  // ---------------------------------------------------------------- loading

  private fileHeader(name: string): string[] {
    return [
      '# =============================================================',
      `#  Item-Management - language file: ${name}`,
      '# =============================================================',
      '#  Each line is:   English text = translation',
      '#  Change only the text AFTER the "=" sign.',
      '#  Keep words in {curly brackets} exactly as they are.',
      '#  Lines starting with # are notes and are ignored.',
      '#  Save as UTF-8, then press "Reload language files" in',
      '#  Settings (or restart the program). See README.txt.',
      '# =============================================================',
      '',
    ];
  }

  private readLanguage(file: string, selfKeyed = false): LoadedLanguage {
    const { text, utf8Valid } = decodeTextFile(fs.readFileSync(file));
    const parsed = parseLanguageText(text, selfKeyed ? { selfKeyed: true } : { knownKeys: this.english });
    const problems = [...parsed.problems];
    if (!utf8Valid) {
      problems.unshift({ line: 0, message: msg('The file is not saved as UTF-8. In Notepad choose File > Save As > Encoding: UTF-8.') });
    }
    for (const [english, translation] of Object.entries(parsed.messages)) {
      const issue = translation ? checkTranslation(english, translation) : null;
      if (issue) problems.push({ line: parsed.lineOf[english] ?? 0, ...issue });
    }
    return { meta: parsed.meta, messages: parsed.messages, problems, file };
  }

  private loadBuiltin(): void {
    this.builtin.clear();
    this.english = [];
    if (!fs.existsSync(this.paths.builtinDir)) return;
    // The English file first: it is the list of every text of the program.
    const englishFile = path.join(this.paths.builtinDir, 'en.txt');
    if (fs.existsSync(englishFile)) {
      const en = this.readLanguage(englishFile, true);
      this.builtin.set('en', en);
      this.english = Object.keys(en.messages);
    }
    for (const name of fs.readdirSync(this.paths.builtinDir).filter(isLanguageFile)) {
      const code = codeOf(name);
      if (code !== 'en' && CODE_RE.test(code)) this.builtin.set(code, this.readLanguage(path.join(this.paths.builtinDir, name)));
    }
  }

  private loadLocal(): void {
    this.local.clear();
    this.invalidFiles = [];
    if (!fs.existsSync(this.paths.userDir)) return;
    for (const name of fs.readdirSync(this.paths.userDir).filter(isLanguageFile)) {
      const code = codeOf(name);
      if (!CODE_RE.test(code)) {
        this.invalidFiles.push(name);
        continue;
      }
      try {
        this.local.set(code, this.readLanguage(path.join(this.paths.userDir, name)));
      } catch {
        this.invalidFiles.push(name);
      }
    }
  }
}
