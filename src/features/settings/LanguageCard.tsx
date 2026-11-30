import type { LanguageInfo } from '@shared/types';
import { AlertTriangle, Check, FilePen, FileText, FolderOpen, Languages, ListPlus, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, Hint } from '@/components/ui/Display';
import { useToast } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useI18n } from '@/lib/i18n';
import { FormError, useSubmit } from '../shared/forms';

/** Big buttons with every available language (native name + English name). */
export function LanguageButtons({
  languages,
  value,
  onChange,
  disabled,
}: {
  languages: LanguageInfo[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
      {languages.map((l) => {
        const active = l.code === value;
        const pct = l.total ? Math.round((l.translated / l.total) * 100) : 100;
        return (
          <button
            key={l.code}
            type="button"
            disabled={disabled}
            onClick={() => onChange(l.code)}
            className={cn(
              'relative flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-60',
              active ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
            )}
          >
            <span className="font-semibold text-slate-900">{l.name}</span>
            <span className="text-xs text-slate-500">
              {l.englishName}
              {pct < 100 ? ` · ${t('{percent}% translated', { percent: pct })}` : ''}
            </span>
            {active && <Check size={16} className="absolute right-2.5 top-2.5 text-brand-600" />}
            {l.problems.length > 0 && <AlertTriangle size={14} className="absolute bottom-2.5 right-2.5 text-amber-500" />}
          </button>
        );
      })}
    </div>
  );
}

function NewLanguageDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, apply } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ code: '', name: '', englishName: '' });
  const { submit, saving, errors, formError } = useSubmit();
  const dirty = !!(form.code || form.name || form.englishName);

  const save = async () => {
    const payload = await submit(() => api('i18n.create', form));
    if (!payload) return;
    apply(payload);
    toast.success(t('Language file created'), `${form.code.trim().toLowerCase()}.txt`);
    void api('i18n.openFile', form.code.trim().toLowerCase());
    setForm({ code: '', name: '', englishName: '' });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      icon={Languages}
      title={t('Add a new language')}
      description={t('A new language file is created with every English text. Write the translations after the "=" signs.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t('Create language file')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-4">
          <Field label={t('Language code')} required error={errors.code} hint={t('2 or 3 letters, e.g. uz, vi')}>
            <Input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="uz" maxLength={8} />
          </Field>
          <Field label={t('Name in that language')} required error={errors.name} className="col-span-2">
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="O‘zbekcha" />
          </Field>
        </div>
        <Field label={t('Name in English')} hint={t('Optional')}>
          <Input value={form.englishName} onChange={(e) => setForm((f) => ({ ...f, englishName: e.target.value }))} placeholder="Uzbek" />
        </Field>
        <Hint icon={FileText}>{t('The file opens in Notepad. Translate the texts, save the file, then press “Reload language files”.')}</Hint>
      </div>
    </Modal>
  );
}

export function LanguageCard() {
  const { t, payload, apply, language } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const current = payload.languages.find((l) => l.code === language);
  const missing = current ? current.total - current.translated : 0;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(t('Something went wrong'), errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title={t('Language')} icon={Languages} className="xl:col-span-2">
      <div className="space-y-4">
        <LanguageButtons
          languages={payload.languages}
          value={language}
          disabled={busy === 'switch'}
          onChange={(code) =>
            void run('switch', async () => {
              apply(await api('i18n.setLanguage', code));
            })
          }
        />

        {current && current.problems.length > 0 && (
          <Hint tone="warn" icon={AlertTriangle}>
            <b>{t('Some lines of {file} could not be used:', { file: `${current.code}.txt` })}</b>
            <ul className="mt-1 list-disc pl-5">
              {current.problems.slice(0, 6).map((p, i) => (
                <li key={i}>
                  {p.line ? `${t('Line {line}', { line: p.line })}: ` : ''}
                  {t(p.message, p.params)}
                </li>
              ))}
            </ul>
          </Hint>
        )}
        {payload.badFileNames.length > 0 && (
          <Hint tone="warn" icon={AlertTriangle}>
            {t('These files in the languages folder are not used because their name is not a language code: {files}. Rename them, for example to uz.txt.', {
              files: payload.badFileNames.join(', '),
            })}
          </Hint>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button icon={FilePen} onClick={() => void api('i18n.openFile', language)} disabled={!current?.file}>
            {t('Edit this language file')}
          </Button>
          <Button
            icon={RefreshCw}
            loading={busy === 'reload'}
            onClick={() =>
              void run('reload', async () => {
                apply(await api('i18n.reload'));
                toast.success(t('Language files reloaded'));
              })
            }
          >
            {t('Reload language files')}
          </Button>
          <Button icon={Plus} onClick={() => setCreating(true)}>
            {t('Add a new language…')}
          </Button>
          {current && !current.builtin && missing > 0 && (
            <Button
              icon={ListPlus}
              loading={busy === 'missing'}
              onClick={() =>
                void run('missing', async () => {
                  const result = await api('i18n.addMissing', language);
                  apply(result.payload);
                  toast.success(t('Texts added to the file: {count}', { count: result.added }));
                })
              }
            >
              {t('Add missing texts to the file ({count})', { count: missing })}
            </Button>
          )}
          <Button variant="ghost" icon={FolderOpen} onClick={() => void api('i18n.openFolder')}>
            {t('Open languages folder')}
          </Button>
        </div>
        <p className="text-sm text-slate-500">
          {t('Language files are simple text files on this computer, one line per text: English text = translation. They work without internet. See Help → Languages.')}
        </p>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <span>{t('Settings file of this computer')}:</span>
          <code className="break-all rounded bg-white px-2 py-0.5 text-xs text-slate-700 ring-1 ring-slate-200">{payload.configPath}</code>
          <Button size="sm" variant="ghost" icon={FileText} onClick={() => void api('i18n.openConfig')}>
            {t('Open settings file')}
          </Button>
        </div>
      </div>
      <NewLanguageDialog open={creating} onClose={() => setCreating(false)} />
    </Card>
  );
}
