'use client';

import { CircularProgress } from '@mui/material';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Banknote,
  Boxes,
  ClipboardList,
  Download,
  DollarSign,
  PackageCheck,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ChartPanel } from '@/components/ChartPanel';
import { ErrorBanner } from '@/components/ErrorBanner';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { useApiQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { extractKpis, extractSeries, formatCompact } from '@/lib/format';
import { useToast } from '@/components/ToastProvider';

const pieColors = ['#10B981', '#0EA5E9', '#8B5CF6', '#F59E0B', '#F43F5E', '#14B8A6'];

export default function DashboardPage() {
  const router = useRouter();
  const { notify } = useToast();
  const dashboard = useApiQuery<unknown>(['reports', 'dashboard'], '/reports/dashboard');
  const finance = useApiQuery<unknown>(['reports', 'finance'], '/reports/finance');
  const inventory = useApiQuery<unknown>(['reports', 'inventory'], '/reports/inventory');
  const procurement = useApiQuery<unknown>(['reports', 'procurement'], '/reports/procurement');
  const sales = useApiQuery<unknown>(['reports', 'sales'], '/reports/sales');

  const kpis = extractKpis(dashboard.data);
  const dashboardSeries = extractSeries(dashboard.data, ['revenueTrend', 'revenue', 'monthlyRevenue', 'salesTrend', 'cashFlow']);
  const revenueSeries = dashboardSeries.length
    ? dashboardSeries
    : extractSeries(finance.data, ['invoiceValueByType', 'revenue', 'chartData']);
  const salesSeries = extractSeries(sales.data, ['ordersByMonth', 'salesByMonth', 'monthlySales', 'trend']);
  const procurementSeries = extractSeries(procurement.data, ['spendByMonth', 'monthlySpend', 'poByMonth', 'trend']);
  const inventorySeries = extractSeries(inventory.data, ['stockByCategory', 'inventoryByCategory', 'categoryBreakdown', 'byCategory']);
  const firstError = [dashboard, finance, inventory, procurement, sales].find((query) => query.isError)?.error;

  function refetchAll() {
    void Promise.all([dashboard, finance, inventory, procurement, sales].map((query) => query.refetch()));
  }

  async function exportSnapshot() {
    try {
      await api.post('/finance/exports', { format: 'CSV' });
      notify('Export request submitted', 'success');
    } catch (error) {
      notify(getErrorMessage(error), 'error');
    }
  }

  const fallbackKpis = [
    { label: 'Revenue', value: '—', icon: DollarSign, tone: 'emerald' as const, hint: 'Awaiting finance report' },
    { label: 'Open purchase orders', value: '—', icon: ClipboardList, tone: 'blue' as const, hint: 'Awaiting procurement report' },
    { label: 'Inventory value', value: '—', icon: Boxes, tone: 'violet' as const, hint: 'Awaiting inventory report' },
    { label: 'Sales orders', value: '—', icon: ShoppingCart, tone: 'amber' as const, hint: 'Awaiting sales report' },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Good morning, here is your business at a glance"
        subtitle="Live operational and financial performance across every module."
        badge="Live overview"
        actions={
          <>
            <button
              type="button"
              onClick={refetchAll}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-600 shadow-sm transition hover:border-emerald-300 hover:text-emerald-700"
            >
              <RefreshCw size={16} className={dashboard.isFetching ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              type="button"
              onClick={exportSnapshot}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-navy-900 px-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-800"
            >
              <Download size={16} /> Export snapshot
            </button>
          </>
        }
      />

      <ErrorBanner error={firstError} onRetry={refetchAll} />

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.length
          ? kpis.slice(0, 4).map((kpi, index) => (
              <StatCard
                key={`${kpi.label}-${index}`}
                label={kpi.label}
                value={kpi.value}
                hint={kpi.hint}
                change={kpi.change}
                icon={[DollarSign, ClipboardList, Boxes, TrendingUp][index % 4]}
                tone={(['emerald', 'blue', 'violet', 'amber'] as const)[index % 4]}
                loading={dashboard.isLoading}
              />
            ))
          : fallbackKpis.map((kpi) => (
              <StatCard
                key={kpi.label}
                label={kpi.label}
                value={kpi.value}
                hint={kpi.hint}
                icon={kpi.icon}
                tone={kpi.tone}
                loading={dashboard.isLoading}
              />
            ))}
      </section>

      <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <ChartPanel
            title="Revenue & cash flow trend"
            subtitle="Movement over the most recent reporting periods"
            hasData={revenueSeries.length > 0}
            height={290}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueSeries} margin={{ top: 12, right: 10, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(value: number) => formatCompact(value)} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Area type="monotone" dataKey="value" name="Revenue" stroke="#10B981" strokeWidth={2.5} fill="url(#revenueFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </ChartPanel>
        </div>

        <ChartPanel
          title="Inventory mix"
          subtitle="Stock distribution by category"
          hasData={inventorySeries.length > 0}
          height={290}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={inventorySeries} dataKey="value" nameKey="name" innerRadius={58} outerRadius={88} paddingAngle={3}>
                {inventorySeries.map((entry, index) => (
                  <Cell key={`${entry.name}-${index}`} fill={pieColors[index % pieColors.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartPanel>
      </section>

      <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartPanel
          title="Sales performance"
          subtitle="Order value by period"
          hasData={salesSeries.length > 0}
          height={250}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={salesSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(value: number) => formatCompact(value)} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
              <Bar dataKey="value" name="Sales" fill="#0EA5E9" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel
          title="Procurement spend"
          subtitle="Purchase activity by period"
          hasData={procurementSeries.length > 0}
          height={250}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={procurementSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(value: number) => formatCompact(value)} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
              <Bar dataKey="value" name="Spend" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      </section>

      <section className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="ex-card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Operations snapshot</h2>
              <p className="mt-0.5 text-xs text-slate-500">Jump directly into the work that needs attention.</p>
            </div>
            <Banknote size={18} className="text-emerald-500" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { label: 'Pending approvals', icon: ClipboardList, href: '/approvals', tone: 'text-amber-500 bg-amber-50' },
              { label: 'Open purchase orders', icon: PackageCheck, href: '/purchase-orders', tone: 'text-sky-500 bg-sky-50' },
              { label: 'Inventory items', icon: Boxes, href: '/inventory', tone: 'text-violet-500 bg-violet-50' },
              { label: 'Unpaid invoices', icon: Banknote, href: '/invoices', tone: 'text-emerald-500 bg-emerald-50' },
            ].map((item) => (
              <button
                key={item.href}
                type="button"
                onClick={() => router.push(item.href)}
                className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 text-left transition hover:border-emerald-200 hover:bg-white"
              >
                <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${item.tone}`}>
                  <item.icon size={17} />
                </span>
                <span className="flex-1 text-sm font-medium text-slate-700">{item.label}</span>
                <ArrowUpRight size={16} className="text-slate-300" />
              </button>
            ))}
          </div>
        </div>

        <div className="ex-card relative overflow-hidden p-5">
          <div className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-emerald-500/10 blur-3xl" />
          <h2 className="relative text-sm font-semibold text-slate-900">Financial health</h2>
          <p className="relative mt-0.5 text-xs text-slate-500">Signals from the finance reporting service.</p>
          <div className="relative mt-5 space-y-4">
            {extractKpis(finance.data, 3).length ? (
              extractKpis(finance.data, 3).map((kpi) => (
                <div key={kpi.label} className="flex items-center justify-between border-b border-slate-100 pb-3 last:border-0">
                  <span className="text-xs text-slate-500">{kpi.label}</span>
                  <span className="text-sm font-bold text-slate-800">{kpi.value}</span>
                </div>
              ))
            ) : (
              <div className="py-6 text-center">
                <CircularProgress size={22} sx={{ color: '#CBD5E1' }} />
                <p className="mt-3 text-xs text-slate-400">
                  {finance.isLoading ? 'Loading finance signals…' : 'No finance signals available'}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
