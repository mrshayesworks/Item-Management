import { isMutation, type ApiArgs, type ApiErrorPayload, type ApiMethod, type ApiResponse, type ApiResult } from '@shared/api';

declare global {
  interface Window {
    itemApi?: {
      call(method: string, arg?: unknown): Promise<ApiResponse<unknown>>;
      platform: string;
    };
  }
}

/** Error returned by the main process, with a message that can be shown to the user. */
export class ApiError extends Error {
  readonly code: ApiErrorPayload['code'];
  readonly fields: Record<string, string>;
  readonly duplicates: { id: number; label: string }[];

  constructor(payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiError';
    this.code = payload.code;
    this.fields = payload.fields ?? {};
    this.duplicates = payload.duplicates ?? [];
  }
}

// ---- "data changed" notifications: every screen reloads its data after any save/delete.
const listeners = new Set<() => void>();
let version = 0;

export function subscribeDataChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDataVersion(): number {
  return version;
}

export function notifyDataChanged(): void {
  version += 1;
  listeners.forEach((l) => l());
}

// ---- "logged out" notifications: the main process refused an action because nobody is logged in.
const loggedOutListeners = new Set<() => void>();

export function onLoggedOut(listener: () => void): () => void {
  loggedOutListeners.add(listener);
  return () => {
    loggedOutListeners.delete(listener);
  };
}

/** Calls an operation in the main process (fully typed). */
export async function api<M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<Awaited<ApiResult<M>>> {
  const bridge = window.itemApi;
  if (!bridge) {
    throw new ApiError({ code: 'INTERNAL', message: 'This screen only works inside the Item-Management program.' });
  }
  const response = await bridge.call(method, args[0]);
  if (!response.ok) {
    if (response.error.code === 'NOT_LOGGED_IN') loggedOutListeners.forEach((l) => l());
    throw new ApiError(response.error);
  }
  if (isMutation(method)) notifyDataChanged();
  return response.data as Awaited<ApiResult<M>>;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
