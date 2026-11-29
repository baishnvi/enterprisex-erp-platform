'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, FileSpreadsheet, Mail, PlugZap, Quote } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { FormField } from '@/components/FormField';
import { ListToolbar } from '@/components/ListToolbar';
import { PageHeader } from '@/components/PageHeader';
import { RecordDialog } from '@/components/RecordDialog';
import { StatusChip } from '@/components/StatusChip';
import { useToast } from '@/components/ToastProvider';
import { useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { filterBySearch, formatDateTime } from '@/lib/format';
import type { IntegrationJob } from '@/lib/types';

type IntegrationKind = 'email' | 'vendor-quote' | 'accounting-export';

interface JobForm {
  to: string;
  subject: string;
  body: string;
  vendorCode: string;
  sku: string;
  quantity: string;
  periodCode: string;
  format: string;
  includeJournals: string;
}

const emptyForm: JobForm = {
  to: '',
  subject: '',
  body: '',
  vendorCode: '',
  sku: '',
  quantity: '1',
  periodCode: '',
  format: 'JSON',
  includeJournals: 'true',
};

/** Integration jobs are idempotent; each submission gets a unique client key. */
function newIdempotencyKey(kind: IntegrationKind): string {
  return `${kind}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

export default function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [kind, setKind] = useState<IntegrationKind | null>(null);
  const [form, setForm] = useState<JobForm>(emptyForm);
  const [selected, setSelected] = useState<IntegrationJob | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  // The jobs list endpoint only supports page/limit/type/status, so search is local.
  const query = usePagedQuery<IntegrationJob>('integrations', '/integrations/jobs', { page, limit: 10 });
  const rows = filterBySearch(query.data?.items ?? [], debouncedSearch);

  function update(field: keyof JobForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function payload(): unknown {
    if (kind === 'email') {
      return {
        to: form.to,
        subject: form.subject,
        body: form.body,
        idempotencyKey: newIdempotencyKey('email'),
      };
    }
    if (kind === 'vendor-quote') {
      return {
        vendorCode: form.vendorCode,
        sku: form.sku,
        quantity: Number(form.quantity),
        idempotencyKey: newIdempotencyKey('vendor-quote'),
      };
    }
    return {
      format: form.format,
      periodCode: form.periodCode || undefined,
      includeJournals: form.includeJournals === 'true',
      idempotencyKey: newIdempotencyKey('accounting-export'),
    };
  }

  function canSubmit(): boolean {
    if (kind === 'email') return Boolean(form.to.trim() && form.subject.trim() && form.body.trim());
    if (kind === 'vendor-quote') return Boolean(form.vendorCode.trim() && form.sku.trim()) && Number(form.quantity) > 0;
    return true;
  }

  const runMutation = useMutation({
    mutationFn: () => api.post<unknown>(`/integrations/${kind}`, payload()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['integrations'] });
      notify(`${kind ?? 'Integration'} job queued`);
      setKind(null);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<IntegrationJob>[] = [
    { key: 'id', header: 'Job', render: (row) => <span className="font-mono text-[11px] text-slate-600">{String(row.id).slice(0, 10)}</span>, minWidth: 130 },
    { key: 'type', header: 'Type', render: (row) => <StatusChip status={row.type ?? row.channel} /> },
    { key: 'idempotencyKey', header: 'Idempotency key', accessor: (row) => row.idempotencyKey as string | undefined, minWidth: 170 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'attempts', header: 'Attempts', align: 'right', render: (row) => row.attempts ?? 0 },
    { key: 'created', header: 'Created', render: (row) => formatDateTime(row.createdAt), minWidth: 165 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View job payload"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View integration job"><Eye size={16} /></IconButton></Tooltip>
      ),
    },
  ];

  const cards = [
    { kind: 'email' as const, title: 'Send email', description: 'Deliver notifications and documents through the configured mail provider.', icon: Mail, tone: 'from-emerald-500 to-teal-500' },
    { kind: 'vendor-quote' as const, title: 'Request vendor quote', description: 'Ask a supplier for pricing on a SKU and track the response.', icon: Quote, tone: 'from-sky-500 to-cyan-500' },
    { kind: 'accounting-export' as const, title: 'Accounting export', description: 'Push summarized ledger data to your external accounting system.', icon: FileSpreadsheet, tone: 'from-violet-500 to-indigo-500' },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Integrations"
        subtitle="Trigger outbound jobs and monitor delivery to external systems."
        icon={PlugZap}
        badge={`${query.data?.meta.total ?? 0} jobs`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <section className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        {cards.map((card) => (
          <div key={card.kind} className="ex-card ex-card-hover relative overflow-hidden p-5">
            <div className={`pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-gradient-to-br ${card.tone} opacity-20 blur-2xl`} />
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 text-slate-700"><card.icon size={19} /></div>
            <h2 className="relative mt-4 text-sm font-semibold text-slate-900">{card.title}</h2>
            <p className="relative mt-1 min-h-[36px] text-xs leading-5 text-slate-500">{card.description}</p>
            <Button size="small" variant="outlined" sx={{ mt: 3 }} onClick={() => { setForm(emptyForm); setKind(card.kind); }}>Run job</Button>
          </div>
        ))}
      </section>

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            searchPlaceholder="Search integration jobs…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState title="No integration jobs" description="Trigger an integration above to see jobs appear here." icon={PlugZap} />
          ) : (
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={Boolean(kind)} onClose={() => setKind(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {kind === 'email' ? 'Send email' : kind === 'vendor-quote' ? 'Request vendor quote' : 'Run accounting export'}
        </DialogTitle>
        <DialogContent dividers>
          <div className="space-y-2 pt-2">
            {kind === 'email' && (
              <>
                <FormField label="Recipient" required type="email" value={form.to} onChange={(event) => update('to', event.target.value)} placeholder="team@company.com" />
                <FormField label="Subject" required value={form.subject} onChange={(event) => update('subject', event.target.value)} />
                <FormField label="Body" required multiline minRows={4} value={form.body} onChange={(event) => update('body', event.target.value)} />
              </>
            )}
            {kind === 'vendor-quote' && (
              <>
                <FormField label="Vendor code" required value={form.vendorCode} onChange={(event) => update('vendorCode', event.target.value)} placeholder="VEND-001" />
                <FormField label="SKU" required value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="LAPTOP-01" />
                <FormField label="Quantity" required type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
              </>
            )}
            {kind === 'accounting-export' && (
              <>
                <FormField label="Period code" value={form.periodCode} onChange={(event) => update('periodCode', event.target.value)} placeholder="FY2026-01" />
                <FormField select label="Format" value={form.format} onChange={(event) => update('format', event.target.value)}>
                  {['JSON', 'CSV', 'XML'].map((format) => <MenuItem key={format} value={format}>{format}</MenuItem>)}
                </FormField>
                <FormField select label="Include journals" value={form.includeJournals} onChange={(event) => update('includeJournals', event.target.value)}>
                  <MenuItem value="true">Yes</MenuItem>
                  <MenuItem value="false">No</MenuItem>
                </FormField>
              </>
            )}
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setKind(null)} color="inherit">Cancel</Button>
          <Button variant="contained" disabled={!canSubmit() || runMutation.isPending} onClick={() => runMutation.mutate()}>
            {runMutation.isPending ? 'Queuing…' : 'Queue job'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Integration job details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
