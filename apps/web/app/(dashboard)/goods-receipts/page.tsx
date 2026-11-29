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
import { Eye, PackageCheck } from 'lucide-react';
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
import { useApiQuery, useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { asRecord, asString, filterBySearch, formatDateTime } from '@/lib/format';
import type { GoodsReceipt, PurchaseOrder } from '@/lib/types';

interface ReceiptForm {
  grNumber: string;
  poId: string;
  receivedAt: string;
  warehouseCode: string;
  poItemId: string;
  quantity: string;
}

const emptyForm: ReceiptForm = { grNumber: '', poId: '', receivedAt: '', warehouseCode: 'WH-MAIN', poItemId: '', quantity: '1' };

export default function GoodsReceiptsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ReceiptForm>(emptyForm);
  const [selected, setSelected] = useState<GoodsReceipt | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<GoodsReceipt>('goods-receipts', '/procurement/goods-receipts', {
    page,
    limit: 10,
  });
  const rows = filterBySearch(query.data?.items ?? [], debouncedSearch);
  const ordersQuery = useApiQuery<unknown>(['purchase-orders', 'options'], '/procurement/purchase-orders', {
    params: { limit: 100 },
  });
  const detailQuery = useApiQuery<unknown>(
    ['purchase-order-detail', form.poId],
    form.poId ? `/procurement/purchase-orders/${form.poId}` : null,
  );
  const orderData = asRecord(ordersQuery.data);
  const orderRows = (Array.isArray(orderData.items) ? orderData.items : []).map((item) => asRecord(item) as unknown as PurchaseOrder);
  const detailData = asRecord(detailQuery.data);
  const poItems = (Array.isArray(detailData.items) ? detailData.items : []).map((item) => asRecord(item));

  function update(field: keyof ReceiptForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<GoodsReceipt>('/procurement/goods-receipts', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['goods-receipts'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      notify('Goods receipt recorded');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<GoodsReceipt>[] = [
    {
      key: 'number',
      header: 'Receipt',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-800">{row.grNumber ?? row.number ?? `#${asString(row.id).slice(0, 8)}`}</p>
          <p className="text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</p>
        </div>
      ),
      minWidth: 160,
    },
    { key: 'order', header: 'Purchase order', accessor: (row) => row.po?.poNumber ?? row.poNumber ?? row.poId ?? row.purchaseOrderId, minWidth: 160 },
    { key: 'vendor', header: 'Vendor', accessor: (row) => row.po?.vendor?.name ?? row.vendorName, minWidth: 160 },
    { key: 'warehouse', header: 'Warehouse', accessor: (row) => row.warehouse?.name ?? row.warehouseName, minWidth: 140 },
    { key: 'lines', header: 'Lines', render: (row) => `${row.lines?.length ?? row.items?.length ?? '—'}` },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status ?? 'RECEIVED'} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View receipt details">
          <IconButton size="small" onClick={() => setSelected(row)} aria-label="View receipt details"><Eye size={16} /></IconButton>
        </Tooltip>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Goods receipts"
        subtitle="Record incoming stock against purchase orders and keep inventory in sync."
        icon={PackageCheck}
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
            addLabel="Record receipt"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search receipts or purchase orders…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState
              title="No goods receipts yet"
              description="Receive stock against a purchase order to update inventory balances."
              icon={PackageCheck}
              actionLabel="Record receipt"
              onAction={() => setFormOpen(true)}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={rows}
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
        <DialogTitle sx={{ fontWeight: 700 }}>Record a goods receipt</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            <FormField label="Receipt number" required value={form.grNumber} onChange={(event) => update('grNumber', event.target.value)} placeholder="GR-2026-001" />
            <FormField label="Received at" type="date" value={form.receivedAt} onChange={(event) => update('receivedAt', event.target.value)} InputLabelProps={{ shrink: true }} />
            <FormField
              select
              label="Purchase order"
              required
              value={form.poId}
              onChange={(event) => setForm((current) => ({ ...current, poId: event.target.value, poItemId: '' }))}
              sx={{ gridColumn: { sm: 'span 2' } }}
            >
              {orderRows.length === 0 && <MenuItem value="">No purchase orders available</MenuItem>}
              {orderRows.map((order) => (
                <MenuItem key={asString(order.id)} value={asString(order.id)}>
                  {order.number ?? order.reference ?? asString(order.id).slice(0, 8)} · {order.vendorName ?? 'Vendor'}
                </MenuItem>
              ))}
            </FormField>
            <FormField label="Warehouse code" value={form.warehouseCode} onChange={(event) => update('warehouseCode', event.target.value)} placeholder="WH-MAIN" />
            <FormField
              select
              label="Order line"
              required
              value={form.poItemId}
              onChange={(event) => update('poItemId', event.target.value)}
            >
              {poItems.length === 0 && <MenuItem value="">Select a purchase order first</MenuItem>}
              {poItems.map((item) => (
                <MenuItem key={asString(item.id)} value={asString(item.id)}>
                  {asString(item.sku)} · {asString(item.description)}
                </MenuItem>
              ))}
            </FormField>
            <FormField label="Quantity received" type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.grNumber.trim() || !form.poId || !form.poItemId || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                grNumber: form.grNumber,
                poId: form.poId,
                receivedAt: form.receivedAt || undefined,
                warehouseCode: form.warehouseCode || undefined,
                items: [{ poItemId: form.poItemId, quantity: Number(form.quantity) }],
              })
            }
          >
            {createMutation.isPending ? 'Saving…' : 'Record receipt'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Goods receipt details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
