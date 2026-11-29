'use client';

import type { ReactNode } from 'react';
import { EmptyState } from './EmptyState';

interface ChartPanelProps {
  title: string;
  subtitle?: string;
  hasData: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  height?: number;
  children: ReactNode;
}

export function ChartPanel({
  title,
  subtitle,
  hasData,
  emptyTitle = 'No data yet',
  emptyDescription = 'Chart data will appear once the API returns reporting records.',
  height = 250,
  children,
}: ChartPanelProps) {
  return (
    <section className="ex-card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {hasData ? (
        <div style={{ height }}>{children}</div>
      ) : (
        <div style={{ minHeight: height }}>
          <EmptyState compact title={emptyTitle} description={emptyDescription} />
        </div>
      )}
    </section>
  );
}
