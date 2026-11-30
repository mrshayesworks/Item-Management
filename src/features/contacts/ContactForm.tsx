import type { Contact, ContactRole } from '@shared/types';
import { UserPlus, UserRoundPen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input, SegmentedControl, Textarea } from '@/components/ui/Form';
import { CancelButton, Modal } from '@/components/ui/Overlay';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { FormError, SimilarNames, useSubmit } from '../shared/forms';

interface ContactFormProps {
  open: boolean;
  onClose: () => void;
  contact?: Contact | null;
  initialName?: string;
  defaultRole?: ContactRole;
  onSaved?: (contact: Contact) => void;
}

const empty = (name = '', role: ContactRole = 'buyer') => ({ name, role, company: '', job: '', phone: '', address: '', notes: '' });

export function ContactForm({ open, onClose, contact, initialName, defaultRole = 'buyer', onSaved }: ContactFormProps) {
  const t = useT();
  const [form, setForm] = useState(empty());
  const initial = useRef(form);
  const { submit, saving, errors, formError, reset } = useSubmit();

  useEffect(() => {
    if (!open) return;
    const start = contact
      ? {
          name: contact.name,
          role: contact.role,
          company: contact.company ?? '',
          job: contact.job ?? '',
          phone: contact.phone ?? '',
          address: contact.address ?? '',
          notes: contact.notes ?? '',
        }
      : empty(initialName ?? '', defaultRole);
    setForm(start);
    initial.current = start;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contact, initialName, defaultRole]);

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial.current);

  const save = async () => {
    const saved = await submit(
      (force) =>
        contact ? api('contacts.update', { id: contact.id, input: { ...form, force } }) : api('contacts.create', { ...form, force }),
      contact ? t('Contact updated') : t('Contact added'),
    );
    if (saved) {
      onSaved?.(saved);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty}
      icon={contact ? UserRoundPen : UserPlus}
      title={contact ? t('Edit contact') : t('New contact')}
      description={t('A buyer (customer) or a seller (supplier) you do business with.')}
      footer={
        <>
          <FormError message={formError} />
          <CancelButton />
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {contact ? t('Save changes') : t('Add contact')}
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
        <Field label={t('Name')} required error={errors.name}>
          <Input value={form.name} onChange={(e) => set({ name: e.target.value })} invalid={!!errors.name} placeholder={t('Person or company name')} />
          <SimilarNames kind="contacts" name={form.name} excludeId={contact?.id} />
        </Field>
        <Field label={t('This contact is a…')} error={errors.role}>
          <SegmentedControl<ContactRole>
            value={form.role}
            onChange={(role) => set({ role })}
            options={[
              { value: 'buyer', label: t('Buyer (customer)') },
              { value: 'seller', label: t('Seller (supplier)') },
              { value: 'both', label: t('Both') },
            ]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('Company')} error={errors.company}>
            <Input value={form.company} onChange={(e) => set({ company: e.target.value })} invalid={!!errors.company} placeholder={t('Shop or company name')} />
          </Field>
          <Field label={t('Phone')} error={errors.phone}>
            <Input value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+1 555 0100" />
          </Field>
        </div>
        <Field label={t('Job')} error={errors.job}>
          <Input value={form.job} onChange={(e) => set({ job: e.target.value })} placeholder={t('e.g. Vegetable supplier, Teacher, Event planner')} />
        </Field>
        <Field label={t('Address')} error={errors.address}>
          <Input value={form.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label={t('Notes')} error={errors.notes}>
          <Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
