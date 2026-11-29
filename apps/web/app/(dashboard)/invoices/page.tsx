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
import { BookOpen, CheckCircle2, Eye, FileText, RefreshCw, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { FormField } from '@/components/FormField';
import { ListToolbar } from '@/components/ListToolbar';
import { PageHeader } from '@/components/PageHeader';
import { RecordDialog } from '@/components/RecordDialog';
import { StatusChip } from '@/components/StatusChip';
import { useToast } from '@/components/ToastProvider';
import { useApiQuery, useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { asRecord, asString, formatDate, formatMoney } from '@/lib/format';
import type { Invoice } from '@/lib/types';

interface InvoiceForm {
  type: string;
  invoiceNumber: string;
  vendorCode: string;
  customerName: string;
  salesOrderId: string;
  dueDate: string;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
}

const emptyForm: InvoiceForm = {
  type: 'SALE',
  invoiceNumber: '',
  vendorCode: '',
  customerName: '',
  salesOrderId: '',
  dueDate: '',
  description: '',
  quantity: '1',
  unitPrice: '0',
  taxRate: '0',
};

function recordsFrom(value: unknown): Array<Record<string, unknown>> {
  const root = asRecord(value);
  const source = Array.isArray(root.items) ? root.items : Array.isArray(root.data) ? root.data : value;
  return Array.isArray(source) ? source.map((item) => asRecord(item)) : [];
}

export default function InvoicesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<InvoiceForm>(emptyForm);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [postTarget, setPostTarget] = useState<Invoice | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<Invoice>('invoices', '/finance/invoices', {
    page,
    limit: 10,
    search: debouncedSearch || undefined,
  });
  const journalsQuery = useApiQuery<unknown>(['finance', 'journals'], '/finance/journals', { params: { limit: 20 } });
  const periodsQuery = useApiQuery<unknown>(['finance', 'periods'], '/finance/periods', { params: { limit: 50 } });
  const periods = recordsFrom(periodsQuery.data);

  function update(field: keyof InvoiceForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<Invoice>('/finance/invoices', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      notify('Invoice created');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const postMutation = useMutation({
    mutationFn: (invoice: Invoice) => api.post<Invoice>(`/finance/invoices/${invoice.id}/post`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['journals'] });
      notify('Invoice posted to the ledger');
      setPostTarget(null);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  // /finance/reconcile takes no body; it scans all invoices against their journals.
  const reconcileMutation = useMutation({
    mutationFn: () => api.post<unknown>('/finance/reconcile'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['finance'] });
      notify('Reconciliation completed');
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  // Financial exports accept JSON, CSV or XML (no report "type" discriminator).
  const exportMutation = useMutation({
    mutationFn: () => api.post<unknown>('/finance/exports', { format: 'CSV' }),
    onSuccess: () => notify('Export requested'),
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<Invoice>[] = [
    {
      key: 'number',
      header: 'Invoice',
      render: (row) => (
        <div><p className="font-semibold text-slate-800">{row.invoiceNumber ?? row.number ?? `#${asString(row.id).slice(0, 8)}`}</p><p className="text-[11px] text-slate-400">{formatDate(row.postedAt ?? row.createdAt)}</p></div>
      ),
      minWidth: 160,
    },
    { key: 'customer', header: 'Customer', render: (row) => row.customerName ?? row.vendor?.name ?? '—', minWidth: 180 },
    { key: 'amount', header: 'Amount', align: 'right', render: (row) => <span className="font-semibold tabular-nums">{row.amount !== undefined || row.totalAmount !== undefined ? formatMoney(row.amount ?? row.totalAmount ?? row.total) : '—'}</span>, minWidth: 130 },
    { key: 'due', header: 'Due date', render: (row) => formatDate(row.dueDate ?? row.dueAt), minWidth: 130 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-0.5">
          <Tooltip title="View invoice"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View invoice"><Eye size={16} /></IconButton></Tooltip>
          {String(row.status ?? '').toUpperCase() === 'DRAFT' && (
            <Tooltip title="Post to ledger"><IconButton size="small" color="primary" onClick={() => setPostTarget(row)} aria-label="Post invoice"><Send size={16} /></IconButton></Tooltip>
          )}
        </div>
      ),
    },
  ];

  const canCreate =
    Boolean(form.description.trim()) &&
    Number(form.quantity) > 0 &&
    (form.type === 'PURCHASE'
      ? Boolean(form.vendorCode.trim())
      : Boolean(form.customerName.trim()) || Boolean(form.salesOrderId.trim()));

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Invoices"
        subtitle="Issue customer and vendor invoices, post them to the ledger and keep finance in sync."
        icon={FileText}
        badge={`${query.data?.meta.total ?? 0} total`}
        actions={
          <>
            <Button variant="outlined" startIcon={<RefreshCw size={16} />} disabled={reconcileMutation.isPending} onClick={() => reconcileMutation.mutate()}>
              {reconcileMutation.isPending ? 'Reconciling…' : 'Reconcile'}
            </Button>
            <Button variant="contained" startIcon={<Send size={16} />} disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>Export ledger</Button>
          </>
        }
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            addLabel="New invoice"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search invoice number…"
          />
          {!query.isLoading && query.data?.items.length === 0 && !query.error ? (
            <EmptyState title="No invoices yet" description="Create an invoice to start billing." icon={FileText} actionLabel="Create invoice" onAction={() => setFormOpen(true)} />
          ) : (
            <DataTable columns={columns} rows={query.data?.items ?? []} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="ex-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div><h2 className="text-sm font-semibold text-slate-900">Recent journal entries</h2><p className="mt-0.5 text-xs text-slate-500">Automatically created by invoice postings.</p></div>
            <BookOpen size={18} className="text-emerald-500" />
          </div>
          {journalsQuery.data ? (
            <DataTable
              columns={[
                { key: 'number', header: 'Entry', accessor: (row) => asString(row.journalNumber ?? row.number ?? asString(row.id).slice(0, 8)) },
                { key: 'description', header: 'Description', accessor: (row) => asString(row.description) },
                { key: 'status', header: 'Status', render: (row) => <StatusChip status={asString(row.status)} /> },
                { key: 'total', header: 'Total', align: 'right', render: (row) => {
                  const lines = Array.isArray(row.lines) ? row.lines : [];
                  const total = lines.reduce((sum: number, line) => sum + Number(asRecord(line).debit ?? 0), 0);
                  return row.total !== undefined ? formatMoney(row.total) : lines.length ? formatMoney(total) : '—';
                } },
              ]}
              rows={recordsFrom(journalsQuery.data)}
              rowKey={(row) => asString(row.id ?? row.journalNumber ?? JSON.stringify(row))}
              emptyMessage="No journal entries yet"
            />
          ) : (
            <div className="py-10 text-center text-xs text-slate-400">{journalsQuery.isLoading ? 'Loading journals…' : 'Journals unavailable'}</div>
          )}
          {journalsQuery.error && <ErrorBanner error={journalsQuery.error} onRetry={() => void journalsQuery.refetch()} />}
        </div>

        <div className="ex-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div><h2 className="text-sm font-semibold text-slate-900">Financial periods</h2><p className="mt-0.5 text-xs text-slate-500">Periods available for reconciliation and reporting.</p></div>
            <CheckCircle2 size={18} className="text-sky-500" />
          </div>
          {periodsQuery.data ? (
            <DataTable
              columns={[
                { key: 'code', header: 'Period', accessor: (row) => asString(row.code) },
                { key: 'status', header: 'Status', render: (row) => <StatusChip status={asString(row.status)} /> },
                { key: 'start', header: 'From', render: (row) => formatDate(row.startDate) },
                { key: 'end', header: 'To', render: (row) => formatDate(row.endDate) },
              ]}
              rows={periods}
              rowKey={(row) => asString(row.id ?? row.code ?? JSON.stringify(row))}
              emptyMessage="No periods configured"
            />
          ) : (
            <div className="py-10 text-center text-xs text-slate-400">{periodsQuery.isLoading ? 'Loading periods…' : 'Periods unavailable'}</div>
          )}
          {periodsQuery.error && <ErrorBanner error={periodsQuery.error} onRetry={() => void periodsQuery.refetch()} />}
        </div>
      </section>

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Create invoice</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            <FormField select label="Type" value={form.type} onChange={(event) => update('type', event.target.value)}>
              <MenuItem value="SALE">Sales invoice</MenuItem>
              <MenuItem value="PURCHASE">Purchase invoice</MenuItem>
            </FormField>
            <FormField label="Invoice number" value={form.invoiceNumber} onChange={(event) => update('invoiceNumber', event.target.value)} placeholder="Generated if blank" />
            {form.type === 'PURCHASE' ? (
              <FormField label="Vendor code" required value={form.vendorCode} onChange={(event) => update('vendorCode', event.target.value)} placeholder="VEND-001" />
            ) : (
              <>
                <FormField label="Customer name" value={form.customerName} onChange={(event) => update('customerName', event.target.value)} placeholder="Customer name" />
                <FormField label="Sales order ID" value={form.salesOrderId} onChange={(event) => update('salesOrderId', event.target.value)} placeholder="Optional" />
              </>
            )}
            <FormField label="Due date" type="date" value={form.dueDate} onChange={(event) => update('dueDate', event.target.value)} InputLabelProps={{ shrink: true }} />
            <FormField label="Description" value={form.description} onChange={(event) => update('description', event.target.value)} sx={{ gridColumn: { sm: 'span 2' } }} placeholder="Consulting services" />
            <FormField label="Quantity" type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
            <FormField label="Unit price" type="number" value={form.unitPrice} onChange={(event) => update('unitPrice', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
            <FormField label="Tax rate (%)" type="number" value={form.taxRate} onChange={(event) => update('taxRate', event.target.value)} inputProps={{ min: 0, max: 100, step: '0.01' }} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!canCreate || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                type: form.type,
                invoiceNumber: form.invoiceNumber || undefined,
                ...(form.type === 'PURCHASE'
                  ? { vendorCode: form.vendorCode }
                  : { customerName: form.customerName || undefined, salesOrderId: form.salesOrderId || undefined }),
                dueDate: form.dueDate || undefined,
                items: [{
                  description: form.description || 'Invoice item',
                  quantity: Number(form.quantity),
                  unitPrice: Number(form.unitPrice),
                  taxRate: Number(form.taxRate),
                }],
              })
            }
          >
            {createMutation.isPending ? 'Creating…' : 'Create invoice'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(postTarget)}
        title="Post invoice to ledger?"
        description="Posting creates the corresponding journal entry and makes the invoice due for payment."
        confirmLabel="Post invoice"
        loading={postMutation.isPending}
        onClose={() => setPostTarget(null)}
        onConfirm={() => postTarget && postMutation.mutate(postTarget)}
      />

      <RecordDialog open={Boolean(selected)} title="Invoice details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
