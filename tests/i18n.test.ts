import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanguageManager, writeNotepadFile } from '../electron/languages';
import { createTranslate, decodeTextFile, interpolate, parseLanguageText } from '../shared/i18n';

describe('translation basics', () => {
  it('replaces placeholders and falls back to English', () => {
    const t = createTranslate({ 'New sale': '새 판매', 'Last sale {date}': '마지막 판매 {date}', Empty: '' });
    expect(t('New sale')).toBe('새 판매');
    expect(t('Last sale {date}', { date: '1 Dec' })).toBe('마지막 판매 1 Dec');
    expect(t('Not translated')).toBe('Not translated');
    expect(t('Empty')).toBe('Empty');
    expect(interpolate('Hello {name}, {unknown}', { name: 'Ann' })).toBe('Hello Ann, {unknown}');
  });

  it('reads language files: notes, information lines and problems', () => {
    const parsed = parseLanguageText(['# note', '@name = 한국어', '', 'New sale = 새 판매', 'broken line', '= no key'].join('\r\n'));
    expect(parsed.meta.name).toBe('한국어');
    expect(parsed.messages).toEqual({ 'New sale': '새 판매' });
    expect(parsed.lineOf['New sale']).toBe(4);
    expect(parsed.problems.map((p) => p.line)).toEqual([5, 6]);
  });

  it('splits lines correctly when the English text contains "="', () => {
    const english = 'Food cost = opening stock + purchases − closing stock';
    const en = parseLanguageText(`${english} = ${english}\nNew sale = New sale`, { selfKeyed: true });
    expect(Object.keys(en.messages)).toEqual([english, 'New sale']);
    const ko = parseLanguageText(`${english} = 식재료 원가 = 기초 재고 + 구매 − 기말 재고`, { knownKeys: [english] });
    expect(ko.messages[english]).toBe('식재료 원가 = 기초 재고 + 구매 − 기말 재고');
  });

  it('decodes UTF-8 with BOM, UTF-16 and reports files that are not UTF-8', () => {
    const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Да = Yes', 'utf8')]);
    expect(decodeTextFile(utf8Bom)).toEqual({ text: 'Да = Yes', utf8Valid: true });
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('한 = 1', 'utf16le')]);
    expect(decodeTextFile(utf16).text).toBe('한 = 1');
    expect(decodeTextFile(Buffer.from([0x41, 0x20, 0x3d, 0x20, 0xc4, 0xe0])).utf8Valid).toBe(false);
  });
});

describe('language files on this computer', () => {
  let dir: string;
  let builtinDir: string;
  let userDir: string;
  let configPath: string;
  let defaultConfigPath: string;

  const make = () => new LanguageManager({ builtinDir, userDir, configPath, defaultConfigPath });
  const ENGLISH = ['New sale', 'Last sale {date}', 'Food cost = purchases − stock'];
  const writeEnglish = (texts: string[]) =>
    writeNotepadFile(path.join(builtinDir, 'en.txt'), ['@code = en', '@name = English', '@locale = en-GB', ...texts.map((e) => `${e} = ${e}`)]);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-lang-'));
    builtinDir = path.join(dir, 'resources', 'languages');
    userDir = path.join(dir, 'data', 'languages');
    configPath = path.join(dir, 'data', 'config.txt');
    defaultConfigPath = path.join(dir, 'resources', 'config.txt');
    writeEnglish(ENGLISH);
    writeNotepadFile(path.join(builtinDir, 'ko.txt'), [
      '@code = ko',
      '@name = 한국어',
      '@englishName = Korean',
      '@locale = ko-KR',
      'New sale = 새 판매',
      'Last sale {date} = 마지막 판매 {date}',
    ]);
    fs.writeFileSync(path.join(builtinDir, 'README.txt'), 'guide');
    writeNotepadFile(defaultConfigPath, ['language = ko', 'currencySymbol = ₩', 'currencyDecimals = 0', 'textSize = large']);
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('pre-installs the language files, the guide and the settings file', () => {
    const m = make();
    m.init();
    expect(fs.readdirSync(userDir).sort()).toEqual(['.builtin', 'README.txt', 'en.txt', 'ko.txt']);
    expect(fs.readdirSync(path.join(userDir, '.builtin')).sort()).toEqual(['en.txt', 'ko.txt']);
    expect(m.language).toBe('ko');
    expect(m.meta().locale).toBe('ko-KR');
    const config = fs.readFileSync(configPath);
    expect(config.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(config.toString('utf8')).toContain('\r\nlanguage = ko\r\n');
    expect(m.defaults()).toEqual({ language: 'ko', currencySymbol: '₩', currencyPosition: 'before', currencyDecimals: 0, textSize: 'large' });
    const list = m.list();
    expect(list.map((l) => [l.code, l.name, l.translated, l.total])).toEqual([
      ['en', 'English', 3, 3],
      ['ko', '한국어', 2, 3],
    ]);
  });

  it('uses the corrections made on this computer, then the built-in translation, then English', () => {
    const m = make();
    m.init();
    fs.appendFileSync(path.join(userDir, 'ko.txt'), 'New sale = 판매 추가\r\nFood cost = purchases − stock = 원가\r\n');
    m.reload();
    const t = m.translate('ko');
    expect(t('New sale')).toBe('판매 추가');
    expect(t('Last sale {date}', { date: '12월 1일' })).toBe('마지막 판매 12월 1일');
    expect(t('Food cost = purchases − stock')).toBe('원가');
    expect(t('Unknown text')).toBe('Unknown text');
    // Settings file changes the language; editing config.txt by hand works too.
    m.setLanguage('en');
    expect(fs.readFileSync(configPath, 'utf8')).toContain('language = en');
    fs.writeFileSync(configPath, 'language = ko\n');
    const again = make();
    again.init();
    expect(again.language).toBe('ko');
  });

  it('after a program update: better translations and new texts arrive, the corrections of the user stay', () => {
    make().init();
    const koFile = path.join(userDir, 'ko.txt');
    fs.writeFileSync(koFile, fs.readFileSync(koFile, 'utf8').replace('New sale = 새 판매', 'New sale = 판매 추가'));

    // New version of the program: two improved translations, a new text and another locale.
    writeEnglish([...ENGLISH, 'Delete']);
    writeNotepadFile(path.join(builtinDir, 'ko.txt'), [
      '@code = ko',
      '@name = 한국어',
      '@englishName = Korean',
      '@locale = ko',
      'New sale = 새로운 판매',
      'Last sale {date} = 최근 판매 {date}',
      'Delete = 삭제',
    ]);
    const m = make();
    m.init();
    const text = fs.readFileSync(koFile, 'utf8');
    expect(text.startsWith('﻿')).toBe(true);
    expect(text).toContain('\r\nNew sale = 판매 추가\r\n');
    expect(text).toContain('\r\nLast sale {date} = 최근 판매 {date}\r\n');
    expect(text).toContain('\r\n@locale = ko\r\n');
    expect(text).toMatch(/# ---- New texts of the program \(\d{4}-\d{2}-\d{2}\) ----\r\nDelete = 삭제\r\n$/);
    const t = m.translate('ko');
    expect(t('New sale')).toBe('판매 추가');
    expect(t('Last sale {date}', { date: '어제' })).toBe('최근 판매 어제');
    expect(t('Delete')).toBe('삭제');
    expect(m.meta('ko').locale).toBe('ko');
    expect(fs.readFileSync(path.join(userDir, 'en.txt'), 'utf8')).toContain('\r\nDelete = Delete\r\n');

    // The next start changes nothing.
    const once = fs.readFileSync(koFile);
    make().init();
    expect(fs.readFileSync(koFile).equals(once)).toBe(true);
  });

  it('without the copies of the originals, an update only adds the new texts', () => {
    make().init();
    fs.rmSync(path.join(userDir, '.builtin'), { recursive: true });
    writeEnglish([...ENGLISH, 'Delete']);
    writeNotepadFile(path.join(builtinDir, 'ko.txt'), ['@code = ko', '@name = 한국어', 'Last sale {date} = 최근 판매 {date}', 'Delete = 삭제']);
    make().init();
    const text = fs.readFileSync(path.join(userDir, 'ko.txt'), 'utf8');
    expect(text).toContain('Last sale {date} = 마지막 판매 {date}');
    expect(text).toContain('Delete = 삭제');
    expect(fs.existsSync(path.join(userDir, '.builtin', 'ko.txt'))).toBe(true);
  });

  it('a language that is no longer part of the program disappears, unless the user changed it', () => {
    writeNotepadFile(path.join(builtinDir, 'es.txt'), ['@code = es', '@name = Español', '@locale = es-ES', 'New sale = Nueva venta']);
    make().init();
    // The user adds a translation to the Spanish copy; the Korean copy is not touched.
    fs.appendFileSync(path.join(userDir, 'es.txt'), 'Last sale {date} = Última venta: {date}\r\n', 'utf8');

    // The new version of the program ships neither Korean nor Spanish.
    fs.rmSync(path.join(builtinDir, 'ko.txt'));
    fs.rmSync(path.join(builtinDir, 'es.txt'));
    const m = make();
    m.init();
    expect(fs.existsSync(path.join(userDir, 'ko.txt'))).toBe(false);
    expect(fs.existsSync(path.join(userDir, 'es.txt'))).toBe(true);
    expect(fs.readdirSync(path.join(userDir, '.builtin'))).toEqual(['en.txt']);
    expect(m.list().map((l) => [l.code, l.builtin])).toEqual([
      ['en', true],
      ['es', false],
    ]);
    expect(m.translate('es')('Last sale {date}', { date: 'hoy' })).toBe('Última venta: hoy');
    // config.txt still says "ko": the program falls back to English.
    expect(m.language).toBe('en');
  });

  it('creates a new language and adds missing texts later', () => {
    const m = make();
    m.init();
    m.createLanguage({ code: 'uz', name: "O'zbekcha", englishName: 'Uzbek' });
    const file = path.join(userDir, 'uz.txt');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('@name = O\'zbekcha');
    expect(text).toContain('New sale = \r\n');
    let uz = m.list().find((l) => l.code === 'uz');
    expect(uz).toMatchObject({ builtin: false, translated: 0, total: 3 });
    expect(m.translate('uz')('New sale')).toBe('New sale');
    expect(() => m.createLanguage({ code: 'uz', name: 'again' })).toThrow();
    expect(() => m.createLanguage({ code: 'Uzbek language', name: 'x' })).toThrow();

    // Translate one line, remove another, then let the program add the missing one back.
    fs.writeFileSync(file, '﻿@code = uz\r\n@name = O\'zbekcha\r\nNew sale = Yangi sotuv\r\n');
    m.reload();
    expect(m.translate('uz')('New sale')).toBe('Yangi sotuv');
    expect(m.addMissing('uz')).toBe(2);
    uz = m.list().find((l) => l.code === 'uz');
    expect(uz).toMatchObject({ translated: 1, total: 3 });
    expect(m.addMissing('uz')).toBe(0);
  });

  it('reports problems in a language file without losing the good lines', () => {
    const m = make();
    m.init();
    fs.writeFileSync(path.join(userDir, 'ko.txt'), '﻿@code = ko\r\nNew sale = 새 판매\r\nLast sale {date} = 마지막 판매\r\nthis line is wrong\r\n');
    fs.writeFileSync(path.join(userDir, 'en - Copy.txt'), 'x = y');
    m.reload();
    const ko = m.list().find((l) => l.code === 'ko');
    expect(ko?.problems.map((p) => [p.line, p.message])).toEqual([
      [4, 'The "=" sign is missing on this line.'],
      [3, 'Keep {names} in the translation.'],
    ]);
    expect(ko?.problems[1].params).toEqual({ names: '{date}' });
    expect(m.translate('ko')('New sale')).toBe('새 판매');
    expect(m.badFileNames).toEqual(['en - Copy.txt']);
  });
});
