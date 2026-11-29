'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, Power, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { FormField } from '@/components/FormField';
import { ListToolbar } from '@/components/ListToolbar';
import { PageHeader } from '@/components/PageHeader';
import { RecordDialog } from '@/components/RecordDialog';
import { useToast } from '@/components/ToastProvider';
import { useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { formatDate, initials } from '@/lib/format';
import type { Vendor } from '@/lib/types';

interface VendorForm {
  code: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
}

const emptyForm: VendorForm = { code: '', name: '', email: '', phone: '', address: '', taxId: '' };

export default function VendorsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<VendorForm>(emptyForm);
  const [selected, setSelected] = useState<Vendor | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const query = usePagedQuery<Vendor>('vendors', '/vendors', {
    page,
    limit: 10,
    search: debouncedSearch || undefined,
  });

  function update(field: keyof VendorForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<Vendor>('/vendors', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendors'] });
      notify('Vendor created successfully');
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const toggleMutation = useMutation({
    mutationFn: (vendor: Vendor) => api.patch<Vendor>(`/vendors/${vendor.id}`, { isActive: !vendor.isActive }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendors'] });
      notify('Vendor status updated');
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<Vendor>[] = [
    {
      key: 'name',
      header: 'Vendor',
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-[11px] font-bold text-emerald-700">
            {initials(row.name)}
          </span>
          <div>
            <p className="font-semibold text-slate-800">{row.name}</p>
            <p className="text-[11px] text-slate-400">{row.code ?? 'No code'}</p>
          </div>
        </div>
      ),
      minWidth: 220,
    },
    { key: 'email', header: 'Contact', render: (row) => <span>{row.email ?? '—'}<span className="block text-[11px] text-slate-400">{row.phone ?? ''}</span></span>, minWidth: 200 },
    { key: 'taxId', header: 'Tax ID', accessor: (row) => row.taxId, minWidth: 170 },
    { key: 'status', header: 'Status', render: (row) => <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${row.isActive === false ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'}`}>{row.isActive === false ? 'Inactive' : 'Active'}</span> },
    { key: 'createdAt', header: 'Created', render: (row) => formatDate(row.createdAt), minWidth: 130 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-0.5">
          <Tooltip title="View details">
            <IconButton size="small" onClick={() => setSelected(row)} aria-label="View vendor details"><Eye size={16} /></IconButton>
          </Tooltip>
          <Tooltip title={row.isActive === false ? 'Activate' : 'Deactivate'}>
            <IconButton size="small" onClick={() => toggleMutation.mutate(row)} aria-label="Toggle vendor status"><Power size={16} /></IconButton>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Vendors"
        subtitle="Manage supplier master data, tax details and contact information."
        icon={Truck}
        badge={`${query.data?.meta.total ?? 0} total`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Supplier directory</h2>
            <p className="mt-0.5 text-xs text-slate-500">All vendors registered in your organization.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Synced with procurement
          </span>
        </div>
        <div className="border-t border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            addLabel="New vendor"
            onAdd={() => setFormOpen(true)}
            searchPlaceholder="Search by name, code or email…"
          />
          {!query.isLoading && query.data?.items.length === 0 && !query.error ? (
            <EmptyState
              title="No vendors found"
              description="Add your first supplier to start creating purchase orders."
              icon={Truck}
              actionLabel="Add vendor"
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
        <DialogTitle sx={{ fontWeight: 700 }}>Add a new vendor</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            <FormField label="Vendor code" required value={form.code} onChange={(event) => update('code', event.target.value)} placeholder="VEND-004" />
            <FormField label="Vendor name" required value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Acme Supplies" />
            <FormField label="Email" type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="billing@acme.example" />
            <FormField label="Phone" value={form.phone} onChange={(event) => update('phone', event.target.value)} placeholder="+91 22 4000 1000" />
            <FormField label="Tax ID" value={form.taxId} onChange={(event) => update('taxId', event.target.value)} placeholder="GSTIN…" />
            <FormField label="Address" value={form.address} onChange={(event) => update('address', event.target.value)} placeholder="Office address" sx={{ gridColumn: { sm: 'span 2' } }} multiline minRows={2} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFormOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.code.trim() || !form.name.trim() || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                code: form.code,
                name: form.name,
                email: form.email || undefined,
                phone: form.phone || undefined,
                taxId: form.taxId || undefined,
                address: form.address || undefined,
              })
            }
          >
            {createMutation.isPending ? 'Creating…' : 'Create vendor'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Vendor details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
