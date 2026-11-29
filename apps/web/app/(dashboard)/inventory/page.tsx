'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Boxes, Eye, Layers3, PackagePlus, TriangleAlert } from 'lucide-react';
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
import { useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { filterBySearch, formatDate, formatMoney } from '@/lib/format';
import type { InventoryItem, LedgerEntry } from '@/lib/types';

interface AdjustmentForm {
  sku: string;
  quantity: string;
  reason: string;
  warehouseCode: string;
  unitCost: string;
}

const emptyForm: AdjustmentForm = {
  sku: '',
  quantity: '',
  reason: 'CYCLE COUNT CORRECTION',
  warehouseCode: 'WH-MAIN',
  unitCost: '0',
};

export default function InventoryPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [tab, setTab] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<AdjustmentForm>(emptyForm);
  const [selected, setSelected] = useState<InventoryItem | LedgerEntry | null>(null);

  useEffect(() => {
    setPage(1);
    setSearch('');
  }, [tab]);
  useEffect(() => setPage(1), [debouncedSearch]);

  const itemsQuery = usePagedQuery<InventoryItem>('inventory-items', '/inventory/items', { page, limit: 10 });
  const ledgerQuery = usePagedQuery<LedgerEntry>('inventory-ledger', '/inventory/ledger', { page, limit: 10 });
  const activeQuery = tab === 0 ? itemsQuery : ledgerQuery;
  const activeRows = filterBySearch<InventoryItem | LedgerEntry>(activeQuery.data?.items ?? [], debouncedSearch);

  function update(field: keyof AdjustmentForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const adjustMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<unknown>('/inventory/adjustments', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      notify('Inventory adjustment posted');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const items = itemsQuery.data?.items ?? [];
  const lowStock = items.filter((item) => item.reorderLevel !== undefined && (item.quantity ?? 0) <= item.reorderLevel).length;
  const stockValue = items.reduce(
    (sum, item) => sum + (item.stockValue ?? item.value ?? (item.quantity ?? 0) * (item.averageCost ?? 0)),
    0,
  );

  const itemColumns: DataTableColumn<InventoryItem>[] = [
    {
      key: 'item',
      header: 'Item',
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-600"><Boxes size={15} /></span>
          <div>
            <p className="font-semibold text-slate-800">{row.name}</p>
            <p className="text-[11px] text-slate-400">{row.sku}</p>
          </div>
        </div>
      ),
      minWidth: 220,
    },
    {
      key: 'quantity',
      header: 'On hand',
      align: 'right',
      render: (row) => (
        <span className={`font-semibold tabular-nums ${row.reorderLevel !== undefined && (row.quantity ?? 0) <= row.reorderLevel ? 'text-rose-600' : 'text-slate-800'}`}>
          {row.quantity ?? 0} <span className="text-[11px] font-normal text-slate-400">{row.unit ?? ''}</span>
        </span>
      ),
    },
    { key: 'cost', header: 'Avg cost', align: 'right', render: (row) => (row.averageCost !== undefined ? formatMoney(row.averageCost) : '—') },
    { key: 'value', header: 'Value', align: 'right', render: (row) => (row.stockValue !== undefined || row.value !== undefined || row.averageCost !== undefined ? <span className="font-semibold">{formatMoney(row.stockValue ?? row.value ?? (row.quantity ?? 0) * (row.averageCost ?? 0))}</span> : '—') },
    { key: 'warehouse', header: 'Warehouse', accessor: (row) => row.warehouse?.name ?? row.warehouseName, minWidth: 140 },
    { key: 'updated', header: 'Updated', render: (row) => formatDate(row.updatedAt), minWidth: 125 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-0.5">
          <Tooltip title="View item"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View item details"><Eye size={16} /></IconButton></Tooltip>
          <Tooltip title="Adjust stock">
            <IconButton size="small" onClick={() => { setForm((current) => ({ ...current, sku: row.sku })); setFormOpen(true); }} aria-label="Adjust stock">
              <PackagePlus size={16} />
            </IconButton>
          </Tooltip>
        </div>
      ),
    },
  ];

  const ledgerColumns: DataTableColumn<LedgerEntry>[] = [
    {
      key: 'item',
      header: 'Item',
      render: (row) => (
        <div><p className="font-semibold text-slate-800">{row.itemName ?? row.sku ?? 'Item'}</p><p className="text-[11px] text-slate-400">{row.sku ?? row.itemId ?? ''}</p></div>
      ),
      minWidth: 200,
    },
    { key: 'type', header: 'Movement', render: (row) => <StatusChip status={row.movementType ?? row.type} /> },
    { key: 'quantity', header: 'Quantity', align: 'right', render: (row) => (row.quantity !== undefined ? <span className="tabular-nums">{row.quantity > 0 ? '+' : ''}{row.quantity}</span> : '—') },
    { key: 'balance', header: 'Balance value', align: 'right', render: (row) => (row.balanceValue !== undefined ? formatMoney(row.balanceValue) : row.balanceAfter ?? '—') },
    { key: 'reference', header: 'Reference', accessor: (row) => row.reference, minWidth: 140 },
    { key: 'date', header: 'Date', render: (row) => formatDate(row.createdAt), minWidth: 125 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View movement"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View ledger entry"><Eye size={16} /></IconButton></Tooltip>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Inventory"
        subtitle="Track stock levels, valuations and every movement in the ledger."
        icon={Boxes}
        badge={`${itemsQuery.data?.meta.total ?? 0} items`}
        actions={
          <Button variant="contained" startIcon={<PackagePlus size={17} />} onClick={() => setFormOpen(true)}>
            New adjustment
          </Button>
        }
      />

      <section className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Items on page" value={items.length} icon={Layers3} tone="blue" loading={itemsQuery.isLoading} />
        <StatCard label="Low stock" value={lowStock} icon={TriangleAlert} tone="amber" loading={itemsQuery.isLoading} hint="At or below reorder level" />
        <StatCard label="Stock value" value={formatMoney(stockValue)} icon={Boxes} tone="emerald" loading={itemsQuery.isLoading} hint="Based on average cost" />
      </section>

      <ErrorBanner error={activeQuery.error} onRetry={() => void activeQuery.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 pt-3">
          <Tabs value={tab} onChange={(_, value: number) => setTab(value)} textColor="primary" indicatorColor="primary">
            <Tab label="Stock items" />
            <Tab label="Movement ledger" />
          </Tabs>
        </div>
        <div className="px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void activeQuery.refetch()}
            refreshing={activeQuery.isFetching}
            searchPlaceholder={tab === 0 ? 'Search SKU or item name…' : 'Search ledger entries…'}
          />
          {!activeQuery.isLoading && activeRows.length === 0 && !activeQuery.error ? (
            <EmptyState
              title={tab === 0 ? 'No inventory items' : 'No ledger movements'}
              description={tab === 0 ? 'Receive goods to add stock to your warehouse.' : 'Movements will appear as stock is received, issued or adjusted.'}
              icon={Layers3}
            />
          ) : tab === 0 ? (
            <DataTable columns={itemColumns} rows={activeRows as InventoryItem[]} rowKey={(row) => row.id} loading={itemsQuery.isLoading} page={page} limit={10} total={itemsQuery.data?.meta.total} onPageChange={setPage} />
          ) : (
            <DataTable columns={ledgerColumns} rows={activeRows as LedgerEntry[]} rowKey={(row) => row.id} loading={ledgerQuery.isLoading} page={page} limit={10} total={ledgerQuery.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Adjust inventory</DialogTitle>
        <DialogContent dividers>
          <div className="space-y-2 pt-2">
            <FormField label="SKU" required value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="LAPTOP-01" />
            <FormField label="Warehouse code" value={form.warehouseCode} onChange={(event) => update('warehouseCode', event.target.value)} placeholder="WH-MAIN" />
            <FormField label="Quantity change" required type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} helperText="Use a negative number to reduce stock" />
            <FormField label="Unit cost" type="number" value={form.unitCost} onChange={(event) => update('unitCost', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
            <FormField label="Reason" required value={form.reason} onChange={(event) => update('reason', event.target.value)} placeholder="Cycle count correction" />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.sku || !form.quantity || Number(form.quantity) === 0 || !form.reason.trim() || adjustMutation.isPending}
            onClick={() =>
              adjustMutation.mutate({
                sku: form.sku,
                warehouseCode: form.warehouseCode || undefined,
                quantity: Number(form.quantity),
                unitCost: Number(form.unitCost),
                reason: form.reason,
              })
            }
          >
            {adjustMutation.isPending ? 'Posting…' : 'Post adjustment'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Record details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
