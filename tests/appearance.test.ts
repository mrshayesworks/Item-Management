import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FontStore, MAX_FONT_BYTES, fontFormat, readFontInfo } from '../electron/fonts';
import { createHandlers, type HandlerContext } from '../electron/handlers';
import { ensureDefaultUser } from '../electron/services/auth';
import { exportAppearance, getSettings, importAppearance, updateSettings } from '../electron/services/settings';
import {
  TEXT_SIZES,
  THEME_PRESETS,
  contrastRatio,
  isFontFileName,
  isThemeColor,
  oklchToRgb,
  parseFontChoice,
  rgbToHex,
  themePalette,
  type RGB,
} from '../shared/theme';
import { expectAppError, newDb } from './helpers';

// ---------------------------------------------------------------- small font files made for the tests

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** A "name" table with Windows (UTF-16) names. */
function nameTable(names: Record<number, string>): Uint8Array {
  const entries = Object.entries(names);
  const head = [...u16(0), ...u16(entries.length), ...u16(6 + entries.length * 12)];
  const strings: number[] = [];
  for (const [id, text] of entries) {
    const bytes = Array.from(text).flatMap((c) => u16(c.charCodeAt(0)));
    head.push(...u16(3), ...u16(1), ...u16(0x409), ...u16(Number(id)), ...u16(bytes.length), ...u16(strings.length));
    strings.push(...bytes);
  }
  return Uint8Array.from([...head, ...strings]);
}

/** A TrueType (or OpenType, with the signature OTTO) file with these tables. */
function sfnt(tables: Record<string, Uint8Array>, signature = [0, 1, 0, 0]): Uint8Array {
  const tags = Object.keys(tables);
  const dir: number[] = [];
  const data: number[] = [];
  const start = 12 + tags.length * 16;
  for (const tag of tags) {
    dir.push(...ascii(tag), ...u32(0), ...u32(start + data.length), ...u32(tables[tag].length));
    data.push(...tables[tag]);
    while (data.length % 4) data.push(0);
  }
  return Uint8Array.from([...signature, ...u16(tags.length), 0, 0, 0, 0, 0, 0, ...dir, ...data]);
}

/** A WOFF file with these tables, each compressed when that makes it smaller (as the WOFF specification says). */
function woff(tables: Record<string, Uint8Array>): Uint8Array {
  const tags = Object.keys(tables);
  const dir: number[] = [];
  const data: number[] = [];
  const start = 44 + tags.length * 20;
  for (const tag of tags) {
    const deflated = zlib.deflateSync(tables[tag]);
    const packed = deflated.length < tables[tag].length ? deflated : tables[tag];
    dir.push(...ascii(tag), ...u32(start + data.length), ...u32(packed.length), ...u32(tables[tag].length), ...u32(0));
    data.push(...packed);
    while (data.length % 4) data.push(0);
  }
  const header = [...ascii('wOFF'), 0, 1, 0, 0, ...u32(44 + dir.length + data.length), ...u16(tags.length), 0, 0, ...u32(0), 0, 1, 0, 0];
  return Uint8Array.from([...header, ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...dir, ...data]);
}

const glyphs = { cmap: new Uint8Array(8), head: new Uint8Array(54) };
const testFont = (full: string, extra: Record<string, Uint8Array> = {}) =>
  sfnt({ ...glyphs, name: nameTable({ 1: 'My Test Font', 2: 'Bold', 4: full }), ...extra });

const INTER_WOFF2 = path.resolve(__dirname, '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
const COMIC_SANS = '/System/Library/Fonts/Supplemental/Comic Sans MS.ttf';

// ---------------------------------------------------------------- theme colors

describe('theme colors', () => {
  const WHITE: RGB = [255, 255, 255];

  it('keeps the standard look exactly (indigo)', () => {
    const p = themePalette('indigo');
    expect(rgbToHex(p[600])).toBe('#4f46e5');
    expect(rgbToHex(p[50])).toBe('#eef2ff');
    expect(rgbToHex(p[950])).toBe('#1e1b4b');
    expect(p[25]).toEqual([247, 249, 255]);
    // Unknown values (an old or hand-written setting) give the standard look.
    expect(themePalette('mauve')).toEqual(p);
    expect(themePalette('#12345')).toEqual(p);
  });

  it('every ready-made color keeps text easy to read', () => {
    for (const preset of THEME_PRESETS) {
      const p = themePalette(preset.id);
      expect(contrastRatio(WHITE, p[600]), `${preset.id}: white text on buttons`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[700], WHITE), `${preset.id}: links`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[700], p[50]), `${preset.id}: text on light backgrounds`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(WHITE, p[500]), `${preset.id}: the New sale button`).toBeGreaterThanOrEqual(4.3);
    }
    // They really differ.
    expect(new Set(THEME_PRESETS.map((p) => rgbToHex(themePalette(p.id)[600]))).size).toBe(THEME_PRESETS.length);
  });

  it('a color of your own keeps text easy to read too, light or dark, strong or pale', () => {
    for (let hue = 0; hue < 360; hue += 10) {
      for (const chroma of [0, 0.05, 0.15, 0.37]) {
        for (const lightness of [0.25, 0.6, 0.95]) {
          const color = rgbToHex(oklchToRgb(lightness, chroma, hue));
          expect(isThemeColor(color)).toBe(true);
          const p = themePalette(color);
          expect(contrastRatio(WHITE, p[600]), color).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(p[700], p[50]), color).toBeGreaterThanOrEqual(4.5);
          // Light to dark, in order.
          expect(contrastRatio(WHITE, p[50])).toBeLessThan(contrastRatio(WHITE, p[300]));
          expect(contrastRatio(WHITE, p[300])).toBeLessThan(contrastRatio(WHITE, p[900]));
        }
      }
    }
  });

  it('checks color values', () => {
    expect(isThemeColor('teal')).toBe(true);
    expect(isThemeColor('#A1B2C3')).toBe(true);
    expect(isThemeColor('#abc')).toBe(false);
    expect(isThemeColor('url(x)')).toBe(false);
    expect(isThemeColor(3)).toBe(false);
  });
});

describe('text sizes and font choices', () => {
  it('keeps the text sizes of earlier versions, smallest to largest', () => {
    const values = TEXT_SIZES.map((s) => s.value);
    expect(values).toEqual(expect.arrayContaining(['normal', 'large', 'xlarge']));
    expect(TEXT_SIZES.map((s) => s.px)).toEqual([...TEXT_SIZES.map((s) => s.px)].sort((a, b) => a - b));
    expect(TEXT_SIZES.find((s) => s.value === 'normal')?.px).toBe(15);
  });

  it('every text size has its rule in the CSS, outside the Tailwind layers (they leave out classes not written in the code)', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const size of TEXT_SIZES) {
      const at = css.indexOf(`html.text-${size.value} {`);
      if (size.value === 'normal') {
        expect(at).toBe(-1);
        continue;
      }
      expect(at, size.value).toBeGreaterThan(-1);
      const before = css.slice(0, at);
      expect((before.match(/{/g) ?? []).length - (before.match(/}/g) ?? []).length, `${size.value} inside a block`).toBe(0);
      expect(css.slice(at).match(/font-size:\s*([\d.]+)px/)?.[1]).toBe(String(size.px));
    }
    expect(css.match(/html\s*{[^}]*font-size:\s*([\d.]+)px/)?.[1]).toBe(String(TEXT_SIZES.find((s) => s.value === 'normal')?.px));
  });

  it('reads font settings, and refuses file names outside the fonts folder', () => {
    expect(parseFontChoice('default')).toEqual({ kind: 'default' });
    expect(parseFontChoice('system:Arial')).toEqual({ kind: 'system', name: 'Arial' });
    expect(parseFontChoice('system:Wingdings')).toEqual({ kind: 'default' });
    expect(parseFontChoice('file:My Font (2).ttf')).toEqual({ kind: 'file', file: 'My Font (2).ttf' });
    expect(parseFontChoice('file:Шрифт.woff2')).toEqual({ kind: 'file', file: 'Шрифт.woff2' });
    for (const bad of ['../evil.ttf', 'a/b.ttf', 'a\\b.ttf', 'C:x.ttf', '.hidden.ttf', 'font.exe', 'font.ttf\u0000.exe', '']) {
      expect(isFontFileName(bad), bad).toBe(false);
      expect(parseFontChoice(`file:${bad}`)).toEqual({ kind: 'default' });
    }
  });
});

// ---------------------------------------------------------------- font files

describe('font files', () => {
  it('recognizes fonts by their first bytes', () => {
    expect(fontFormat(testFont('X'))).toBe('truetype');
    expect(fontFormat(sfnt(glyphs, ascii('OTTO')))).toBe('opentype');
    expect(fontFormat(woff(glyphs))).toBe('woff');
    expect(fontFormat(Uint8Array.from([...ascii('ttcf'), 0, 1, 0, 0, 0, 0, 0, 0]))).toBe('collection');
    expect(fontFormat(Uint8Array.from(ascii('Hello, this is text')))).toBeNull();
  });

  it('reads the name of a font and whether it is a variable font', () => {
    expect(readFontInfo(testFont('My Test Font Bold'))).toEqual({ format: 'truetype', name: 'My Test Font Bold', variable: false });
    expect(readFontInfo(testFont('Flex', { fvar: new Uint8Array(16) })).variable).toBe(true);
    // Without a full name: family and style.
    const noFull = sfnt({ ...glyphs, name: nameTable({ 1: 'Family', 2: 'Regular' }) });
    expect(readFontInfo(noFull).name).toBe('Family');
    // WOFF: the tables are unpacked (a long copyright text makes the name table worth compressing).
    const names = nameTable({ 0: 'Copyright the makers of this font. '.repeat(12), 4: 'Packed Font' });
    expect(zlib.deflateSync(names).length).toBeLessThan(names.length);
    expect(readFontInfo(woff({ ...glyphs, name: names, fvar: new Uint8Array(16) }))).toEqual({
      format: 'woff',
      name: 'Packed Font',
      variable: true,
    });
  });

  it('refuses files that are not fonts, with a message for the user', () => {
    expect(expectAppError(() => readFontInfo(Uint8Array.from(ascii('<html>not a font</html>'))), 'VALIDATION').message).toMatch(/not a font/);
    expect(expectAppError(() => readFontInfo(Uint8Array.from([...ascii('ttcf'), 0, 1, 0, 0, 0, 0, 0, 0])), 'VALIDATION').message).toMatch(/\.ttc/);
    expectAppError(() => readFontInfo(Uint8Array.from([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'VALIDATION');
  });

  it('reads a real variable font (Inter, WOFF2)', () => {
    const info = readFontInfo(fs.readFileSync(INTER_WOFF2));
    expect(info).toMatchObject({ format: 'woff2', variable: true });
  });

  it.skipIf(!fs.existsSync(COMIC_SANS))('reads a real TrueType font of this computer', () => {
    expect(readFontInfo(fs.readFileSync(COMIC_SANS))).toEqual({ format: 'truetype', name: 'Comic Sans MS', variable: false });
  });
});

describe('the fonts folder', () => {
  let dir: string;
  let src: string;
  let store: FontStore;
  const put = (name: string, bytes: Uint8Array) => {
    const file = path.join(src, name);
    fs.writeFileSync(file, bytes);
    return file;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-fonts-'));
    src = fs.mkdtempSync(path.join(os.tmpdir(), 'im-font-src-'));
    store = new FontStore(path.join(dir, 'fonts'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(src, { recursive: true, force: true });
  });

  it('adds, lists, reads and deletes fonts', () => {
    expect(store.list()).toEqual([]);
    const bold = store.add(put('My Font.ttf', testFont('My Test Font Bold')));
    expect(bold).toMatchObject({ file: 'My Font.ttf', name: 'My Test Font Bold', format: 'truetype', variable: false });
    // The same font twice is kept once; another font with the same file name gets a number.
    expect(store.add(put('My Font.ttf', testFont('My Test Font Bold'))).file).toBe('My Font.ttf');
    const other = store.add(put('My Font.ttf', testFont('Another Font', { fvar: new Uint8Array(16) })));
    expect(other).toMatchObject({ file: 'My Font (2).ttf', name: 'Another Font', variable: true });
    // The extension follows what the file really is.
    expect(store.add(put('downloaded.bin', woff({ ...glyphs, name: nameTable({ 4: 'Web Font' }) }))).file).toBe('downloaded.woff');
    expect(store.list().map((f) => f.name)).toEqual(['Another Font', 'My Test Font Bold', 'Web Font']);

    const read = store.read('My Font (2).ttf');
    expect(read.variable).toBe(true);
    expect(Buffer.from(read.data).equals(Buffer.from(testFont('Another Font', { fvar: new Uint8Array(16) })))).toBe(true);

    store.remove('My Font (2).ttf');
    expect(store.list().map((f) => f.file)).toEqual(['My Font.ttf', 'downloaded.woff']);
    expectAppError(() => store.read('My Font (2).ttf'), 'NOT_FOUND');
  });

  it('refuses what is not a font, too big, or outside the folder', () => {
    expect(expectAppError(() => store.add(put('virus.ttf', Uint8Array.from(ascii('MZ not a font at all')))), 'VALIDATION').message).toMatch(/not a font/);
    const big = path.join(src, 'huge.ttf');
    fs.writeFileSync(big, testFont('Huge'));
    fs.truncateSync(big, MAX_FONT_BYTES + 1);
    expect(expectAppError(() => store.add(big), 'VALIDATION').message).toMatch(/too big/);
    expectAppError(() => store.add(path.join(src, 'missing.ttf')), 'VALIDATION');
    store.add(put('ok.ttf', testFont('OK')));
    fs.writeFileSync(path.join(dir, 'outside.ttf'), testFont('Outside'));
    for (const bad of ['../outside.ttf', '..\\outside.ttf', '/etc/passwd', 'fonts/ok.ttf', 'ok.ttf/..', '']) {
      expectAppError(() => store.read(bad), 'NOT_FOUND');
      expectAppError(() => store.remove(bad), 'NOT_FOUND');
    }
    expect(fs.existsSync(path.join(dir, 'outside.ttf'))).toBe(true);
  });

  it('lists fonts copied into the folder by hand, and skips other files', () => {
    fs.mkdirSync(store.folder, { recursive: true });
    fs.writeFileSync(path.join(store.folder, 'Copied.otf'), sfnt({ ...glyphs, name: nameTable({ 4: 'Copied Font' }) }, ascii('OTTO')));
    fs.writeFileSync(path.join(store.folder, 'notes.txt'), 'hello');
    fs.writeFileSync(path.join(store.folder, 'broken.ttf'), 'not a font');
    fs.copyFileSync(INTER_WOFF2, path.join(store.folder, 'inter.woff2'));
    expect(store.list().map((f) => [f.file, f.name, f.format, f.variable])).toEqual([
      ['Copied.otf', 'Copied Font', 'opentype', false],
      // A WOFF2 font keeps its file name as its name.
      ['inter.woff2', 'inter', 'woff2', true],
    ]);
  });
});

// ---------------------------------------------------------------- settings

describe('appearance settings', () => {
  it('starts with the standard look and checks every value', async () => {
    const db = await newDb();
    expect(getSettings(db)).toMatchObject({ textSize: 'normal', themeColor: 'indigo', sideMenuColored: false, font: 'default' });
    const s = updateSettings(db, { themeColor: '#AA33CC', sideMenuColored: true, font: 'file:My Font.ttf', textSize: 'xxlarge' });
    expect(s).toMatchObject({ themeColor: '#aa33cc', sideMenuColored: true, font: 'file:My Font.ttf', textSize: 'xxlarge' });
    expect(updateSettings(db, { themeColor: 'green', font: 'system:Verdana', textSize: 'small' })).toMatchObject({
      themeColor: 'green',
      font: 'system:Verdana',
      textSize: 'small',
    });
    expect(expectAppError(() => updateSettings(db, { themeColor: 'red; color: x' }), 'VALIDATION').fields).toHaveProperty('themeColor');
    expect(expectAppError(() => updateSettings(db, { font: 'file:../../secret.ttf' }), 'VALIDATION').fields).toHaveProperty('font');
    expectAppError(() => updateSettings(db, { font: 'system:Wingdings' }), 'VALIDATION');
    expectAppError(() => updateSettings(db, { textSize: 'huge' as never }), 'VALIDATION');
  });

  it('replaces values written by hand that cannot be used by the standard ones', async () => {
    const db = await newDb();
    for (const [key, value] of [['themeColor', 'mauve'], ['font', 'file:../x.ttf'], ['textSize', 'giant'], ['sideMenuColored', 'yes']]) {
      db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
    }
    expect(getSettings(db)).toMatchObject({ themeColor: 'indigo', font: 'default', textSize: 'normal', sideMenuColored: false });
  });

  it('keeps the look of this computer when the data is replaced, and only what was chosen', async () => {
    const current = await newDb();
    updateSettings(current, { themeColor: 'teal', font: 'system:Georgia' });
    const backup = await newDb();
    updateSettings(backup, { themeColor: 'red', textSize: 'large', businessName: 'Old name' });
    importAppearance(backup, exportAppearance(current));
    // The chosen color and font stay; the backup's text size stays because none was chosen here; data comes from the backup.
    expect(getSettings(backup)).toMatchObject({ themeColor: 'teal', font: 'system:Georgia', textSize: 'large', businessName: 'Old name' });
    // Nothing chosen on this computer yet (a new computer): the backup brings its own look.
    const fresh = await newDb();
    const other = await newDb();
    updateSettings(other, { themeColor: 'pink' });
    importAppearance(other, exportAppearance(fresh));
    expect(getSettings(other).themeColor).toBe('pink');
  });
});

describe('fonts through the program', () => {
  it('shows fonts on the login screen, and needs a login to add or delete them', async () => {
    const db = await newDb();
    ensureDefaultUser(db);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'im-fonts-api-'));
    try {
      const source = path.join(dir, 'Shop Font.ttf');
      fs.writeFileSync(source, testFont('Shop Font'));
      const ctx = { db: () => db, appInfo: () => ({}), fonts: new FontStore(path.join(dir, 'fonts')), chooseFontFile: async () => source };
      const handlers = createHandlers(ctx as unknown as HandlerContext);
      const call = (method: string, arg?: unknown) => (handlers as unknown as Record<string, (a?: unknown) => unknown>)[method](arg);

      expectAppError(() => call('appearance.addFont'), 'NOT_LOGGED_IN');
      expectAppError(() => call('appearance.fonts'), 'NOT_LOGGED_IN');
      call('auth.login', { username: 'admin', password: 'admin123' });
      const font = (await call('appearance.addFont')) as { file: string; name: string };
      expect(font).toMatchObject({ file: 'Shop Font.ttf', name: 'Shop Font' });
      call('settings.update', { font: `file:${font.file}` });
      call('auth.logout');

      // The login screen reads the settings and the font, nothing else.
      expect((call('settings.get') as { font: string }).font).toBe('file:Shop Font.ttf');
      expect((call('appearance.fontData', font.file) as { data: Uint8Array }).data.length).toBeGreaterThan(0);
      expectAppError(() => call('appearance.deleteFont', font.file), 'NOT_LOGGED_IN');

      // Deleting the font in use brings the standard font back.
      call('auth.login', { username: 'admin', password: 'admin123' });
      expect(call('appearance.deleteFont', font.file)).toMatchObject({ font: 'default' });
      expect(call('appearance.fonts')).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
