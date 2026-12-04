import type { AuthStatus, ChangePasswordInput, LoginInput } from '../../shared/types';
import type { AppDatabase } from '../db/database';
import { AppError, Validator, nowIso, tr } from './common';
import { DEFAULT_PASSWORD, DEFAULT_USERNAME, hashPassword, verifyPassword } from './passwords';

/** The logged-in user of this window (kept in the main process only). */
export interface Session {
  userId: number;
}

interface UserRow {
  id: number;
  username: string;
  username_key: string;
  password_hash: string;
  default_password: number;
  keep_default: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

const MIN_PASSWORD = 4;
const MAX_PASSWORD = 100;

const userKey = (name: string) => name.trim().toLowerCase();

function firstUser(db: AppDatabase): UserRow | null {
  return db.get<UserRow>('SELECT * FROM users ORDER BY id LIMIT 1') ?? null;
}

/** Makes sure there is a user to log in with (the default one when there is none). */
export function ensureDefaultUser(db: AppDatabase): void {
  if (firstUser(db)) return;
  const now = nowIso();
  db.transaction(() => {
    db.run(
      `INSERT INTO users (username, username_key, password_hash, default_password, keep_default, created_at, updated_at)
       VALUES (?, ?, ?, 1, 0, ?, ?)`,
      [DEFAULT_USERNAME, userKey(DEFAULT_USERNAME), hashPassword(DEFAULT_PASSWORD), now, now],
    );
  });
}

export function sessionUser(db: AppDatabase, session: Session | null): UserRow | null {
  return session ? db.get<UserRow>('SELECT * FROM users WHERE id = ?', [session.userId]) ?? null : null;
}

export function authStatus(db: AppDatabase, session: Session | null): AuthStatus {
  const current = sessionUser(db, session);
  const user = current ?? firstUser(db);
  const everLoggedIn = Number(db.value('SELECT COUNT(*) FROM users WHERE last_login_at IS NOT NULL')) > 0;
  return {
    loggedIn: !!current,
    username: user?.username ?? DEFAULT_USERNAME,
    defaultPassword: user?.default_password === 1,
    keepDefault: user?.keep_default === 1,
    firstStart: !everLoggedIn,
  };
}

export function login(db: AppDatabase, input: LoginInput): Session {
  const username = typeof input?.username === 'string' ? input.username : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  if (!username.trim() || !password) {
    const v = new Validator();
    if (!username.trim()) v.fail('username', tr('Please fill in "{label}".', { label: tr('User name') }));
    if (!password) v.fail('password', tr('Please fill in "{label}".', { label: tr('Password') }));
    v.check();
  }
  const user = db.get<UserRow>('SELECT * FROM users WHERE username_key = ?', [userKey(username)]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new AppError('VALIDATION', tr('The user name or the password is not correct.'), { password: tr('Check the password and try again.') });
  }
  db.transaction(() => {
    db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [nowIso(), user.id]);
  });
  return { userId: user.id };
}

export function changePassword(db: AppDatabase, session: Session, input: ChangePasswordInput): void {
  const user = sessionUser(db, session);
  if (!user) throw new AppError('NOT_LOGGED_IN', tr('Please log in again.'));
  const v = new Validator();
  const current = typeof input?.currentPassword === 'string' ? input.currentPassword : '';
  const next = typeof input?.newPassword === 'string' ? input.newPassword : '';
  const repeat = typeof input?.repeatPassword === 'string' ? input.repeatPassword : '';
  if (!verifyPassword(current, user.password_hash)) v.fail('currentPassword', tr('The current password is not correct.'));
  if (next.length < MIN_PASSWORD) v.fail('newPassword', tr('The new password needs at least {count} characters.', { count: MIN_PASSWORD }));
  else if (next.length > MAX_PASSWORD) v.fail('newPassword', tr('The new password is too long.'));
  else if (next.trim() !== next) v.fail('newPassword', tr('The password cannot start or end with a space.'));
  if (!v.errors.newPassword && repeat !== next) v.fail('repeatPassword', tr('The two new passwords are not the same.'));
  v.check();
  const now = nowIso();
  db.transaction(() => {
    db.run('UPDATE users SET password_hash = ?, default_password = ?, keep_default = 0, updated_at = ? WHERE id = ?', [
      hashPassword(next),
      next === DEFAULT_PASSWORD ? 1 : 0,
      now,
      user.id,
    ]);
  });
}

/** The user keeps the default password: the program stops asking to change it. */
export function keepDefaultPassword(db: AppDatabase, session: Session): void {
  const user = sessionUser(db, session);
  if (!user) throw new AppError('NOT_LOGGED_IN', tr('Please log in again.'));
  db.transaction(() => {
    db.run('UPDATE users SET keep_default = 1, updated_at = ? WHERE id = ?', [nowIso(), user.id]);
  });
}

/** Forgotten password (asked in config.txt): the first user gets the default password again. */
export function resetPassword(db: AppDatabase): void {
  ensureDefaultUser(db);
  const user = firstUser(db) as UserRow;
  db.transaction(() => {
    db.run('UPDATE users SET password_hash = ?, default_password = 1, keep_default = 0, updated_at = ? WHERE id = ?', [
      hashPassword(DEFAULT_PASSWORD),
      nowIso(),
      user.id,
    ]);
  });
}

/** The users of a data file, to keep the login when the data is replaced (restore, erase). */
export function exportUsers(db: AppDatabase): UserRow[] {
  try {
    return db.all<UserRow>('SELECT * FROM users ORDER BY id');
  } catch {
    return [];
  }
}

export function importUsers(db: AppDatabase, users: UserRow[]): void {
  if (!users.length) return;
  db.transaction(() => {
    db.run('DELETE FROM users');
    for (const u of users) {
      db.run(
        `INSERT INTO users (id, username, username_key, password_hash, default_password, keep_default, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [u.id, u.username, u.username_key, u.password_hash, u.default_password, u.keep_default, u.last_login_at, u.created_at, u.updated_at],
      );
    }
  });
}
