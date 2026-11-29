import type { ChartPoint, KpiData } from './types';

export function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function formatMoney(value: unknown, currency = 'USD'): string {
  const amount = asNumber(value);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function formatCompact(value: unknown): string {
  const amount = asNumber(value);
  try {
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(amount);
  } catch {
    return String(amount);
  }
}

export function formatDate(value: unknown): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(asString(value));
  if (Number.isNaN(date.getTime())) return asString(value) || '—';
  try {
    return new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatDateTime(value: unknown): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(asString(value));
  if (Number.isNaN(date.getTime())) return asString(value) || '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function initials(name: unknown): string {
  const parts = asString(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EX';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function humanize(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function pick(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function toKpi(item: unknown, index: number): KpiData | null {
  if (typeof item !== 'object' || item === null) return null;
  const record = asRecord(item);
  const label = asString(pick(record, ['label', 'name', 'title', 'key']), `Metric ${index + 1}`);
  const value = pick(record, ['value', 'amount', 'total', 'count', 'balance', 'quantity']);
  if (value === undefined) return null;
  return {
    label: humanize(label),
    value: typeof value === 'number' ? value : asString(value),
    change: pick(record, ['change', 'delta', 'changePercent', 'trend']) as KpiData['change'],
    hint: asString(pick(record, ['hint', 'description', 'subtitle']), '') || undefined,
  };
}

const NON_KPI_KEYS = new Set([
  'generatedat', 'requestid', 'timestamp', 'id', 'source', 'status', 'code', 'period',
]);

function isKpiPrimitive(value: unknown): value is string | number {
  return typeof value === 'number' || (typeof value === 'string' && value.trim().length > 0);
}

/** Pull KPI cards out of the deliberately flexible report response shapes. */
export function extractKpis(data: unknown, limit = 6): KpiData[] {
  const root = asRecord(data);
  const candidates: unknown[] = [root.kpis, root.summary, root.cards, root.stats, root.metrics];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      const mapped = candidate.map(toKpi).filter((item): item is KpiData => item !== null);
      if (mapped.length) return mapped.slice(0, limit);
    } else if (candidate && typeof candidate === 'object') {
      const mapped = Object.entries(asRecord(candidate))
        .filter(([key, value]) => !NON_KPI_KEYS.has(key.toLowerCase()) && isKpiPrimitive(value))
        .slice(0, limit)
        .map(([key, value]) => ({
          label: humanize(key),
          value: typeof value === 'number' ? value : asString(value),
        }));
      if (mapped.length) return mapped;
    }
  }
  // Reports such as /reports/dashboard expose grouped objects (counts, inventory, journals).
  const nested: KpiData[] = [];
  for (const [group, value] of Object.entries(root)) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || NON_KPI_KEYS.has(group.toLowerCase())) continue;
    for (const [key, nestedValue] of Object.entries(asRecord(value))) {
      if (!NON_KPI_KEYS.has(key.toLowerCase()) && isKpiPrimitive(nestedValue)) {
        nested.push({ label: humanize(key), value: nestedValue });
      }
    }
  }
  if (nested.length) return nested.slice(0, limit);
  // Last resort: primitive fields at the root, excluding metadata such as generatedAt.
  return Object.entries(root)
    .filter(([key, value]) => !NON_KPI_KEYS.has(key.toLowerCase()) && isKpiPrimitive(value))
    .slice(0, limit)
    .map(([key, value]) => ({ label: humanize(key), value: typeof value === 'number' ? value : asString(value) }));
}

function toChartPoint(item: unknown): ChartPoint | null {
  if (typeof item !== 'object' || item === null) return null;
  const record = asRecord(item);
  const name = pick(record, ['name', 'label', 'month', 'period', 'date', 'category', 'bucket']);
  const value = pick(record, ['value', 'amount', 'total', 'revenue', 'count', 'quantity', 'spend']);
  if (name === undefined || value === undefined) return null;
  const secondary = pick(record, ['secondary', 'previous', 'lastPeriod', 'target', 'expenses', 'cost']);
  return {
    name: asString(name),
    value: asNumber(value),
    secondary: secondary === undefined ? undefined : asNumber(secondary),
  };
}

/** Find a usable chart series, searching preferred keys before any array of records. */
export function extractSeries(data: unknown, preferredKeys: string[] = [], limit = 12): ChartPoint[] {
  const root = asRecord(data);
  const chartData = asRecord(root.chartData);
  const series = chartData.series;
  if (Array.isArray(chartData.labels) && Array.isArray(series)) {
    return chartData.labels.slice(0, limit).map((label, index) => ({
      name: asString(label),
      value: asNumber(series[index]),
    }));
  }

  const candidates: unknown[] = preferredKeys.map((key) => root[key]);
  // Reports expose grouped metric objects: { name, values: [{ name, count|total|... }] }.
  if (Array.isArray(root.metrics)) {
    for (const metric of root.metrics) {
      const values = asRecord(metric).values;
      if (Array.isArray(values)) candidates.push(values);
    }
  }
  for (const value of Object.values(root)) {
    if (Array.isArray(value)) candidates.push(value);
  }
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const mapped = candidate.map(toChartPoint).filter((item): item is ChartPoint => item !== null);
    if (mapped.length) return mapped.slice(0, limit);
  }
  return [];
}

export function extractRows(data: unknown): Array<Record<string, unknown>> {
  const root = asRecord(data);
  const candidates: unknown[] = [root.rows, root.items, root.breakdown, root.details, root.data];
  if (Array.isArray(root.metrics)) {
    for (const metric of root.metrics) {
      const values = asRecord(metric).values;
      if (Array.isArray(values)) candidates.push(values);
    }
  }
  for (const value of Object.values(root)) {
    if (Array.isArray(value)) candidates.push(value);
  }
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const rows = candidate
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map(asRecord);
    if (rows.length) return rows.slice(0, 10);
  }
  return [];
}

export function getRowValue(row: Record<string, unknown>, keys: string[]): unknown {
  return pick(row, keys);
}

/** Client-side fallback for endpoints whose list schemas do not accept a search parameter. */
export function filterBySearch<T>(rows: T[], search: string): T[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => {
    try {
      return JSON.stringify(row).toLowerCase().includes(needle);
    } catch {
      return false;
    }
  });
}
