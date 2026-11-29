'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Eye, ShoppingCart, Truck } from 'lucide-react';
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
import { useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { asString, formatDate, formatMoney } from '@/lib/format';
import type { SalesOrder } from '@/lib/types';

interface OrderForm {
  customerName: string;
  customerEmail: string;
  warehouseCode: string;
  currency: string;
  taxRate: string;
  sku: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

const emptyForm: OrderForm = {
  customerName: '',
  customerEmail: '',
  warehouseCode: 'WH-MAIN',
  currency: 'INR',
  taxRate: '0',
  sku: '',
  description: '',
  quantity: '1',
  unitPrice: '0',
};

type OrderAction = { type: 'confirm' | 'fulfill'; order: SalesOrder };

export default function SalesOrdersPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<OrderForm>(emptyForm);
  const [selected, setSelected] = useState<SalesOrder | null>(null);
  const [action, setAction] = useState<OrderAction | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<SalesOrder>('sales-orders', '/sales/orders', {
    page,
    limit: 10,
    search: debouncedSearch || undefined,
  });

  function update(field: keyof OrderForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<SalesOrder>('/sales/orders', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
      notify('Sales order created');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const actionMutation = useMutation({
    mutationFn: (input: OrderAction) => api.post<unknown>(`/sales/orders/${input.order.id}/${input.type}`),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      notify(`Sales order ${variables.type === 'confirm' ? 'confirmed' : 'fulfilled'}`);
      setAction(null);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<SalesOrder>[] = [
    {
      key: 'number',
      header: 'Order',
      render: (row) => (
        <div><p className="font-semibold text-slate-800">{row.soNumber ?? row.number ?? `#${asString(row.id).slice(0, 8)}`}</p><p className="text-[11px] text-slate-400">{formatDate(row.createdAt)}</p></div>
      ),
      minWidth: 160,
    },
    { key: 'customer', header: 'Customer', accessor: (row) => row.customerName, minWidth: 180 },
    { key: 'items', header: 'Items', render: (row) => `${row.items?.length ?? '—'}` },
    { key: 'total', header: 'Value', render: (row) => <span className="font-semibold tabular-nums">{row.totalAmount !== undefined || row.total !== undefined ? formatMoney(row.totalAmount ?? row.total, row.currency) : '—'}</span>, minWidth: 130 },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const status = String(row.status ?? '').toUpperCase();
        return (
          <div className="flex justify-end gap-0.5">
            <Tooltip title="View details"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View sales order"><Eye size={16} /></IconButton></Tooltip>
            {status === 'DRAFT' && (
              <Tooltip title="Confirm order"><IconButton size="small" onClick={() => setAction({ type: 'confirm', order: row })} aria-label="Confirm sales order"><CheckCheck size={16} /></IconButton></Tooltip>
            )}
            {['CONFIRMED', 'PARTIALLY_RECEIVED'].includes(status) && (
              <Tooltip title="Fulfill order"><IconButton size="small" color="primary" onClick={() => setAction({ type: 'fulfill', order: row })} aria-label="Fulfill sales order"><Truck size={16} /></IconButton></Tooltip>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Sales orders"
        subtitle="Create, confirm and fulfill customer orders with live inventory awareness."
        icon={ShoppingCart}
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
            addLabel="New sales order"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search order number…"
          />
          {!query.isLoading && query.data?.items.length === 0 && !query.error ? (
            <EmptyState title="No sales orders yet" description="Create an order to start the order-to-cash cycle." icon={ShoppingCart} actionLabel="Create order" onAction={() => setFormOpen(true)} />
          ) : (
            <DataTable columns={columns} rows={query.data?.items ?? []} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Create sales order</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            <FormField label="Customer name" required value={form.customerName} onChange={(event) => update('customerName', event.target.value)} placeholder="Northwind Traders" />
            <FormField label="Customer email" type="email" value={form.customerEmail} onChange={(event) => update('customerEmail', event.target.value)} placeholder="orders@customer.com" />
            <FormField label="Warehouse code" required value={form.warehouseCode} onChange={(event) => update('warehouseCode', event.target.value)} placeholder="WH-MAIN" />
            <FormField label="Currency" required value={form.currency} onChange={(event) => update('currency', event.target.value)} placeholder="INR" />
            <FormField label="Tax rate (%)" type="number" value={form.taxRate} onChange={(event) => update('taxRate', event.target.value)} inputProps={{ min: 0, max: 100, step: '0.01' }} />
            <FormField label="Item SKU" required value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="LAPTOP-01" />
            <FormField label="Description" value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="Business laptop" />
            <FormField label="Quantity" type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
            <FormField label="Unit price" type="number" value={form.unitPrice} onChange={(event) => update('unitPrice', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.customerName.trim() || !form.warehouseCode.trim() || !form.sku || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                customerName: form.customerName,
                customerEmail: form.customerEmail || undefined,
                warehouseCode: form.warehouseCode,
                currency: form.currency || 'INR',
                taxRate: Number(form.taxRate),
                items: [{
                  sku: form.sku,
                  description: form.description || undefined,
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
        title={action?.type === 'confirm' ? 'Confirm this sales order?' : 'Fulfill this sales order?'}
        description={action?.type === 'confirm' ? 'Confirmation releases the order for fulfillment and invoicing.' : 'Fulfillment will issue stock and update the order status.'}
        confirmLabel={action?.type === 'confirm' ? 'Confirm order' : 'Fulfill order'}
        loading={actionMutation.isPending}
        onClose={() => setAction(null)}
        onConfirm={() => action && actionMutation.mutate(action)}
      />

      <RecordDialog open={Boolean(selected)} title="Sales order details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
