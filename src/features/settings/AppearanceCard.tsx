import {
  DEFAULT_FONT,
  DEFAULT_FONT_CSS,
  DEFAULT_THEME_COLOR,
  TEXT_SIZES,
  THEME_PRESETS,
  fontSetting,
  parseFontChoice,
  themeSwatch,
} from '@shared/theme';
import type { FontInfo, Settings } from '@shared/types';
import { AlertTriangle, Check, FolderOpen, Palette, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, IconButton } from '@/components/ui/Button';
import { Card, Hint } from '@/components/ui/Display';
import { useConfirm, useToast } from '@/components/ui/Feedback';
import { Field, SegmentedControl, Switch } from '@/components/ui/Form';
import { api, errorMessage } from '@/lib/api';
import { applyColors, cssFamily, forgetFontFile, installedSystemFonts, loadFontFile } from '@/lib/appearance';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';

const PRESET_IDS = new Set(THEME_PRESETS.map((p) => p.id));
/** Shown on "Your own" before a color of the user's own is chosen. */
const RAINBOW = 'conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)';

interface FontOption {
  value: string;
  label: string;
  /** The CSS family to show it in (null: a font file that cannot be shown). */
  family: string | null;
  /** A font the user added (can be deleted). */
  font?: FontInfo;
}

/** Settings → Appearance: the theme color, the menu color, the font (also fonts the user adds) and the text size. */
export function AppearanceCard() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings, update, reload } = useSettings();
  const [fonts, setFonts] = useState<FontInfo[] | null>(null);
  // Family names of the user's fonts on the page (null: the file cannot be shown).
  const [families, setFamilies] = useState<Record<string, string | null>>({});
  const [adding, setAdding] = useState(false);
  const systemFonts = useMemo(() => installedSystemFonts(), []);
  const colorTimer = useRef<number>();
  // A color of the user's own that is shown but not saved yet (it is saved when the user stops changing it).
  const pendingColor = useRef<string | null>(null);
  const ownColor = PRESET_IDS.has(settings.themeColor) ? null : settings.themeColor;

  const save = useCallback(
    async (patch: Partial<Settings>) => {
      // A color still waiting to be saved is saved with this change, so neither undoes the other.
      window.clearTimeout(colorTimer.current);
      const own = pendingColor.current;
      pendingColor.current = null;
      const all = own ? { themeColor: own, ...patch } : patch;
      if (!Object.keys(all).length) return;
      try {
        await update(all);
      } catch (err) {
        toast.error(t('Could not save'), errorMessage(err));
      }
    },
    [update, toast, t],
  );

  const loadFonts = useCallback(async () => {
    const list = await api('appearance.fonts');
    setFonts(list);
    const shown = await Promise.all(list.map(async (f) => [f.file, await loadFontFile(f.file)] as const));
    setFamilies(Object.fromEntries(shown));
  }, []);

  useEffect(() => {
    loadFonts().catch(() => setFonts([]));
  }, [loadFonts]);

  // Leaving the page saves a color that is still waiting.
  useEffect(
    () => () => {
      if (pendingColor.current) void save({});
    },
    [save],
  );

  /** A color of the user's own: shown at once, saved when the user stops changing it. */
  const pickColor = (hex: string) => {
    applyColors(hex, settings.sideMenuColored);
    pendingColor.current = hex.toLowerCase();
    window.clearTimeout(colorTimer.current);
    colorTimer.current = window.setTimeout(() => void save({}), 350);
  };

  const addFont = async () => {
    setAdding(true);
    try {
      const font = await api('appearance.addFont');
      if (!font) return;
      forgetFontFile(font.file);
      if (!(await loadFontFile(font.file))) {
        // It looks like a font, but the window cannot draw it (a damaged file, for example).
        await api('appearance.deleteFont', font.file).catch(() => undefined);
        await loadFonts();
        toast.error(t('This font cannot be used'), t('The file may be damaged. Try another font file.'));
        return;
      }
      await update({ font: fontSetting({ kind: 'file', file: font.file }) });
      await loadFonts();
      toast.success(t('Font added'), font.name);
    } catch (err) {
      toast.error(t('Could not add the font'), errorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const removeFont = async (font: FontInfo) => {
    const ok = await confirm({
      title: t('Delete this font?'),
      message: t('“{name}” is removed from this computer. You can add it again later.', { name: font.name }),
      confirmText: t('Delete font'),
    });
    if (!ok) return;
    try {
      await api('appearance.deleteFont', font.file);
      forgetFontFile(font.file);
      await reload();
      await loadFonts();
      toast.success(t('Font deleted'));
    } catch (err) {
      toast.error(t('Could not delete'), errorMessage(err));
    }
  };

  const openFolder = () => void api('appearance.openFontsFolder').catch((err) => toast.error(t('Something went wrong'), errorMessage(err)));

  const choice = parseFontChoice(settings.font);
  const options: FontOption[] = [
    { value: DEFAULT_FONT, label: t('Standard (Inter)'), family: DEFAULT_FONT_CSS },
    ...systemFonts.map((name) => ({ value: fontSetting({ kind: 'system', name }), label: name, family: cssFamily(name) })),
    ...(fonts ?? []).map((f) => {
      const family = families[f.file];
      return { value: fontSetting({ kind: 'file', file: f.file }), label: f.name, family: family ? cssFamily(family) : null, font: f };
    }),
  ];
  // A Windows font chosen on a computer that has it, then not found here: still shown, so the choice is visible.
  if (choice.kind === 'system' && !systemFonts.includes(choice.name)) options.splice(1, 0, { value: settings.font, label: choice.name, family: null });
  const missing =
    choice.kind === 'file' && fonts !== null && (!fonts.some((f) => f.file === choice.file) || families[choice.file] === null);
  const standard = settings.themeColor === DEFAULT_THEME_COLOR && !settings.sideMenuColored && settings.font === DEFAULT_FONT;

  return (
    <Card
      title={t('Appearance')}
      subtitle={t('The colors, the font and the text size on this computer.')}
      icon={Palette}
      actions={
        <Button
          size="sm"
          variant="ghost"
          icon={RotateCcw}
          disabled={standard}
          onClick={() => void save({ themeColor: DEFAULT_THEME_COLOR, sideMenuColored: false, font: DEFAULT_FONT })}
        >
          {t('Standard colors and font')}
        </Button>
      }
    >
      <div className="space-y-6">
        <Field label={t('Theme color')} hint={t('The color of the buttons, the links and the selected menu item.')}>
          <div role="radiogroup" aria-label={t('Theme color')} className="flex flex-wrap gap-1">
            {THEME_PRESETS.map((p) => (
              <ColorChoice
                key={p.id}
                label={t(p.label)}
                color={themeSwatch(p.id)}
                active={settings.themeColor === p.id}
                onClick={() => void save({ themeColor: p.id })}
              />
            ))}
            <ColorChoice label={t('Your own')} color={ownColor ? themeSwatch(ownColor) : null} active={!!ownColor}>
              <input
                type="color"
                aria-label={t('Your own color')}
                value={ownColor ?? '#4f46e5'}
                onChange={(e) => pickColor(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer rounded-full opacity-0"
              />
            </ColorChoice>
          </div>
        </Field>

        <Switch
          checked={settings.sideMenuColored}
          onChange={(sideMenuColored) => void save({ sideMenuColored })}
          label={t('Color the side menu too')}
          description={t('The menu on the left takes a dark shade of the theme color.')}
        />

        <Field label={t('Font')}>
          {missing && (
            <Hint tone="warn" icon={AlertTriangle} className="mb-3">
              {t('The chosen font cannot be shown on this computer, so the standard font is used. Add the font file again, or choose another font.')}
            </Hint>
          )}
          <div role="radiogroup" aria-label={t('Font')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {options.map((o) => (
              <FontRow
                key={o.value}
                option={o}
                active={settings.font === o.value}
                onSelect={() => void save({ font: o.value })}
                onDelete={o.font ? () => void removeFont(o.font!) : undefined}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button icon={Upload} loading={adding} onClick={() => void addFont()}>
              {t('Add a font file…')}
            </Button>
            <Button variant="ghost" icon={FolderOpen} onClick={openFolder}>
              {t('Open the fonts folder')}
            </Button>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            {t('A .ttf, .otf, .woff or .woff2 file. Fonts you add are kept on this computer. Letters a font does not have are shown in the standard font.')}
          </p>
        </Field>

        <Field label={t('Text size')} hint={t('Makes all text and buttons bigger and easier to read.')}>
          <SegmentedControl
            className="flex-wrap"
            value={settings.textSize}
            onChange={(textSize) => void save({ textSize })}
            options={TEXT_SIZES.map((s) => ({ value: s.value, label: t(s.label) }))}
          />
        </Field>
      </div>
    </Card>
  );
}

/** A round color button with its name. With children (a color input), clicking it opens the color picker. */
function ColorChoice({
  label,
  color,
  active,
  onClick,
  children,
}: {
  label: string;
  color: string | null;
  active: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const className = cn(
    // As wide as its name (long color names in some languages), within limits.
    'flex min-w-[4.75rem] max-w-[10rem] flex-col items-center gap-1.5 rounded-xl px-1.5 py-2 text-xs font-medium transition',
    active ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
  );
  const content = (
    <>
      <span
        className={cn(
          'relative flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm',
          active && 'ring-2 ring-slate-500 ring-offset-2 ring-offset-slate-100',
        )}
        style={{ background: color ?? RAINBOW }}
      >
        {active && <Check size={18} strokeWidth={3} />}
        {children}
      </span>
      <span className="max-w-full truncate text-center">{label}</span>
    </>
  );
  if (children) {
    return (
      <label className={cn(className, 'cursor-pointer')} title={label}>
        {content}
      </label>
    );
  }
  return (
    <button type="button" role="radio" aria-checked={active} title={label} onClick={onClick} className={className}>
      {content}
    </button>
  );
}

/** A font to choose, written in that font. */
function FontRow({ option, active, onSelect, onDelete }: { option: FontOption; active: boolean; onSelect: () => void; onDelete?: () => void }) {
  const t = useT();
  return (
    <div
      className={cn(
        'flex items-center rounded-xl border-2 transition',
        active ? 'border-brand-500 bg-brand-50/60' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
      )}
    >
      <button type="button" role="radio" aria-checked={active} onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left">
        <span
          className={cn(
            'h-4 w-4 shrink-0 rounded-full border-2',
            active ? 'border-brand-600 bg-brand-600 ring-2 ring-inset ring-white' : 'border-slate-300',
          )}
        />
        <span className="min-w-0" style={option.family ? { fontFamily: `${option.family}, ${DEFAULT_FONT_CSS}, sans-serif` } : undefined}>
          <span className="block truncate font-medium text-slate-900">{option.label}</span>
          <span className="block truncate text-sm text-slate-500">{option.family ? t('Aa Bb Cc 123') : option.font ? t('This font cannot be shown') : t('Not on this computer')}</span>
        </span>
      </button>
      {onDelete && <IconButton icon={Trash2} tone="danger" label={t('Delete font')} className="mr-1.5" onClick={onDelete} />}
    </div>
  );
}
