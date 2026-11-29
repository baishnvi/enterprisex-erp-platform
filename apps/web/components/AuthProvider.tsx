'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { clearSession, getAccessToken, getStoredUser, normalizeUser, storeSession } from '@/lib/auth';
import type { AuthSession, AuthUser } from '@/lib/types';

interface AuthContextValue {
  user: AuthUser | null;
  ready: boolean;
  signIn: (session: AuthSession) => void;
  signOut: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    setUser(getStoredUser());
    setReady(true);
    if (getAccessToken()) {
      api
        .get<unknown>('/auth/me')
        .then((value) => {
          const normalized = normalizeUser(value);
          if (active && normalized) {
            setUser(normalized);
            try {
              window.localStorage.setItem('user', JSON.stringify(normalized));
            } catch {
              /* no-op */
            }
          }
        })
        .catch(() => {
          /* stored profile remains valid if /auth/me is unavailable */
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback((session: AuthSession) => {
    storeSession(session);
    setUser(normalizeUser(session.user));
  }, []);

  const signOut = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const value = await api.get<unknown>('/auth/me');
      const normalized = normalizeUser(value);
      if (normalized) setUser(normalized);
    } catch {
      setUser(getStoredUser());
    }
  }, []);

  const value = useMemo(
    () => ({ user, ready, signIn, signOut, refreshUser }),
    [user, ready, signIn, signOut, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
