import type { AuthStatus, LoginInput } from '@shared/types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, onLoggedOut } from './api';

interface AuthValue {
  /** null while the program asks the main process. */
  status: AuthStatus | null;
  login: (input: LoginInput) => Promise<AuthStatus>;
  logout: () => Promise<void>;
  setStatus: (status: AuthStatus) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    api('auth.status')
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {
        if (!cancelled) setStatus({ loggedIn: false, username: 'admin', defaultPassword: false, keepDefault: false, firstStart: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // An action was refused because nobody is logged in: show the login screen.
  useEffect(() => onLoggedOut(() => setStatus((s) => (s ? { ...s, loggedIn: false } : s))), []);

  const login = useCallback(async (input: LoginInput) => {
    const s = await api('auth.login', input);
    setStatus(s);
    return s;
  }, []);

  const logout = useCallback(async () => {
    const s = await api('auth.logout');
    window.location.hash = '#/';
    setStatus(s);
  }, []);

  const value = useMemo(() => ({ status, login, logout, setStatus }), [status, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
