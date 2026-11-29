'use client';

import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, type PageResult, type QueryParams } from '@/lib/api';

interface UseApiQueryOptions {
  params?: QueryParams;
  enabled?: boolean;
  staleTime?: number;
}

export function useApiQuery<T>(key: QueryKey, endpoint: string | null, options: UseApiQueryOptions = {}) {
  return useQuery<T, Error>({
    queryKey: [...key, options.params ?? {}],
    queryFn: () => api.get<T>(endpoint as string, options.params),
    enabled: Boolean(endpoint) && options.enabled !== false,
    staleTime: options.staleTime ?? 30_000,
    retry: 1,
  });
}

export function usePagedQuery<T>(
  key: string,
  endpoint: string,
  params: QueryParams,
  enabled = true,
) {
  return useQuery<PageResult<T>, Error>({
    queryKey: [key, 'paged', params],
    queryFn: () => api.getPage<T>(endpoint, params),
    enabled,
    staleTime: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
  });
}

export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
