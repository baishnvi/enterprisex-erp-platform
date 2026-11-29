'use client';

import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, CircleUserRound, LogOut, Plus, RefreshCw, ShieldCheck, Table2 } from 'lucide-react';
import { useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { FormField } from '@/components/FormField';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/components/AuthProvider';
import { useToast } from '@/components/ToastProvider';
import { useApiQuery } from '@/components/useApiQuery';
import { api, getErrorMessage } from '@/lib/api';
import { asRecord, initials } from '@/lib/format';
import { useRouter } from 'next/navigation';
import type { Account } from '@/lib/types';

function normalizedAccounts(value: unknown): Account[] {
  const root = asRecord(value);
  const source = Array.isArray(root.items) ? root.items : Array.isArray(root.data) ? root.data : value;
  return Array.isArray(source) ? (source as Account[]) : [];
}

export default function SettingsPage() {
  const { user, refreshUser, signOut } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', type: 'ASSET', parentId: '' });
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [approvalDigest, setApprovalDigest] = useState(true);

  const accountsQuery = useApiQuery<unknown>(['accounts'], '/accounts', { params: { limit: 100 } });
  const accounts = normalizedAccounts(accountsQuery.data);

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => api.post<Account>('/accounts', payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      notify('Account created');
      setOpen(false);
      setForm({ code: '', name: '', type: 'ASSET', parentId: '' });
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<Account>[] = [
    { key: 'code', header: 'Code', render: (row) => <span className="font-mono text-xs font-semibold text-slate-700">{row.code}</span>, minWidth: 100 },
    { key: 'name', header: 'Account', accessor: (row) => row.name, minWidth: 190 },
    { key: 'type', header: 'Type', render: (row) => <Chip size="small" variant="outlined" label={String(row.type ?? '').replace(/_/g, ' ')} /> },
    { key: 'balance', header: 'Balance', align: 'right', render: (row) => (row.balance !== undefined ? Number(row.balance).toLocaleString() : '—') },
  ];

  function handleLogout() {
    signOut();
    router.replace('/');
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Settings"
        subtitle="Profile, organization preferences and chart of accounts configuration."
        icon={CircleUserRound}
      />
      <ErrorBanner error={accountsQuery.error} onRetry={() => void accountsQuery.refetch()} />

      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="ex-card p-5 lg:col-span-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar sx={{ width: 62, height: 62, bgcolor: '#0B1220', fontSize: 20, fontWeight: 700 }}>
              {initials(user?.name ?? 'ERP User')}
            </Avatar>
            <div className="flex-1">
              <h2 className="text-lg font-bold text-slate-900">{user?.name ?? 'ERP User'}</h2>
              <p className="text-sm text-slate-500">{user?.email ?? 'Not signed in'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Chip size="small" color="success" variant="outlined" label={(user?.role ?? 'USER').replace(/_/g, ' ')} />
                {user?.branchName && <Chip size="small" variant="outlined" label={user.branchName} />}
                {user?.warehouseName && <Chip size="small" variant="outlined" label={user.warehouseName} />}
              </div>
            </div>
            <Button variant="outlined" startIcon={<RefreshCw size={16} />} onClick={() => void refreshUser()}>Refresh profile</Button>
          </div>
          <Divider sx={{ my: 3 }} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              { label: 'Organization', value: user?.orgName ?? 'EnterpriseX', icon: Building2 },
              { label: 'User ID', value: String(user?.id ?? '—').slice(0, 12), icon: CircleUserRound },
              { label: 'Session', value: 'JWT bearer · active', icon: ShieldCheck },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <div className="flex items-center gap-2 text-slate-400"><item.icon size={15} /><span className="text-[11px] font-semibold uppercase tracking-wide">{item.label}</span></div>
                <p className="mt-1.5 truncate text-sm font-semibold text-slate-800">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="ex-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <Bell size={18} className="text-emerald-500" />
            <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div><p className="text-sm font-medium text-slate-700">Email alerts</p><p className="text-xs text-slate-400">Critical system events</p></div>
              <Switch checked={emailAlerts} onChange={(event) => setEmailAlerts(event.target.checked)} color="primary" />
            </div>
            <Divider />
            <div className="flex items-center justify-between gap-4">
              <div><p className="text-sm font-medium text-slate-700">Approval digest</p><p className="text-xs text-slate-400">Daily pending requests</p></div>
              <Switch checked={approvalDigest} onChange={(event) => setApprovalDigest(event.target.checked)} color="primary" />
            </div>
            <Divider />
            <Button fullWidth variant="outlined" color="error" startIcon={<LogOut size={16} />} onClick={handleLogout}>
              Sign out
            </Button>
          </div>
        </div>
      </section>

      <section className="ex-card mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Table2 size={18} className="text-emerald-500" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Chart of accounts</h2>
              <p className="mt-0.5 text-xs text-slate-500">Accounts used for journal postings and reconciliation.</p>
            </div>
          </div>
          <Button size="small" variant="contained" startIcon={<Plus size={16} />} onClick={() => setOpen(true)}>Add account</Button>
        </div>
        <div className="px-5 py-4">
          {!accountsQuery.isLoading && accounts.length === 0 && !accountsQuery.error ? (
            <EmptyState
              title="No accounts configured"
              description="Add accounts to enable journal postings and reconciliation."
              icon={Table2}
              actionLabel="Add account"
              onAction={() => setOpen(true)}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={accounts}
              rowKey={(row) => row.id ?? row.code}
              loading={accountsQuery.isLoading}
              emptyMessage="No accounts configured"
            />
          )}
        </div>
      </section>

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Add chart of accounts entry</DialogTitle>
        <DialogContent dividers>
          <div className="space-y-2 pt-2">
            <FormField label="Code" required value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} placeholder="6100" />
            <FormField label="Name" required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Depreciation Expense" />
            <FormField select label="Type" value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}>
              {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((type) => <MenuItem key={type} value={type}>{type}</MenuItem>)}
            </FormField>
            <FormField
              select
              label="Parent account"
              value={form.parentId}
              onChange={(event) => setForm((current) => ({ ...current, parentId: event.target.value }))}
              helperText="Optional — accounts use the parent's ID, not its code"
            >
              <MenuItem value="">None (top level)</MenuItem>
              {accounts.map((account) => (
                <MenuItem key={account.id} value={account.id}>{account.code} — {account.name}</MenuItem>
              ))}
            </FormField>
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setOpen(false)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            disabled={!form.code.trim() || !form.name.trim() || createMutation.isPending}
            onClick={() =>
              createMutation.mutate({
                code: form.code,
                name: form.name,
                type: form.type,
                parentId: form.parentId || undefined,
              })
            }
          >
            {createMutation.isPending ? 'Saving…' : 'Add account'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
