import { DEFAULT_FONT_CSS, SYSTEM_FONTS, TEXT_SIZES, THEME_STEPS, parseFontChoice, themePalette } from '@shared/theme';
import type { Settings, TextSize } from '@shared/types';
import { api } from './api';

/** The look of the program (Settings → Appearance), applied to the whole window through CSS variables (src/index.css). */
export type Look = Pick<Settings, 'themeColor' | 'sideMenuColored' | 'font' | 'textSize'>;

/** The standard color of the menu on the left (slate-900). */
const DARK_MENU = '15 23 42';

/** Sets the theme color of the whole program, and the color of the menu on the left. */
export function applyColors(themeColor: string, sideMenuColored: boolean): void {
  const style = document.documentElement.style;
  const palette = themePalette(themeColor);
  for (const step of [25, ...THEME_STEPS] as const) style.setProperty(`--brand-${step}`, palette[step].join(' '));
  style.setProperty('--sidebar', sideMenuColored ? palette[950].join(' ') : DARK_MENU);
}

export function applyTextSize(size: TextSize): void {
  const classes = document.documentElement.classList;
  for (const s of TEXT_SIZES) if (s.value !== 'normal') classes.toggle(`text-${s.value}`, s.value === size);
}

/** A font name for CSS. */
export function cssFamily(name: string): string {
  return `"${name.replace(/["\\]/g, '')}"`;
}

// The fonts of the fonts folder, loaded once each: file → its family name on the page (null: missing or unusable).
const loaded = new Map<string, Promise<string | null>>();
let loadedCount = 0;

/** Loads a font the user added. Resolves to its family name, or null when the file is missing or not a usable font. */
export function loadFontFile(file: string): Promise<string | null> {
  let family = loaded.get(file);
  if (!family) {
    family = (async () => {
      try {
        const { data, variable } = await api('appearance.fontData', file);
        const name = `Item Font ${++loadedCount}`;
        // A variable font has every weight; otherwise bold letters are made from the regular ones.
        // (The bytes arrive in a plain ArrayBuffer of their own.)
        const face = new FontFace(name, data as Uint8Array<ArrayBuffer>, variable ? { weight: '1 1000' } : {});
        await face.load();
        document.fonts.add(face);
        return name;
      } catch {
        loaded.delete(file);
        return null;
      }
    })();
    loaded.set(file, family);
  }
  return family;
}

/** After a font file was deleted (a new file with the same name is then loaded again). */
export function forgetFontFile(file: string): void {
  loaded.delete(file);
}

let fontRequest = 0;

/** Shows the program in a font. False when a font of the fonts folder cannot be used: the standard font is shown. */
export async function applyFont(setting: string): Promise<boolean> {
  const request = ++fontRequest;
  const choice = parseFontChoice(setting);
  let css = DEFAULT_FONT_CSS;
  let ok = true;
  if (choice.kind === 'system') css = cssFamily(choice.name);
  if (choice.kind === 'file') {
    const family = await loadFontFile(choice.file);
    if (family) css = cssFamily(family);
    else ok = false;
  }
  // A later choice wins when fonts load out of order.
  if (request === fontRequest) document.documentElement.style.setProperty('--font-choice', css);
  return ok;
}

/** Applies the whole look. Resolves when the font is ready. */
export function applyLook(look: Look): Promise<boolean> {
  applyColors(look.themeColor, look.sideMenuColored);
  applyTextSize(look.textSize);
  return applyFont(look.font);
}

/**
 * The Windows fonts this computer has. A font is there when a text written in it is not exactly as wide as in
 * each fallback font (a missing font falls back to it).
 */
export function installedSystemFonts(): string[] {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [...SYSTEM_FONTS];
  const sample = 'mmmmmmmmmmlli1WQ@#ЖжЯя';
  const width = (font: string) => {
    ctx.font = `48px ${font}`;
    return ctx.measureText(sample).width;
  };
  return SYSTEM_FONTS.filter((name) => ['monospace', 'serif', 'sans-serif'].some((base) => width(`${cssFamily(name)}, ${base}`) !== width(base)));
}
