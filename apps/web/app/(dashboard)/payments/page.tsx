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
import { Banknote, Eye, Receipt, WalletCards } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { FormField } from '@/components/FormField';
import { ListToolbar } from '@/components/ListToolbar';
import { PageHeader } from '@/components/PageHeader';
import { RecordDialog } from '@/components/RecordDialog';
import { StatCard } from '@/components/StatCard';
import { StatusChip } from '@/components/StatusChip';
import { useToast } from '@/components/ToastProvider';
import { useApiQuery, useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { asRecord, asString, filterBySearch, formatDate, formatMoney } from '@/lib/format';
import type { Invoice, Payment } from '@/lib/types';

interface PaymentForm {
  invoiceId: string;
  amount: string;
  method: string;
  paymentNumber: string;
}

const emptyForm: PaymentForm = { invoiceId: '', amount: '', method: 'BANK_TRANSFER', paymentNumber: '' };
const methods = ['BANK_TRANSFER', 'CASH', 'UPI', 'CARD', 'CHEQUE'];

export default function PaymentsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PaymentForm>(emptyForm);
  const [selected, setSelected] = useState<Payment | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<Payment>('payments', '/finance/payments', { page, limit: 10 });
  const invoicesQuery = useApiQuery<unknown>(['invoices', 'options'], '/finance/invoices', { params: { limit: 100 } });
  const invoiceData = asRecord(invoicesQuery.data);
  const allInvoices = (Array.isArray(invoiceData.items) ? invoiceData.items : []).map((item) => asRecord(item) as unknown as Invoice);
  const invoiceRows = allInvoices.filter((invoice) => ['POSTED', 'PARTIALLY_PAID'].includes(String(invoice.status ?? '').toUpperCase()));

  function update(field: keyof PaymentForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<Payment>('/finance/payments', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      notify('Payment recorded');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const payments = query.data?.items ?? [];
  const rows = filterBySearch(payments, debouncedSearch);
  const total = payments.reduce((sum, payment) => sum + (payment.amount || 0), 0);

  const columns: DataTableColumn<Payment>[] = [
    {
      key: 'reference',
      header: 'Payment',
      render: (row) => (
        <div><p className="font-semibold text-slate-800">{row.paymentNumber ?? `#${asString(row.id).slice(0, 8)}`}</p><p className="text-[11px] text-slate-400">{formatDate(row.paidAt ?? row.createdAt)}</p></div>
      ),
      minWidth: 170,
    },
    { key: 'invoice', header: 'Invoice', accessor: (row) => row.invoiceNumber ?? row.invoiceId ?? asString(asRecord(row.invoice).invoiceNumber), minWidth: 150 },
    { key: 'method', header: 'Method', render: (row) => <StatusChip status={row.method} /> },
    { key: 'amount', header: 'Amount', align: 'right', render: (row) => <span className="font-semibold tabular-nums">{formatMoney(row.amount, row.currency)}</span>, minWidth: 140 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status ?? 'COMPLETED'} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View payment"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View payment"><Eye size={16} /></IconButton></Tooltip>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Payments"
        subtitle="Record incoming payments and apply them to outstanding invoices."
        icon={Receipt}
        badge={`${query.data?.meta.total ?? 0} total`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <section className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Payments on page" value={payments.length} icon={Receipt} tone="blue" loading={query.isLoading} />
        <StatCard label="Amount received" value={formatMoney(total)} icon={Banknote} tone="emerald" loading={query.isLoading} hint="Current page" />
        <StatCard label="Payment methods" value={new Set(payments.map((payment) => payment.method ?? '')).size} icon={WalletCards} tone="violet" loading={query.isLoading} />
      </section>

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            addLabel="Record payment"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search payment number or invoice…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState title="No payments recorded" description="Record a payment to settle a posted invoice." icon={Receipt} actionLabel="Record payment" onAction={() => setFormOpen(true)} />
          ) : (
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Record a payment</DialogTitle>
        <DialogContent dividers>
          <div className="space-y-2 pt-2">
            <FormField
              select
              label="Posted invoice"
              required
              value={form.invoiceId}
              onChange={(event) => update('invoiceId', event.target.value)}
              helperText={invoiceRows.length === 0 ? 'No posted invoices are available yet' : undefined}
            >
              {invoiceRows.map((invoice) => (
                <MenuItem key={asString(invoice.id)} value={asString(invoice.id)}>
                  {invoice.invoiceNumber ?? asString(invoice.id).slice(0, 8)}
                </MenuItem>
              ))}
            </FormField>
            <FormField label="Amount" required type="number" value={form.amount} onChange={(event) => update('amount', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
            <FormField select label="Method" value={form.method} onChange={(event) => update('method', event.target.value)}>
              {methods.map((method) => <MenuItem key={method} value={method}>{method.replace(/_/g, ' ')}</MenuItem>)}
            </FormField>
            <FormField label="Payment number" value={form.paymentNumber} onChange={(event) => update('paymentNumber', event.target.value)} placeholder="Generated automatically if blank" />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.invoiceId || !form.amount || Number(form.amount) <= 0 || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                invoiceId: form.invoiceId,
                amount: Number(form.amount),
                method: form.method,
                paymentNumber: form.paymentNumber || undefined,
              })
            }
          >
            {createMutation.isPending ? 'Saving…' : 'Record payment'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Payment details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
