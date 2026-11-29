import axios, {
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { clearSession, getAccessToken, getRefreshToken, storeTokens } from './auth';
import { asNumber, asRecord, asString } from './format';
import type { ApiMeta, AuthTokens } from './types';

const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: unknown;
}

interface Envelope<T> {
  success?: boolean;
  data?: T;
  error?: ApiErrorBody;
  meta?: ApiMeta;
}

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(
    message: string,
    code = 'REQUEST_FAILED',
    status?: number,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface PageResult<T> {
  items: T[];
  meta: ApiMeta;
}

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean; _skipRefresh?: boolean };

const http = axios.create({
  baseURL,
  timeout: 20_000,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

http.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await axios.post<Envelope<AuthTokens>>(
          `${baseURL}/auth/refresh`,
          { refreshToken },
          { headers: { 'Content-Type': 'application/json' }, timeout: 15_000 },
        );
        const body = response.data;
        if (!body || body.success === false || !body.data?.accessToken) {
          throw new Error('Refresh rejected');
        }
        storeTokens(body.data.accessToken, body.data.refreshToken);
        return body.data.accessToken;
      } catch {
        clearSession();
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

http.interceptors.response.use(
  (response: AxiosResponse) => {
    const body = response.data as Envelope<unknown> | null;
    if (body && typeof body === 'object' && 'success' in body) {
      if (body.success === false) {
        throw new ApiRequestError(
          body.error?.message || 'The request could not be completed',
          body.error?.code || 'API_ERROR',
          response.status,
          body.error?.details,
          body.meta?.requestId,
        );
      }
      const data = body.data;
      if (data && (typeof data === 'object' || typeof data === 'function')) {
        try {
          Object.defineProperty(data, '__meta', {
            value: body.meta ?? {},
            enumerable: false,
            configurable: true,
            writable: true,
          });
        } catch {
          /* frozen values are fine; pagination simply falls back to defaults */
        }
      }
      response.data = data;
    }
    return response;
  },
  async (error: unknown) => {
    const axiosError = error as {
      config?: RetriableConfig;
      response?: { status?: number; data?: Envelope<unknown> };
      message?: string;
    };
    const config = axiosError.config;

    if (
      axiosError.response?.status === 401 &&
      config &&
      !config._retry &&
      !config._skipRefresh &&
      !config.url?.includes('/auth/refresh') &&
      !config.url?.includes('/auth/login')
    ) {
      config._retry = true;
      const token = await refreshAccessToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
        return http.request<unknown, AxiosResponse<unknown>>(config);
      }
    }

    const body = axiosError.response?.data;
    throw new ApiRequestError(
      body?.error?.message || axiosError.message || 'Unable to reach the server',
      body?.error?.code || 'REQUEST_FAILED',
      axiosError.response?.status,
      body?.error?.details,
      body?.meta?.requestId,
    );
  },
);

function hiddenMeta(data: unknown): Record<string, unknown> {
  if (data && (typeof data === 'object' || typeof data === 'function')) {
    return asRecord((data as { __meta?: unknown }).__meta);
  }
  return {};
}

function normalizePage<T>(data: unknown): PageResult<T> {
  const record = asRecord(data);
  const metaRecord = { ...hiddenMeta(data), ...asRecord(record.meta) };
  const itemsSource = Array.isArray(data)
    ? data
    : Array.isArray(record.items)
      ? record.items
      : Array.isArray(record.data)
        ? record.data
        : [];
  const items = itemsSource as T[];
  const total = asNumber(metaRecord.total ?? metaRecord.count, items.length);
  return {
    items,
    meta: {
      requestId: asString(metaRecord.requestId) || undefined,
      total,
      page: asNumber(metaRecord.page, 1),
      limit: asNumber(metaRecord.limit, items.length || 10),
      totalPages: asNumber(metaRecord.totalPages, Math.max(1, Math.ceil(total / Math.max(1, asNumber(metaRecord.limit, 10))))),
    },
  };
}

function unwrap<T>(response: unknown): T {
  const record = asRecord(response);
  return (record.data === undefined ? response : record.data) as T;
}

export const api = {
  get: <T>(url: string, params?: QueryParams): Promise<T> =>
    http.get(url, { params }).then((response) => unwrap<T>(response)),
  post: <T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> =>
    http.post(url, body, config).then((response) => unwrap<T>(response)),
  patch: <T>(url: string, body?: unknown): Promise<T> =>
    http.patch(url, body).then((response) => unwrap<T>(response)),
  delete: <T>(url: string): Promise<T> =>
    http.delete(url).then((response) => unwrap<T>(response)),
  getPage: <T>(url: string, params?: QueryParams): Promise<PageResult<T>> =>
    http.get(url, { params }).then((response) => normalizePage<T>(unwrap<unknown>(response))),
  client: http,
};

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export default api;
