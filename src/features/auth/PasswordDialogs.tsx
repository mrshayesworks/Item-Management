import { KeyRound, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Feedback';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { FormError, useSubmit } from '../shared/forms';
import { PasswordInput } from './LoginScreen';

const DEFAULT_PASSWORD = 'admin123';

/** Change the password (Settings): the current password is needed. */
export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { setStatus } = useAuth();
  const { submit, saving, errors, formError, reset } = useSubmit();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', repeatPassword: '' });

  useEffect(() => {
    if (!open) return;
    reset();
    setForm({ currentPassword: '', newPassword: '', repeatPassword: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = async () => {
    const status = await submit(() => api('auth.changePassword', form), t('Password changed'));
    if (status) {
      setStatus(status);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      icon={KeyRound}
      title={t('Change password')}
      description={t('Use it the next time you log in.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t('Change password')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('Current password')} error={errors.currentPassword}>
          <PasswordInput
            name="currentPassword"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(currentPassword) => setForm((f) => ({ ...f, currentPassword }))}
            invalid={!!errors.currentPassword}
          />
        </Field>
        <NewPasswordFields form={form} setForm={setForm} errors={errors} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function NewPasswordFields({
  form,
  setForm,
  errors,
}: {
  form: { newPassword: string; repeatPassword: string };
  setForm: (fn: (f: { currentPassword: string; newPassword: string; repeatPassword: string }) => typeof f) => void;
  errors: Record<string, string>;
}) {
  const { t } = useI18n();
  return (
    <>
      <Field label={t('New password')} hint={t('At least 4 characters.')} error={errors.newPassword}>
        <PasswordInput
          name="newPassword"
          autoComplete="new-password"
          value={form.newPassword}
          onChange={(newPassword) => setForm((f) => ({ ...f, newPassword }))}
          invalid={!!errors.newPassword}
        />
      </Field>
      <Field label={t('Repeat the new password')} error={errors.repeatPassword}>
        <PasswordInput
          name="repeatPassword"
          autoComplete="new-password"
          value={form.repeatPassword}
          onChange={(repeatPassword) => setForm((f) => ({ ...f, repeatPassword }))}
          invalid={!!errors.repeatPassword}
        />
      </Field>
    </>
  );
}

/**
 * After logging in with the default password: choose your own password, or keep the default one
 * (then the program stops asking; it can still be changed in Settings).
 */
export function DefaultPasswordPrompt() {
  const { t } = useI18n();
  const toast = useToast();
  const { status, setStatus } = useAuth();
  const { submit, saving, errors, formError } = useSubmit();
  const [later, setLater] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [form, setForm] = useState({ currentPassword: DEFAULT_PASSWORD, newPassword: '', repeatPassword: '' });
  const open = !!status?.loggedIn && status.defaultPassword && !status.keepDefault && !later;

  const change = async () => {
    const s = await submit(() => api('auth.changePassword', form), t('Password changed'));
    if (s) setStatus(s);
  };
  const keep = async () => {
    setKeeping(true);
    try {
      setStatus(await api('auth.keepDefault'));
    } catch (err) {
      toast.error(t('Could not save'), errorMessage(err));
    } finally {
      setKeeping(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setLater(true)}
      size="sm"
      icon={ShieldCheck}
      title={t('Change the default password?')}
      description={t('You logged in with the default password admin123. Anyone who knows it can open your data.')}
      footer={
        <>
          <FormError message={formError} />
          <Button loading={keeping} onClick={() => void keep()} data-action="keep-default-password">
            {t('Keep admin123')}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void change()}>
            {t('Change password')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void change();
        }}
      >
        <NewPasswordFields form={form} setForm={setForm} errors={errors} />
        <p className="text-sm text-slate-500">{t('You can also change it later in Settings & backup.')}</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
