import { Eye, EyeOff, FolderOpen, KeyRound, LogIn, Package } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Hint } from '@/components/ui/Display';
import { Field, Input } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';

/** Password box with a button to show what was typed. */
export function PasswordInput({
  id,
  name,
  value,
  onChange,
  invalid,
  autoFocus,
  autoComplete,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
}) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        invalid={invalid}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        className="pr-11"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        title={show ? t('Hide the password') : t('Show the password')}
        aria-label={show ? t('Hide the password') : t('Show the password')}
        className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
      >
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}

function ForgotPasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { data: info } = useQuery(() => (open ? api('app.info') : Promise.resolve(null)), [open]);
  const steps = [
    t('Close the program.'),
    t('Open the data folder of the program (button below).'),
    t('Open the file config.txt with Notepad.'),
    t('On the line resetPassword, change the word no to yes, then save the file.'),
    t('Start the program again. Log in with the user name admin and the password admin123, then choose a new password.'),
  ];
  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={KeyRound}
      title={t('Forgot the password?')}
      description={t('The password can be set back to admin123 on this computer. Your data is kept.')}
      footer={
        <>
          <Button icon={FolderOpen} onClick={() => void api('data.openFolder')}>
            {t('Open the data folder')}
          </Button>
          <CancelButton>{t('Close')}</CancelButton>
        </>
      }
    >
      <ol className="space-y-2">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-[0.95rem] leading-relaxed text-slate-700">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {info && <p className="mt-4 break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-500">{info.dataDir}</p>}
    </Modal>
  );
}

export function LoginScreen() {
  const { t, payload, language, apply } = useI18n();
  const { settings } = useSettings();
  const { status, login } = useAuth();
  const [username, setUsername] = useState(status?.username ?? 'admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login({ username, password });
    } catch (err) {
      setError(errorMessage(err));
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-lg shadow-brand-900/20">
            <Package size={28} strokeWidth={2.2} />
          </div>
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">Item Management</h1>
          {settings.businessName && <p className="mt-1 text-slate-500">{settings.businessName}</p>}
        </div>

        <form className="card space-y-4 p-6" onSubmit={(e) => void submit(e)}>
          <h2 className="text-lg font-semibold text-slate-900">{t('Log in')}</h2>
          {status?.firstStart && (
            <Hint icon={KeyRound}>
              {t('First start: the user name is {user} and the password is {password}. You can change the password after you log in.', {
                user: 'admin',
                password: 'admin123',
              })}
            </Hint>
          )}
          <Field label={t('User name')} htmlFor="login-username">
            <Input id="login-username" name="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
          <Field label={t('Password')} htmlFor="login-password" error={error ?? undefined}>
            <PasswordInput
              id="login-password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              invalid={!!error}
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" icon={LogIn} loading={busy} block>
            {t('Log in')}
          </Button>
          <div className="text-center">
            <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => setHelpOpen(true)}>
              {t('Forgot the password?')}
            </button>
          </div>
        </form>

        {payload.languages.length > 1 && (
          <div className="mt-5 flex flex-wrap justify-center gap-1.5">
            {payload.languages.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => void api('i18n.setLanguage', l.code).then(apply)}
                className={cn(
                  'rounded-full px-3 py-1 text-sm transition',
                  l.code === language ? 'bg-brand-600 font-medium text-white' : 'text-slate-600 hover:bg-white',
                )}
              >
                {l.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <ForgotPasswordDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
