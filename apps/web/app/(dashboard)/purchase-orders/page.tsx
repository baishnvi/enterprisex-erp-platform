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
import { CheckCircle2, ClipboardList, Eye, Send } from 'lucide-react';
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
import type { PurchaseOrder } from '@/lib/types';

interface PoForm {
  vendorCode: string;
  warehouseCode: string;
  departmentCode: string;
  currency: string;
  taxRate: string;
  sku: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

const emptyForm: PoForm = {
  vendorCode: '', warehouseCode: 'WH-MAIN', departmentCode: '', currency: 'INR',
  taxRate: '0', sku: '', description: '', quantity: '1', unitPrice: '0',
};
type OrderAction = { type: 'submit' | 'approve'; order: PurchaseOrder };

export default function PurchaseOrdersPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PoForm>(emptyForm);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [action, setAction] = useState<OrderAction | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<PurchaseOrder>('purchase-orders', '/procurement/purchase-orders', {
    page,
    limit: 10,
    search: debouncedSearch || undefined,
  });
  const vendorsQuery = useApiQuery<unknown>(['vendors', 'options'], '/vendors', { params: { limit: 100 } });
  const vendorData = asRecord(vendorsQuery.data);
  const vendorRows = (Array.isArray(vendorData.items) ? vendorData.items : []).map((item) => asRecord(item));

  function update(field: keyof PoForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<PurchaseOrder>('/procurement/purchase-orders', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      notify('Purchase order created');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const actionMutation = useMutation({
    mutationFn: (input: OrderAction) =>
      api.post<PurchaseOrder>(`/procurement/purchase-orders/${input.order.id}/${input.type}`),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      notify(`Purchase order ${variables.type === 'approve' ? 'approved' : 'submitted'}`);
      setAction(null);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<PurchaseOrder>[] = [
    {
      key: 'number',
      header: 'Order',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-800">{row.poNumber ?? row.number ?? row.reference ?? `#${asString(row.id).slice(0, 8)}`}</p>
          <p className="text-[11px] text-slate-400">{formatDate(row.createdAt)}</p>
        </div>
      ),
      minWidth: 160,
    },
    { key: 'vendor', header: 'Vendor', accessor: (row) => row.vendor?.name ?? row.vendorName ?? row.vendorCode, minWidth: 170 },
    { key: 'items', header: 'Items', render: (row) => `${row.items?.length ?? '—'}` },
    { key: 'total', header: 'Total', render: (row) => <span className="font-semibold tabular-nums">{row.totalAmount !== undefined || row.total !== undefined ? formatMoney(row.totalAmount ?? row.total, row.currency) : '—'}</span>, minWidth: 130 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'expected', header: 'Expected', render: (row) => formatDate(row.expectedAt ?? row.expectedDate), minWidth: 130 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-0.5">
          <Tooltip title="View details"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View order details"><Eye size={16} /></IconButton></Tooltip>
          {String(row.status ?? '').toUpperCase() === 'DRAFT' && (
            <Tooltip title="Submit for approval"><IconButton size="small" onClick={() => setAction({ type: 'submit', order: row })} aria-label="Submit purchase order"><Send size={16} /></IconButton></Tooltip>
          )}
          {['SUBMITTED', 'PENDING', 'PENDING_APPROVAL', 'IN_REVIEW'].includes(String(row.status ?? '').toUpperCase()) && (
            <Tooltip title="Approve"><IconButton size="small" color="primary" onClick={() => setAction({ type: 'approve', order: row })} aria-label="Approve purchase order"><CheckCircle2 size={16} /></IconButton></Tooltip>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Purchase orders"
        subtitle="Raise, submit and approve supplier orders with a complete audit trail."
        icon={ClipboardList}
        badge={`${query.data?.meta.total ?? 0} total`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            addLabel="New purchase order"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search order number or vendor…"
          />
          {!query.isLoading && query.data?.items.length === 0 && !query.error ? (
            <EmptyState
              title="No purchase orders yet"
              description="Create an order to begin the procure-to-pay cycle."
              icon={ClipboardList}
              actionLabel="Create order"
              onAction={() => setFormOpen(true)}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={query.data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isLoading}
              page={page}
              limit={10}
              total={query.data?.meta.total}
              onPageChange={setPage}
            />
          )}
        </div>
      </div>

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Create purchase order</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            <FormField
              select
              label="Vendor"
              required
              value={form.vendorCode}
              onChange={(event) => update('vendorCode', event.target.value)}
              sx={{ gridColumn: { sm: 'span 2' } }}
            >
              {vendorRows.length === 0 && <MenuItem value="">No vendors available — add one first</MenuItem>}
              {vendorRows.map((vendor) => (
                <MenuItem key={asString(vendor.id)} value={asString(vendor.code ?? vendor.id)}>
                  {asString(vendor.name)} · {asString(vendor.code)}
                </MenuItem>
              ))}
            </FormField>
            <FormField label="Warehouse code" required value={form.warehouseCode} onChange={(event) => update('warehouseCode', event.target.value)} placeholder="WH-MAIN" />
            <FormField label="Department code" value={form.departmentCode} onChange={(event) => update('departmentCode', event.target.value)} placeholder="OPERATIONS" />
            <FormField label="Currency" required value={form.currency} onChange={(event) => update('currency', event.target.value)} placeholder="INR" />
            <FormField label="Tax rate (%)" type="number" value={form.taxRate} onChange={(event) => update('taxRate', event.target.value)} inputProps={{ min: 0, max: 100, step: '0.01' }} />
            <FormField label="Item SKU" required value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="LAPTOP-01" />
            <FormField label="Description" required value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="Business laptop" />
            <FormField label="Quantity" type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
            <FormField label="Unit price" type="number" value={form.unitPrice} onChange={(event) => update('unitPrice', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.vendorCode || !form.sku || !form.description.trim() || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                vendorCode: form.vendorCode,
                warehouseCode: form.warehouseCode,
                departmentCode: form.departmentCode || undefined,
                currency: form.currency,
                taxRate: Number(form.taxRate),
                items: [{
                  sku: form.sku,
                  description: form.description,
                  quantity: Number(form.quantity),
                  unitPrice: Number(form.unitPrice),
                }],
              })
            }
          >
            {createMutation.isPending ? 'Creating…' : 'Create order'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.type === 'approve' ? 'Approve purchase order?' : 'Submit for approval?'}
        description={
          action?.type === 'approve'
            ? 'This will record your approval and move the order to the next stage of the workflow.'
            : 'The order will be routed to the configured approver for review.'
        }
        confirmLabel={action?.type === 'approve' ? 'Approve order' : 'Submit order'}
        loading={actionMutation.isPending}
        onClose={() => setAction(null)}
        onConfirm={() => action && actionMutation.mutate(action)}
      />

      <RecordDialog open={Boolean(selected)} title="Purchase order details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
