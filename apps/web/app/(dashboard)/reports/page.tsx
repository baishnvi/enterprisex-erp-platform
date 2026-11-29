'use client';

import Button from '@mui/material/Button';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ChartPanel } from '@/components/ChartPanel';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { ErrorBanner } from '@/components/ErrorBanner';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { useToast } from '@/components/ToastProvider';
import { useApiQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { extractKpis, extractRows, extractSeries, formatCompact, humanize } from '@/lib/format';

const reportTabs = [
  { key: 'dashboard', label: 'Overview', endpoint: '/reports/dashboard', icon: 'Activity' },
  { key: 'finance', label: 'Finance', endpoint: '/reports/finance', icon: 'Wallet' },
  { key: 'inventory', label: 'Inventory', endpoint: '/reports/inventory', icon: 'Boxes' },
  { key: 'procurement', label: 'Procurement', endpoint: '/reports/procurement', icon: 'ClipboardList' },
  { key: 'sales', label: 'Sales', endpoint: '/reports/sales', icon: 'ShoppingCart' },
] as const;

export default function ReportsPage() {
  const { notify } = useToast();
  const [activeIndex, setActiveIndex] = useState(0);
  const queries = reportTabs.map((tab) => ({
    tab,
    query: useApiQuery<unknown>(['reports', tab.key], tab.endpoint),
  }));
  const active = queries[activeIndex] ?? queries[0];
  const data = active.query.data;
  const kpis = extractKpis(data, 4);
  const series = extractSeries(data, ['series', 'trend', 'byMonth', 'byCategory', 'breakdown']);
  const rows = extractRows(data);

  async function exportReport() {
    try {
      await api.post('/finance/exports', { format: 'CSV' });
      notify('Ledger export requested');
    } catch (error) {
      notify(getErrorMessage(error), 'error');
    }
  }

  function refetchAll() {
    void Promise.all(queries.map((entry) => entry.query.refetch()));
  }

  const rowColumns: DataTableColumn<Record<string, unknown>>[] = rows.length
    ? Object.keys(rows[0])
        .filter((key) => key !== '__meta')
        .slice(0, 6)
        .map((key) => ({
          key,
          header: humanize(key),
          render: (row: Record<string, unknown>) => {
            const value = row[key];
            if (value === null || value === undefined) return '—';
            if (typeof value === 'object') return '[object]';
            return String(value);
          },
        }))
    : [];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Reports & analytics"
        subtitle="Operational and financial reporting across all EnterpriseX modules."
        icon={BarChart3}
        badge="5 live reports"
        actions={
          <>
            <Button variant="outlined" startIcon={<RefreshCw size={16} />} onClick={refetchAll}>Refresh all</Button>
            <Button variant="contained" startIcon={<Download size={16} />} onClick={exportReport}>Export CSV</Button>
          </>
        }
      />

      <div className="ex-card mb-5 px-3 pt-2">
        <Tabs value={activeIndex} onChange={(_, value: number) => setActiveIndex(value)} textColor="primary" indicatorColor="primary" variant="scrollable" scrollButtons="auto">
          {reportTabs.map((tab) => (
            <Tab key={tab.key} label={tab.label} />
          ))}
        </Tabs>
      </div>

      <p className="sr-only">
        {queries.map((entry) => `${entry.tab.label}: ${entry.query.isLoading ? 'loading' : entry.query.isError ? 'error' : 'ready'}`).join(', ')}
      </p>

      {queries.some((entry) => entry.query.isError) && (
        <ErrorBanner error={queries.find((entry) => entry.query.isError)?.query.error} onRetry={refetchAll} />
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.length
          ? kpis.map((kpi, index) => (
              <StatCard
                key={`${kpi.label}-${index}`}
                label={kpi.label}
                value={kpi.value}
                hint={kpi.hint}
                change={kpi.change}
                icon={BarChart3}
                tone={(['emerald', 'blue', 'violet', 'amber'] as const)[index % 4]}
                loading={active.query.isLoading}
              />
            ))
          : ['Revenue', 'Volume', 'Average', 'Balance'].map((label, index) => (
              <StatCard key={label} label={label} value="—" icon={BarChart3} tone={(['emerald', 'blue', 'violet', 'amber'] as const)[index]} loading={active.query.isLoading} />
            ))}
      </section>

      <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartPanel title={`${active.tab.label} trend`} subtitle="Reporting periods" hasData={series.length > 0} height={280}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(value: number) => formatCompact(value)} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
              <Bar dataKey="value" fill="#10B981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <div className="ex-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Breakdown</h2>
            <p className="mt-0.5 text-xs text-slate-500">Detailed rows returned by the reporting service.</p>
          </div>
          {rowColumns.length ? (
            <DataTable columns={rowColumns} rows={rows} rowKey={(row) => JSON.stringify(row)} />
          ) : (
            <div className="flex h-[280px] items-center justify-center text-sm text-slate-400">
              {active.query.isLoading ? 'Loading report…' : 'No breakdown rows available'}
            </div>
          )}
        </div>
      </section>

      <section className="ex-card mt-5 p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Report availability</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {queries.map((entry) => (
            <div key={entry.tab.key} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <p className="text-xs font-semibold text-slate-700">{entry.tab.label}</p>
              <p className={`mt-1 text-[11px] font-medium ${entry.query.isError ? 'text-rose-500' : entry.query.isLoading ? 'text-slate-400' : 'text-emerald-600'}`}>
                {entry.query.isError ? 'Unavailable' : entry.query.isLoading ? 'Loading…' : 'Ready'}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
