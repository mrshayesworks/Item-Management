import { msg } from './i18n';
import type { TextSize } from './types';

// The look of the program (Settings → Appearance): theme color, side menu, font and text size. Used by the main
// process (to check the settings) and by the screens (to apply them).

// ---------------------------------------------------------------- text size

/** The sizes of all text and buttons: the size of the page font, which every size on screen is measured from. */
export const TEXT_SIZES: readonly { value: TextSize; label: string; px: number }[] = [
  { value: 'small', label: msg('Small'), px: 13.5 },
  { value: 'normal', label: msg('Normal'), px: 15 },
  { value: 'large', label: msg('Large'), px: 16.5 },
  { value: 'xlarge', label: msg('Extra large'), px: 18 },
  { value: 'xxlarge', label: msg('Largest'), px: 20 },
];
export const DEFAULT_TEXT_SIZE: TextSize = 'normal';

export function isTextSize(value: unknown): value is TextSize {
  return TEXT_SIZES.some((s) => s.value === value);
}

// ---------------------------------------------------------------- theme color

export type RGB = [number, number, number];
/** The shades of the theme color, from very light (50) to very dark (950), as in the Tailwind palettes. */
export const THEME_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type ThemeStep = (typeof THEME_STEPS)[number];
/** The shades, plus 25: halfway between the lightest shade and white. */
export type ThemePalette = Record<ThemeStep | 25, RGB>;

export const DEFAULT_THEME_COLOR = 'indigo';

/** Ready-made colors: the color of buttons, links, the selected menu item… */
export const THEME_PRESETS: readonly { id: string; label: string; base: string }[] = [
  { id: 'indigo', label: msg('Indigo'), base: '#4f46e5' },
  { id: 'blue', label: msg('Blue'), base: '#2563eb' },
  { id: 'teal', label: msg('Teal'), base: '#0d9488' },
  { id: 'green', label: msg('Green'), base: '#16a34a' },
  { id: 'orange', label: msg('Orange'), base: '#ea580c' },
  { id: 'red', label: msg('Red'), base: '#dc2626' },
  { id: 'pink', label: msg('Pink'), base: '#db2777' },
  { id: 'purple', label: msg('Purple'), base: '#9333ea' },
  { id: 'brown', label: msg('Brown'), base: '#92522b' },
  { id: 'gray', label: msg('Gray'), base: '#475569' },
];

const HEX = /^#[0-9a-f]{6}$/i;

export function hexToRgb(hex: string): RGB | null {
  if (!HEX.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb: RGB): string {
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** A ready-made color, or a color of the user's own (#rrggbb). */
export function isThemeColor(value: unknown): value is string {
  return typeof value === 'string' && (THEME_PRESETS.some((p) => p.id === value) || HEX.test(value));
}

// The standard look: Tailwind's indigo, exactly as before themes existed.
const INDIGO = ['#eef2ff', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#3730a3', '#312e81', '#1e1b4b'].map(
  (h) => hexToRgb(h) as RGB,
);

// Lightness and chroma (relative to the chosen color) of each shade, in OKLCH, measured on the indigo palette
// (500 a little darker, for the white text of the "New sale" button). Every color gets the same lightness, so it
// keeps the same contrast: white text on the 600 shade (buttons) and 700 text on white (links) stay easy to read,
// whatever color is chosen (tests/theme.test.ts).
const LADDER: readonly (readonly [number, number])[] = [
  [0.962, 0.069],
  [0.93, 0.13],
  [0.87, 0.248],
  [0.785, 0.439],
  [0.673, 0.695],
  [0.56, 0.889],
  [0.511, 1],
  [0.457, 0.916],
  [0.398, 0.744],
  [0.359, 0.55],
  [0.257, 0.344],
];

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
};

/** sRGB → OKLCH (lightness 0–1, chroma, hue in degrees). */
export function rgbToOklch(rgb: RGB): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToLinear(L: number, C: number, H: number): RGB {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: RGB) => rgb.every((c) => c >= -0.0005 && c <= 1.0005);

/** OKLCH → sRGB. A color too strong for a screen keeps its lightness and hue, with less chroma. */
export function oklchToRgb(L: number, C: number, H: number): RGB {
  let linear = oklchToLinear(L, C, H);
  if (!inGamut(linear)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(L, mid, H))) lo = mid;
      else hi = mid;
    }
    linear = oklchToLinear(L, lo, H);
  }
  return linear.map(fromLinear) as RGB;
}

/** The shades of a theme color (an unknown value gives the standard indigo). */
export function themePalette(themeColor: string): ThemePalette {
  const preset = THEME_PRESETS.find((p) => p.id === themeColor);
  const base = hexToRgb(preset ? preset.base : themeColor);
  let shades = INDIGO;
  if (base && preset?.id !== DEFAULT_THEME_COLOR) {
    const [, chroma, hue] = rgbToOklch(base);
    shades = LADDER.map(([l, c]) => oklchToRgb(l, chroma * c, hue));
  }
  const palette = {} as ThemePalette;
  THEME_STEPS.forEach((step, i) => {
    palette[step] = shades[i];
  });
  // The background of a row under the mouse where it must not be see-through (the buttons column of a table).
  palette[25] = shades[0].map((c) => Math.round((c + 255) / 2)) as RGB;
  return palette;
}

/** The color shown for a theme in the list of colors: the color of its buttons. */
export function themeSwatch(themeColor: string): string {
  return rgbToHex(themePalette(themeColor)[600]);
}

/** The WCAG contrast ratio of two colors (1 to 21; 4.5 or more is easy to read for normal text). */
export function contrastRatio(a: RGB, b: RGB): number {
  const lum = (c: RGB) => {
    const [r, g, bl] = c.map(toLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------------------------------------------------------------- font

/** The standard font: Inter, part of the program. */
export const DEFAULT_FONT = 'default';
/** CSS of the standard font (then the Windows font of each alphabet, see src/index.css). */
export const DEFAULT_FONT_CSS = "'Inter Variable', Inter";

/** Fonts that are part of Windows 7, 8, 10 and 11, so nothing has to be downloaded. A font missing on a computer is not offered there. */
export const SYSTEM_FONTS = ['Segoe UI', 'Arial', 'Tahoma', 'Verdana', 'Calibri', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New'] as const;

/** The kinds of font files the user can add. */
export const FONT_EXTENSIONS = ['ttf', 'otf', 'woff', 'woff2'] as const;

export type FontChoice = { kind: 'default' } | { kind: 'system'; name: string } | { kind: 'file'; file: string };

/** A file of the fonts folder: a plain file name (no folder, no characters Windows refuses) with a font extension. */
export function isFontFileName(file: unknown): file is string {
  if (typeof file !== 'string' || file.length > 160 || file.startsWith('.') || /[\\/:*?"<>|]/.test(file)) return false;
  if (Array.from(file).some((ch) => ch.charCodeAt(0) < 32)) return false;
  return new RegExp(`\\.(${FONT_EXTENSIONS.join('|')})$`, 'i').test(file);
}

export function parseFontChoice(value: unknown): FontChoice {
  if (typeof value === 'string') {
    const system = value.startsWith('system:') ? value.slice('system:'.length) : null;
    if (system !== null && (SYSTEM_FONTS as readonly string[]).includes(system)) return { kind: 'system', name: system };
    const file = value.startsWith('file:') ? value.slice('file:'.length) : null;
    if (file !== null && isFontFileName(file)) return { kind: 'file', file };
  }
  return { kind: 'default' };
}

/** "default", a Windows font ("system:Arial") or a font file of the fonts folder ("file:MyFont.ttf"). */
export function isFontSetting(value: unknown): value is string {
  return value === DEFAULT_FONT || parseFontChoice(value).kind !== 'default';
}

export function fontSetting(choice: FontChoice): string {
  return choice.kind === 'system' ? `system:${choice.name}` : choice.kind === 'file' ? `file:${choice.file}` : DEFAULT_FONT;
}
