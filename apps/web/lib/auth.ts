import { asRecord, asString } from './format';
import type { AuthSession, AuthTokens, AuthUser } from './types';

export const STORAGE_KEYS = {
  accessToken: 'accessToken',
  refreshToken: 'refreshToken',
  user: 'user',
} as const;

function read(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage may be blocked; the app still works in memory */
  }
}

function remove(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* no-op */
  }
}

export function getAccessToken(): string | null {
  return read(STORAGE_KEYS.accessToken);
}

export function getRefreshToken(): string | null {
  return read(STORAGE_KEYS.refreshToken);
}

export function storeTokens(accessToken: string, refreshToken?: string | null): void {
  write(STORAGE_KEYS.accessToken, accessToken);
  if (refreshToken) write(STORAGE_KEYS.refreshToken, refreshToken);
}

export function normalizeUser(value: unknown): AuthUser | null {
  if (!value || typeof value !== 'object') return null;
  const record = asRecord(value);
  const organization = asRecord(record.organization);
  const id = asString(record.id);
  const email = asString(record.email);
  const name = asString(record.name);
  if (!id && !email && !name) return null;
  return {
    ...record,
    id,
    email,
    name,
    role: asString(record.role, 'USER'),
    orgName: asString(record.orgName) || asString(organization.name) || null,
    branchName: asString(record.branchName) || null,
    warehouseName: asString(record.warehouseName) || null,
  } as AuthUser;
}

export function getStoredUser(): AuthUser | null {
  const raw = read(STORAGE_KEYS.user);
  if (!raw) return null;
  try {
    return normalizeUser(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function storeSession(session: AuthSession): void {
  storeTokens(session.accessToken, session.refreshToken);
  const user = normalizeUser(session.user);
  write(STORAGE_KEYS.user, JSON.stringify(user ?? session.user));
}

export function storeTokensOnly(tokens: AuthTokens): void {
  storeTokens(tokens.accessToken, tokens.refreshToken);
}

export function clearSession(): void {
  remove(STORAGE_KEYS.accessToken);
  remove(STORAGE_KEYS.refreshToken);
  remove(STORAGE_KEYS.user);
}

export function isAuthenticated(): boolean {
  return Boolean(getAccessToken());
}
