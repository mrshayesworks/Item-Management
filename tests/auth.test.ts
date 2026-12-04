import { beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../electron/db/database';
import { createHandlers, type HandlerContext } from '../electron/handlers';
import { authStatus, changePassword, exportUsers, importUsers, keepDefaultPassword, login, resetPassword } from '../electron/services/auth';
import { hashPassword, verifyPassword } from '../electron/services/passwords';
import { expectAppError, newDb } from './helpers';

let db: AppDatabase;

beforeEach(async () => {
  db = await newDb();
});

describe('login', () => {
  it('starts with the user admin and the password admin123, which is never saved as text', () => {
    expect(authStatus(db, null)).toEqual({ loggedIn: false, username: 'admin', defaultPassword: true, keepDefault: false, firstStart: true });
    const hash = String(db.value('SELECT password_hash FROM users'));
    expect(hash).not.toContain('admin123');
    expect(verifyPassword('admin123', hash)).toBe(true);
    expect(verifyPassword('admin124', hash)).toBe(false);
    expect(hashPassword('admin123')).not.toBe(hash); // a new salt each time
  });

  it('refuses a wrong user name or password, and accepts the right ones (user name in any case)', () => {
    expectAppError(() => login(db, { username: 'admin', password: 'wrong' }), 'VALIDATION');
    expectAppError(() => login(db, { username: 'boss', password: 'admin123' }), 'VALIDATION');
    const empty = expectAppError(() => login(db, { username: '', password: '' }), 'VALIDATION');
    expect(Object.keys(empty.fields ?? {})).toEqual(['username', 'password']);
    const session = login(db, { username: ' Admin ', password: 'admin123' });
    expect(authStatus(db, session)).toMatchObject({ loggedIn: true, username: 'admin', firstStart: false });
  });

  it('changes the password: the current one is needed, the new one twice and at least 4 characters', () => {
    const session = login(db, { username: 'admin', password: 'admin123' });
    const fields = (input: { currentPassword: string; newPassword: string; repeatPassword: string }) =>
      Object.keys(expectAppError(() => changePassword(db, session, input), 'VALIDATION').fields ?? {});
    expect(fields({ currentPassword: 'nope', newPassword: 'secret1', repeatPassword: 'secret1' })).toEqual(['currentPassword']);
    expect(fields({ currentPassword: 'admin123', newPassword: 'abc', repeatPassword: 'abc' })).toEqual(['newPassword']);
    expect(fields({ currentPassword: 'admin123', newPassword: 'secret1', repeatPassword: 'secret2' })).toEqual(['repeatPassword']);
    changePassword(db, session, { currentPassword: 'admin123', newPassword: 'secret1', repeatPassword: 'secret1' });
    expect(authStatus(db, session)).toMatchObject({ defaultPassword: false });
    expectAppError(() => login(db, { username: 'admin', password: 'admin123' }), 'VALIDATION');
    expect(login(db, { username: 'admin', password: 'secret1' }).userId).toBe(session.userId);
  });

  it('can keep the default password, and reset a forgotten password to admin123', () => {
    const session = login(db, { username: 'admin', password: 'admin123' });
    keepDefaultPassword(db, session);
    expect(authStatus(db, session)).toMatchObject({ defaultPassword: true, keepDefault: true });
    changePassword(db, session, { currentPassword: 'admin123', newPassword: 'forgotten', repeatPassword: 'forgotten' });
    expect(authStatus(db, session)).toMatchObject({ defaultPassword: false, keepDefault: false });
    resetPassword(db);
    expect(authStatus(db, session)).toMatchObject({ defaultPassword: true });
    login(db, { username: 'admin', password: 'admin123' });
  });

  it('keeps the login when the data is replaced (restore of a backup, erase everything)', async () => {
    const session = login(db, { username: 'admin', password: 'admin123' });
    changePassword(db, session, { currentPassword: 'admin123', newPassword: 'mine2026', repeatPassword: 'mine2026' });
    const fresh = await newDb();
    importUsers(fresh, exportUsers(db));
    expectAppError(() => login(fresh, { username: 'admin', password: 'admin123' }), 'VALIDATION');
    expect(login(fresh, { username: 'admin', password: 'mine2026' }).userId).toBe(session.userId);
  });

  it('refuses every action until somebody is logged in, except what the login screen needs', () => {
    const handlers = createHandlers({ db: () => db, appInfo: () => ({}) } as unknown as HandlerContext);
    const call = (method: string, arg?: unknown) => (handlers as unknown as Record<string, (a?: unknown) => unknown>)[method](arg);
    expectAppError(() => call('contacts.list', {}), 'NOT_LOGGED_IN');
    expectAppError(() => call('settings.update', { businessName: 'x' }), 'NOT_LOGGED_IN');
    expectAppError(() => call('auth.changePassword', { currentPassword: 'admin123', newPassword: 'x1234', repeatPassword: 'x1234' }), 'NOT_LOGGED_IN');
    expect(call('settings.get')).toMatchObject({ onboarded: false });
    expect(call('auth.status')).toMatchObject({ loggedIn: false });
    expectAppError(() => call('auth.login', { username: 'admin', password: 'bad' }), 'VALIDATION');
    expect(call('auth.login', { username: 'admin', password: 'admin123' })).toMatchObject({ loggedIn: true });
    expect(call('contacts.list', {})).toEqual([]);
    expect(call('auth.logout')).toMatchObject({ loggedIn: false });
    expectAppError(() => call('contacts.list', {}), 'NOT_LOGGED_IN');
  });
});
