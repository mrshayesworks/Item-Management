import type { Settings } from '@shared/types';
import {
  AlertTriangle,
  ArchiveRestore,
  Building2,
  DatabaseBackup,
  FolderOpen,
  HardDriveDownload,
  Info,
  KeyRound,
  LogOut,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Usb,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge, Card, Hint, PageHeader } from '@/components/ui/Display';
import { LoadingBlock, useConfirm, useToast } from '@/components/ui/Feedback';
import { Field, Input, SegmentedControl, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useAuth } from '@/lib/auth';
import { useQuery } from '@/lib/hooks';
import { useFormat, useI18n } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { ChangePasswordDialog } from '../auth/PasswordDialogs';
import { CurrenciesCard } from './CurrenciesCard';
import { LanguageCard } from './LanguageCard';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsPage() {
  const { settings, update, reload: reloadSettings } = useSettings();
  const { t } = useI18n();
  const f = useFormat();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: info } = useQuery(() => api('app.info'), []);
  const { data: backups } = useQuery(() => api('backup.list'), []);
  const [biz, setBiz] = useState({
    businessName: settings.businessName,
    businessPhone: settings.businessPhone,
    businessAddress: settings.businessAddress,
  });
  const [savingBiz, setSavingBiz] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const { status, logout } = useAuth();

  useEffect(() => {
    setBiz({
      businessName: settings.businessName,
      businessPhone: settings.businessPhone,
      businessAddress: settings.businessAddress,
    });
  }, [settings.businessName, settings.businessPhone, settings.businessAddress]);

  const saveBiz = async () => {
    setSavingBiz(true);
    try {
      await update(biz);
      toast.success(t('Settings saved'));
    } catch (err) {
      toast.error(t('Could not save'), errorMessage(err));
    } finally {
      setSavingBiz(false);
    }
  };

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

  const restore = (path?: string, when?: string) =>
    run('restore', async () => {
      const ok = await confirm({
        title: t('Restore this backup?'),
        message: when
          ? t('Your current data will be replaced by the backup of {date}. A safety copy of your current data is made first, so you can go back if needed.', { date: when })
          : t('Your current data will be replaced by the backup you choose. A safety copy of your current data is made first, so you can go back if needed.'),
        confirmText: t('Restore'),
      });
      if (!ok) return;
      const result = await api('backup.restore', { path });
      if (result.restored) {
        toast.success(t('Backup restored'));
        setTimeout(() => {
          window.location.hash = '#/';
          window.location.reload();
        }, 600);
      }
    });

  const sizes: { value: Settings['textSize']; label: string }[] = [
    { value: 'normal', label: t('Normal') },
    { value: 'large', label: t('Large') },
    { value: 'xlarge', label: t('Extra large') },
  ];

  return (
    <>
      <PageHeader title={t('Settings & backup')} subtitle={t('Language, your business details, display and the safety of your data.')} icon={SettingsIcon} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <LanguageCard />

        <div className="space-y-5">
        <Card title={t('Business')} icon={Building2}>
          <div className="space-y-4">
            <Field label={t('Business name')} hint={t('Shown at the top left of the window')}>
              <Input value={biz.businessName} onChange={(e) => setBiz((b) => ({ ...b, businessName: e.target.value }))} placeholder={t('My business')} />
            </Field>
            <Field label={t('Phone')} hint={t('Optional')}>
              <Input
                value={biz.businessPhone}
                maxLength={60}
                onChange={(e) => setBiz((b) => ({ ...b, businessPhone: e.target.value }))}
              />
            </Field>
            <Field label={t('Address')} hint={t('Optional')}>
              <Textarea
                rows={2}
                value={biz.businessAddress}
                maxLength={300}
                onChange={(e) => setBiz((b) => ({ ...b, businessAddress: e.target.value }))}
              />
            </Field>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
              <span>{t('The name, phone and address are printed at the top of sale receipts.')}</span>
              <Button variant="primary" icon={Save} loading={savingBiz} onClick={() => void saveBiz()}>
                {t('Save')}
              </Button>
            </div>
          </div>
        </Card>
        <CurrenciesCard />
        </div>

        <div className="space-y-5">
          <Card title={t('Login')} icon={KeyRound}>
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">{t('User name')}</dt>
                <dd className="font-medium text-slate-800">{status?.username}</dd>
              </dl>
              {status?.defaultPassword && (
                <Hint tone="warn" icon={AlertTriangle}>
                  {t('You still use the default password admin123. Anyone who knows it can open your data.')}
                </Hint>
              )}
              <div className="flex flex-wrap gap-2">
                <Button icon={KeyRound} onClick={() => setPasswordOpen(true)}>
                  {t('Change password')}
                </Button>
                <Button variant="ghost" icon={LogOut} onClick={() => void logout()}>
                  {t('Log out')}
                </Button>
              </div>
            </div>
          </Card>
          <Card title={t('Display')} icon={Type}>
            <Field label={t('Text size')} hint={t('Makes all text and buttons bigger and easier to read.')}>
              <SegmentedControl
                value={settings.textSize}
                onChange={(textSize) => void update({ textSize }).catch((err) => toast.error(t('Could not save'), errorMessage(err)))}
                options={sizes}
              />
            </Field>
          </Card>
          <Card title={t('About')} icon={Info}>
            {!info ? (
              <LoadingBlock />
            ) : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">{t('Version')}</dt>
                <dd className="text-slate-800">Item Management {info.version}</dd>
                <dt className="text-slate-500">{t('Engine')}</dt>
                <dd className="text-slate-800">
                  Electron {info.electron} · Chromium {info.chrome.split('.')[0]}
                </dd>
                <dt className="text-slate-500">{t('System')}</dt>
                <dd className="text-slate-800">
                  {info.platform} {info.osRelease}
                </dd>
                <dt className="text-slate-500">{t('Data size')}</dt>
                <dd className="text-slate-800">{formatSize(info.dbSize)}</dd>
                <dt className="text-slate-500">{t('Internet')}</dt>
                <dd className="text-slate-800">{t('Not used (works offline)')}</dd>
              </dl>
            )}
          </Card>
        </div>

        <Card title={t('Your data and backups')} icon={ShieldCheck} className="xl:col-span-2">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-inset ring-emerald-200">
                <ShieldCheck size={20} className="mt-0.5 shrink-0 text-emerald-600" />
                <div>
                  {t(
                    'Everything is saved automatically on this computer after every change. An automatic backup copy is also made every day (the last 30 days are kept). For extra safety, save a copy to a USB stick from time to time.',
                  )}
                </div>
              </div>
              {info && (
                <div className="text-sm">
                  <div className="text-slate-500">{t('Data folder')}</div>
                  <div className="mt-1 break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">{info.dataDir}</div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  icon={DatabaseBackup}
                  loading={busy === 'backup'}
                  onClick={() =>
                    void run('backup', async () => {
                      await api('backup.create');
                      toast.success(t('Backup created'));
                    })
                  }
                >
                  {t('Back up now')}
                </Button>
                <Button
                  icon={Usb}
                  loading={busy === 'saveas'}
                  onClick={() =>
                    void run('saveas', async () => {
                      const r = await api('backup.saveAs');
                      if (r) toast.success(t('Copy saved'), r.path);
                    })
                  }
                >
                  {t('Save a copy to…')}
                </Button>
                <Button icon={ArchiveRestore} loading={busy === 'restore'} onClick={() => void restore()}>
                  {t('Restore from a file…')}
                </Button>
                <Button variant="ghost" icon={FolderOpen} onClick={() => void api('data.openFolder')}>
                  {t('Open data folder')}
                </Button>
              </div>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">{t('Backups on this computer')}</span>
                <Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => void api('backup.openFolder')}>
                  {t('Open folder')}
                </Button>
              </div>
              {!backups ? (
                <LoadingBlock />
              ) : backups.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">{t('No backups yet.')}</p>
              ) : (
                <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {backups.slice(0, 40).map((b) => (
                    <li key={b.path} className="flex items-center gap-3 px-4 py-2.5">
                      <HardDriveDownload size={17} className="shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800">{f.dateTime(b.createdAt)}</div>
                        <div className="text-xs text-slate-500">{formatSize(b.size)}</div>
                      </div>
                      <Badge tone={b.kind === 'auto' ? 'gray' : b.kind === 'manual' ? 'brand' : 'amber'}>
                        {b.kind === 'auto' ? t('Daily') : b.kind === 'manual' ? t('Manual') : t('Safety copy')}
                      </Badge>
                      <Button size="sm" onClick={() => void restore(b.path, f.dateTime(b.createdAt))}>
                        {t('Restore')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>

        {info?.isEmpty && (
          <Card title={t('Practice with sample data')} icon={Sparkles}>
            <p className="mb-4 text-sm text-slate-600">
              {t('Fill the program with an example business (a café with catering and cakes) to see how everything works. You can erase it later with “Erase all data”.')}
            </p>
            <Button
              icon={Sparkles}
              loading={busy === 'demo'}
              onClick={() =>
                void run('demo', async () => {
                  await api('data.seedDemo');
                  await reloadSettings();
                  toast.success(t('Sample data added'));
                })
              }
            >
              {t('Load sample data')}
            </Button>
          </Card>
        )}

        <Card title={t('Erase all data')} icon={AlertTriangle} className={cn(!info?.isEmpty && 'xl:col-span-2')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-2xl text-sm text-slate-600">
              {t('Deletes all materials, services, contacts, sales and payments, for example to remove the sample data. A safety copy is made first and can be restored from the list above.')}
            </p>
            <Button variant="danger" icon={Trash2} onClick={() => setEraseOpen(true)}>
              {t('Erase all data…')}
            </Button>
          </div>
        </Card>
      </div>
      <EraseDialog open={eraseOpen} onClose={() => setEraseOpen(false)} />
      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}

function EraseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  const erase = async () => {
    setBusy(true);
    try {
      await api('data.reset', { confirm: text });
      toast.success(t('All data erased'));
      setTimeout(() => {
        window.location.hash = '#/';
        window.location.reload();
      }, 500);
    } catch (err) {
      toast.error(t('Not erased'), errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      icon={AlertTriangle}
      iconTone="danger"
      title={t('Erase all data?')}
      footer={
        <>
          <CancelButton />
          <Button variant="danger" icon={Trash2} disabled={text !== 'DELETE'} loading={busy} onClick={() => void erase()}>
            {t('Erase everything')}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-slate-600">{t('All records will be deleted. A safety copy is made first. To confirm, type DELETE in capital letters:')}</p>
      <Input className="mt-3" value={text} onChange={(e) => setText(e.target.value)} placeholder="DELETE" />
    </Modal>
  );
}
