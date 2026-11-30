// Language files helper.
//
//   npm run i18n:extract   Collects every English text of the program (t('...'), tr('...'), msg('...') and
//                          validation labels) into resources/languages/en.txt. That file is the reference
//                          list and the template for new languages.
//   npm run i18n:check     Checks the other language files (missing texts, unknown texts, {placeholders})
//                          and saves them for Windows Notepad (UTF-8 with BOM, CRLF line endings).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LANG_DIR = path.join(ROOT, 'resources', 'languages');
const BOM = '﻿';

const AREAS = [
  ['shared/', 'Lists: payment methods, service types, categories, periods'],
  ['src/App.tsx', 'Main window'],
  ['src/components/layout/', 'Main window'],
  ['src/lib/', 'Main window'],
  ['src/components/', 'Common parts of the screens'],
  ['src/features/dashboard/', 'Home screen'],
  ['src/features/services/', 'Services and sales'],
  ['src/features/actions/', 'Details of sales and orders'],
  ['src/features/materials/', 'Materials, orders and stock counts'],
  ['src/features/contacts/', 'Contacts (buyers and sellers)'],
  ['src/features/transactions/', 'Transactions and payments'],
  ['src/features/analysis/', 'Analysis'],
  ['src/features/settings/', 'Settings, languages and first start'],
  ['src/features/help/', 'Help and guide'],
  ['src/features/shared/', 'Forms and lists'],
  ['electron/services/demo.ts', 'Sample data'],
  ['electron/services/', 'Messages when saving'],
  ['electron/', 'Program messages'],
];

const CALL = /(?<![\w.$])(?:t|tr|msg|tGlobal)\(\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const LABEL = /\blabel:\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const SKIP = new Set(['electron/e2e.ts', 'electron/smoke.ts']);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walk(rel));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts') && !SKIP.has(rel)) out.push(rel);
  }
  return out;
}

const areaOf = (file) => AREAS.findIndex(([prefix]) => file.startsWith(prefix));
const unescape = (s) => s.replace(/\\(.)/g, '$1');

function writeNotepad(file, lines) {
  fs.writeFileSync(file, BOM + lines.join('\r\n') + '\r\n', 'utf8');
}

// Minimal copy of shared/i18n.ts parseLanguageText (this script runs without TypeScript).
function parse(text, opts = {}) {
  const meta = {};
  const messages = new Map();
  const problems = [];
  const withEq = (opts.knownKeys ?? []).filter((k) => k.includes('=')).sort((a, b) => b.length - a.length);
  text
    .replace(/^﻿/, '')
    .split(/\r\n|\n|\r/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) return;
      let parts = null;
      if (opts.selfKeyed) {
        for (let p = line.indexOf('='); p >= 0 && !parts; p = line.indexOf('=', p + 1)) {
          const left = line.slice(0, p).trim();
          if (left && left === line.slice(p + 1).trim()) parts = [left, left];
        }
      }
      for (const key of withEq) {
        if (parts) break;
        if (line.startsWith(key) && line.slice(key.length).trimStart().startsWith('=')) {
          parts = [key, line.slice(key.length).trimStart().slice(1).trim()];
        }
      }
      if (!parts) {
        const eq = line.indexOf('=');
        if (eq < 0) {
          problems.push(`line ${i + 1}: no "=" sign`);
          return;
        }
        parts = [line.slice(0, eq).trim(), line.slice(eq + 1).trim()];
      }
      if (parts[0].startsWith('@')) meta[parts[0].slice(1)] = parts[1];
      else messages.set(parts[0], { value: parts[1], line: i + 1 });
    });
  return { meta, messages, problems };
}

const placeholders = (s) => Array.from(new Set(Array.from(s.matchAll(/\{(\w+)\}/g), (m) => m[1]))).sort();

function extract() {
  const files = ['shared', 'electron', 'src']
    .flatMap(walk)
    .sort((a, b) => areaOf(a) - areaOf(b) || a.localeCompare(b));
  const texts = new Map(); // text -> area index
  const warnings = [];
  for (const file of files) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const add = (text) => {
      if (!text.trim()) return;
      if (!texts.has(text)) texts.set(text, areaOf(file));
    };
    for (const m of src.matchAll(CALL)) add(unescape(m[2]));
    if (file.startsWith('electron/services/')) for (const m of src.matchAll(LABEL)) add(unescape(m[2]));
    for (const m of src.matchAll(/(?<![\w.$])(?:t|tr|msg)\(\s*`/g)) warnings.push(`${file}: t(\`...\`) cannot be translated, use t('...', { value })`);
  }
  const lines = [
    '# =============================================================',
    '#  Item-Management - language file: English (reference)',
    '# =============================================================',
    '#  This file lists every text of the program. It is also the',
    '#  template for a new language:',
    '#    1. Copy this file and name the copy with the language code,',
    '#       for example uz.txt (Uzbek) or vi.txt (Vietnamese).',
    '#    2. Change @code, @name, @englishName and @locale below.',
    '#    3. On every line, replace the text AFTER the "=" sign with',
    '#       the translation. Do not change the text before the "=".',
    '#    4. Keep words in {curly brackets} exactly as they are.',
    '#    5. Save as UTF-8 and press "Reload language files" in',
    '#       Settings. See README.txt for more help.',
    '# =============================================================',
    '',
    '@code = en',
    '@name = English',
    '@englishName = English',
    '@locale = en-GB',
  ];
  let lastArea = -2;
  for (const [text, area] of texts) {
    if (area !== lastArea) {
      lines.push('', `# ---------------- ${AREAS[area]?.[1] ?? 'Other'} ----------------`);
      lastArea = area;
    }
    lines.push(`${text} = ${text}`);
  }
  fs.mkdirSync(LANG_DIR, { recursive: true });
  writeNotepad(path.join(LANG_DIR, 'en.txt'), lines);
  console.log(`en.txt: ${texts.size} texts`);
  for (const w of warnings) console.warn(`WARNING ${w}`);
  return [...texts.keys()];
}

function check() {
  const enFile = path.join(LANG_DIR, 'en.txt');
  const english = [...parse(fs.readFileSync(enFile, 'utf8'), { selfKeyed: true }).messages.keys()];
  const englishSet = new Set(english);
  let failed = false;
  for (const name of fs.readdirSync(LANG_DIR).filter((n) => /\.txt$/i.test(n) && !/^(en|readme)\.txt$/i.test(n))) {
    const file = path.join(LANG_DIR, name);
    const raw = fs.readFileSync(file, 'utf8');
    const { meta, messages, problems } = parse(raw, { knownKeys: english });
    const missing = english.filter((e) => !messages.get(e)?.value);
    const unknown = [...messages.keys()].filter((k) => !englishSet.has(k));
    const badPlaceholders = [...messages.entries()].filter(
      ([en, { value }]) => value && englishSet.has(en) && placeholders(en).some((p) => !placeholders(value).includes(p)),
    );
    console.log(
      `${name} (${meta.name ?? '?'}): ${english.length - missing.length}/${english.length} translated` +
        `${missing.length ? `, ${missing.length} missing` : ''}${unknown.length ? `, ${unknown.length} unknown` : ''}` +
        `${badPlaceholders.length ? `, ${badPlaceholders.length} with wrong {placeholders}` : ''}${problems.length ? `, ${problems.length} bad lines` : ''}`,
    );
    for (const m of missing.slice(0, 10)) console.log(`   missing: ${m}`);
    for (const u of unknown.slice(0, 10)) console.log(`   unknown (line ${messages.get(u).line}): ${u}`);
    for (const [en] of badPlaceholders.slice(0, 10)) console.log(`   placeholders (line ${messages.get(en).line}): ${en}`);
    for (const p of problems.slice(0, 10)) console.log(`   ${p}`);
    if (badPlaceholders.length || problems.length) failed = true;
    // Save for Windows Notepad (also Windows 7): BOM + CRLF.
    writeNotepad(file, raw.replace(/^﻿/, '').replace(/\r\n|\r/g, '\n').replace(/\n+$/, '').split('\n'));
  }
  const readme = path.join(LANG_DIR, 'README.txt');
  if (fs.existsSync(readme)) {
    const raw = fs.readFileSync(readme, 'utf8');
    writeNotepad(readme, raw.replace(/^﻿/, '').replace(/\r\n|\r/g, '\n').replace(/\n+$/, '').split('\n'));
  }
  const config = path.join(ROOT, 'resources', 'config.txt');
  if (fs.existsSync(config)) {
    const raw = fs.readFileSync(config, 'utf8');
    writeNotepad(config, raw.replace(/^﻿/, '').replace(/\r\n|\r/g, '\n').replace(/\n+$/, '').split('\n'));
  }
  if (failed) process.exitCode = 1;
}

const command = process.argv[2];
if (command === 'extract') extract();
else if (command === 'check') check();
else {
  console.log('Usage: node scripts/i18n.mjs extract | check');
  process.exitCode = 1;
}
