import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { isFontFileName } from '../shared/theme';
import type { FontInfo } from '../shared/types';
import { AppError, tr } from './services/common';

// The fonts the user added (Settings → Appearance → Font): files in the "fonts" folder of the data folder. They
// belong to this computer, like the language files: a backup does not contain them.

/** The biggest font file accepted (fonts with Chinese, Japanese or Korean letters can be 10–20 MB). */
export const MAX_FONT_BYTES = 30 * 1024 * 1024;

type Format = FontInfo['format'];

const EXTENSION: Record<Format, string> = { truetype: 'ttf', opentype: 'otf', woff: 'woff', woff2: 'woff2' };

/** The kind of font in a file, from its first bytes (null: not a font; "collection": a .ttc file with several fonts). */
export function fontFormat(bytes: Uint8Array): Format | 'collection' | null {
  if (bytes.length < 12) return null;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'opentype';
  if (tag === 'ttcf') return 'collection';
  if (tag === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'truetype';
  return null;
}

// WOFF2 writes the names of the usual tables as numbers (WOFF2 specification, "known table tags").
const WOFF2_TAGS = (
  'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX ' +
  'vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat ' +
  'fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'
)
  .match(/.{4}\s?/g)!
  .map((t) => t.slice(0, 4));

interface FontTable {
  tag: string;
  /** The content of the table (null when it cannot be read, for example in a WOFF2 file). */
  read(): Uint8Array | null;
}

/** Skips a WOFF2 variable-length number (UIntBase128). */
function skipBase128(bytes: Uint8Array, at: number): number {
  let p = at;
  for (let i = 0; i < 5 && p < bytes.length; i++) if ((bytes[p++] & 0x80) === 0) break;
  return p;
}

/** The tables of a font: TrueType and OpenType as they are, WOFF unpacked, WOFF2 by name only. */
function fontTables(bytes: Uint8Array, format: Format): FontTable[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tagAt = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  const slice = (offset: number, length: number) => (offset + length <= bytes.length ? bytes.subarray(offset, offset + length) : null);
  const tables: FontTable[] = [];
  const count = view.getUint16(format === 'truetype' || format === 'opentype' ? 4 : 12);
  if (format === 'truetype' || format === 'opentype') {
    for (let i = 0, rec = 12; i < count && rec + 16 <= bytes.length; i++, rec += 16) {
      const offset = view.getUint32(rec + 8);
      const length = view.getUint32(rec + 12);
      tables.push({ tag: tagAt(rec), read: () => slice(offset, length) });
    }
  } else if (format === 'woff') {
    for (let i = 0, rec = 44; i < count && rec + 20 <= bytes.length; i++, rec += 20) {
      const offset = view.getUint32(rec + 4);
      const packed = view.getUint32(rec + 8);
      const length = view.getUint32(rec + 12);
      tables.push({
        tag: tagAt(rec),
        read: () => {
          const raw = slice(offset, packed);
          if (!raw || packed >= length) return raw;
          try {
            return new Uint8Array(zlib.inflateSync(raw));
          } catch {
            return null;
          }
        },
      });
    }
  } else {
    // WOFF2: all tables are compressed together; the directory still tells which tables there are.
    let p = 48;
    for (let i = 0; i < count && p < bytes.length; i++) {
      const flags = bytes[p++];
      let tag = WOFF2_TAGS[flags & 0x3f] ?? '';
      if ((flags & 0x3f) === 0x3f) {
        tag = tagAt(p);
        p += 4;
      }
      p = skipBase128(bytes, p); // length
      const version = flags >> 6;
      if (tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0) p = skipBase128(bytes, p); // transformed length
      tables.push({ tag, read: () => null });
    }
  }
  return tables;
}

function cleanName(text: string): string {
  return Array.from(text)
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** The name written in a font ("name" table): its full name, or its family and style. */
function readName(table: Uint8Array): string | null {
  if (table.length < 6) return null;
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const count = view.getUint16(2);
  const strings = view.getUint16(4);
  const best = new Map<number, { score: number; text: string }>();
  for (let i = 0, rec = 6; i < count && rec + 12 <= table.length; i++, rec += 12) {
    const platform = view.getUint16(rec);
    const encoding = view.getUint16(rec + 2);
    const language = view.getUint16(rec + 4);
    const nameId = view.getUint16(rec + 6);
    const length = view.getUint16(rec + 8);
    const offset = strings + view.getUint16(rec + 10);
    if (![1, 2, 4, 16, 17].includes(nameId) || offset + length > table.length) continue;
    const raw = table.subarray(offset, offset + length);
    let text = '';
    let score = 0;
    if (platform === 0 || (platform === 3 && (encoding === 0 || encoding === 1 || encoding === 10))) {
      // Unicode and Windows names: UTF-16, big-endian. English (United States) first.
      for (let j = 0; j + 1 < raw.length; j += 2) text += String.fromCharCode((raw[j] << 8) | raw[j + 1]);
      score = platform === 3 && language === 0x409 ? 3 : 2;
    } else if (platform === 1 && encoding === 0) {
      // Old Macintosh names: plain letters are enough for a name.
      text = Array.from(raw, (b) => (b < 128 ? String.fromCharCode(b) : '?')).join('');
      score = 1;
    } else continue;
    text = cleanName(text);
    if (text && score > (best.get(nameId)?.score ?? 0)) best.set(nameId, { score, text });
  }
  const name = (id: number) => best.get(id)?.text ?? '';
  const family = name(16) || name(1);
  const style = name(17) || name(2);
  return name(4) || [family, style === 'Regular' ? '' : style].filter(Boolean).join(' ') || null;
}

/**
 * What a font file is: its kind, its name and whether it is a variable font (one file with every weight).
 * Refuses files that are not fonts (with a message for the user).
 */
export function readFontInfo(bytes: Uint8Array): { format: Format; name: string | null; variable: boolean } {
  const format = fontFormat(bytes);
  if (format === 'collection') {
    throw new AppError('VALIDATION', tr('Font collections (.ttc) cannot be used. Choose a single font: a .ttf or .otf file.'));
  }
  let tables: FontTable[] = [];
  try {
    tables = format ? fontTables(bytes, format) : [];
  } catch {
    tables = [];
  }
  if (!format || !tables.length) throw new AppError('VALIDATION', tr('This file is not a font. Choose a .ttf, .otf, .woff or .woff2 file.'));
  let name: string | null = null;
  try {
    const table = tables.find((t) => t.tag === 'name')?.read();
    name = table ? readName(table) : null;
  } catch {
    name = null;
  }
  return { format, name, variable: tables.some((t) => t.tag === 'fvar') };
}

/** A file name Windows accepts, made from the name of the file the user chose. */
function safeStem(name: string): string {
  return Array.from(name)
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? '_' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 80);
}

export class FontStore {
  private readonly known = new Map<string, { stamp: string; info: FontInfo }>();

  constructor(readonly folder: string) {}

  /** The fonts of the folder, by name. Fonts copied into the folder by hand are listed too. */
  list(): FontInfo[] {
    let files: string[];
    try {
      files = fs.readdirSync(this.folder);
    } catch {
      return [];
    }
    const fonts: FontInfo[] = [];
    for (const file of files) {
      if (!isFontFileName(file)) continue;
      try {
        const full = path.join(this.folder, file);
        const stat = fs.statSync(full);
        if (!stat.isFile() || stat.size > MAX_FONT_BYTES) continue;
        const stamp = `${stat.size}:${stat.mtimeMs}`;
        let entry = this.known.get(file);
        if (!entry || entry.stamp !== stamp) {
          const meta = readFontInfo(fs.readFileSync(full));
          const name = meta.name ?? file.replace(/\.[^.]+$/, '');
          entry = { stamp, info: { file, name, format: meta.format, variable: meta.variable, size: stat.size } };
          this.known.set(file, entry);
        }
        fonts.push(entry.info);
      } catch {
        /* not a font the program can use: not listed */
      }
    }
    return fonts.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
  }

  /** Copies a font file into the folder and returns it. The same font added twice is kept once. */
  add(source: string): FontInfo {
    let bytes: Buffer;
    try {
      if (fs.statSync(source).size > MAX_FONT_BYTES) {
        throw new AppError('VALIDATION', tr('This font file is too big (more than {size} MB).', { size: MAX_FONT_BYTES / 1024 / 1024 }));
      }
      bytes = fs.readFileSync(source);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('VALIDATION', tr('The file could not be read.'));
    }
    const meta = readFontInfo(bytes);
    fs.mkdirSync(this.folder, { recursive: true });
    const stem = safeStem(path.basename(source).replace(/\.[^.]*$/, '')) || 'font';
    for (let n = 1; ; n++) {
      const file = `${stem}${n > 1 ? ` (${n})` : ''}.${EXTENSION[meta.format]}`;
      const full = path.join(this.folder, file);
      if (fs.existsSync(full)) {
        if (fs.readFileSync(full).equals(bytes)) return this.get(file);
        continue;
      }
      fs.writeFileSync(full, bytes);
      return this.get(file);
    }
  }

  /** The bytes of a font, to show it on screen. */
  read(file: unknown): { data: Uint8Array; variable: boolean } {
    const bytes = fs.readFileSync(this.resolve(file));
    return { data: bytes, variable: readFontInfo(bytes).variable };
  }

  remove(file: unknown): void {
    fs.unlinkSync(this.resolve(file));
    this.known.delete(String(file));
  }

  private get(file: string): FontInfo {
    const info = this.list().find((f) => f.file === file);
    if (!info) throw new AppError('VALIDATION', tr('This file is not a font. Choose a .ttf, .otf, .woff or .woff2 file.'));
    return info;
  }

  private resolve(file: unknown): string {
    const full = isFontFileName(file) ? path.join(this.folder, file) : null;
    if (!full || !fs.existsSync(full)) throw new AppError('NOT_FOUND', tr('This font was not found. Add it again.'));
    return full;
  }
}
