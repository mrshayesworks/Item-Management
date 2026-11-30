import { createContext, type ReactNode } from 'react';

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary';
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

/** Shared by the confirm dialog provider and the modals (kept separate to avoid a circular import). */
export const ConfirmContextBridge = createContext<ConfirmFn | null>(null);
