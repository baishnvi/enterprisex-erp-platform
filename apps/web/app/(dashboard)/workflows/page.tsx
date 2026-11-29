'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, GitBranch, Play, Workflow as WorkflowIcon } from 'lucide-react';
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
import type { WorkflowExecution } from '@/lib/types';

type FlowKind = 'purchase-to-pay' | 'order-to-cash';

interface WorkflowForm {
  vendorCode: string;
  customerName: string;
  warehouseCode: string;
  departmentCode: string;
  sku: string;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
}

const emptyForm: WorkflowForm = {
  vendorCode: '',
  customerName: '',
  warehouseCode: 'WH-MAIN',
  departmentCode: '',
  sku: '',
  description: '',
  quantity: '1',
  unitPrice: '0',
  taxRate: '0',
};

export default function WorkflowsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [flow, setFlow] = useState<FlowKind | null>(null);
  const [form, setForm] = useState<WorkflowForm>(emptyForm);
  const [selected, setSelected] = useState<WorkflowExecution | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  // Workflow executions are integration jobs; the list schema has no search field.
  const query = usePagedQuery<WorkflowExecution>('workflows', '/workflows', { page, limit: 10 });
  const rows = filterBySearch(query.data?.items ?? [], debouncedSearch);

  function update(field: keyof WorkflowForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function payload(): unknown {
    if (flow === 'purchase-to-pay') {
      return {
        vendorCode: form.vendorCode,
        warehouseCode: form.warehouseCode,
        departmentCode: form.departmentCode || undefined,
        items: [{
          sku: form.sku,
          description: form.description || form.sku,
          quantity: Number(form.quantity),
          unitPrice: Number(form.unitPrice),
        }],
        taxRate: Number(form.taxRate),
      };
    }
    return {
      customerName: form.customerName,
      warehouseCode: form.warehouseCode,
      items: [{
        sku: form.sku,
        quantity: Number(form.quantity),
        unitPrice: Number(form.unitPrice),
      }],
      taxRate: Number(form.taxRate),
    };
  }

  function canStart(): boolean {
    if (!form.sku.trim() || !form.warehouseCode.trim() || Number(form.quantity) <= 0) return false;
    return flow === 'purchase-to-pay' ? Boolean(form.vendorCode.trim()) : Boolean(form.customerName.trim().length >= 2);
  }

  const runMutation = useMutation({
    mutationFn: () => api.post<WorkflowExecution>(`/workflows/${flow}`, payload()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workflows'] });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
      notify(`${flow === 'purchase-to-pay' ? 'Purchase-to-pay' : 'Order-to-cash'} workflow started`);
      setFlow(null);
      setForm(emptyForm);
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<WorkflowExecution>[] = [
    {
      key: 'id',
      header: 'Execution',
      render: (row) => <span className="font-mono text-[11px] text-slate-600">{String(row.id).slice(0, 10)}</span>,
      minWidth: 130,
    },
    { key: 'workflow', header: 'Workflow', render: (row) => <StatusChip status={row.workflow ?? row.name ?? row.type} /> },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    { key: 'step', header: 'Current step', accessor: (row) => row.currentStep, minWidth: 150 },
    { key: 'started', header: 'Started', render: (row) => formatDateTime(row.startedAt), minWidth: 165 },
    { key: 'completed', header: 'Completed', render: (row) => (row.completedAt ? formatDateTime(row.completedAt) : '—'), minWidth: 165 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View execution"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View workflow execution"><Eye size={16} /></IconButton></Tooltip>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Workflows"
        subtitle="Orchestrate purchase-to-pay and order-to-cash processes end to end."
        icon={WorkflowIcon}
        badge={`${query.data?.meta.total ?? 0} executions`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <section className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="ex-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Purchase-to-pay</h2>
              <p className="mt-0.5 text-xs text-slate-500">From vendor selection to payment settlement.</p>
            </div>
            <GitBranch size={18} className="text-emerald-500" />
          </div>
          <Stepper alternativeLabel activeStep={-1}>
            {['PO created', 'Approval', 'Receipt', 'Invoice', 'Payment'].map((label) => (
              <Step key={label}><StepLabel>{label}</StepLabel></Step>
            ))}
          </Stepper>
          <Button size="small" variant="outlined" startIcon={<Play size={15} />} sx={{ mt: 3 }} onClick={() => { setForm(emptyForm); setFlow('purchase-to-pay'); }}>
            Start workflow
          </Button>
        </div>

        <div className="ex-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Order-to-cash</h2>
              <p className="mt-0.5 text-xs text-slate-500">From confirmed order to collected cash.</p>
            </div>
            <GitBranch size={18} className="text-sky-500" />
          </div>
          <Stepper alternativeLabel activeStep={-1}>
            {['Order', 'Confirm', 'Fulfill', 'Invoice', 'Collect'].map((label) => (
              <Step key={label}><StepLabel>{label}</StepLabel></Step>
            ))}
          </Stepper>
          <Button size="small" variant="outlined" startIcon={<Play size={15} />} sx={{ mt: 3 }} onClick={() => { setForm(emptyForm); setFlow('order-to-cash'); }}>
            Start workflow
          </Button>
        </div>
      </section>

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            searchPlaceholder="Search workflow executions…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState title="No workflow executions" description="Start a workflow above to orchestrate a complete business process." icon={WorkflowIcon} />
          ) : (
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={Boolean(flow)} onClose={() => setFlow(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Start {flow === 'purchase-to-pay' ? 'purchase-to-pay' : 'order-to-cash'}</DialogTitle>
        <DialogContent dividers>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            {flow === 'purchase-to-pay' ? (
              <>
                <FormField label="Vendor code" required value={form.vendorCode} onChange={(event) => update('vendorCode', event.target.value)} placeholder="VEND-001" />
                <FormField label="Department code" value={form.departmentCode} onChange={(event) => update('departmentCode', event.target.value)} placeholder="Optional" />
              </>
            ) : (
              <FormField label="Customer name" required value={form.customerName} onChange={(event) => update('customerName', event.target.value)} placeholder="Northwind Traders" />
            )}
            <FormField label="Warehouse code" required value={form.warehouseCode} onChange={(event) => update('warehouseCode', event.target.value)} placeholder="WH-MAIN" />
            <FormField label="SKU" required value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="LAPTOP-01" />
            {flow === 'purchase-to-pay' && (
              <FormField label="Description" value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="Business laptop" />
            )}
            <FormField label="Quantity" required type="number" value={form.quantity} onChange={(event) => update('quantity', event.target.value)} inputProps={{ min: 1 }} />
            <FormField label="Unit price" type="number" value={form.unitPrice} onChange={(event) => update('unitPrice', event.target.value)} inputProps={{ min: 0, step: '0.01' }} />
            <FormField label="Tax rate (%)" type="number" value={form.taxRate} onChange={(event) => update('taxRate', event.target.value)} inputProps={{ min: 0, max: 100, step: '0.01' }} />
          </div>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setFlow(null)} color="inherit">Cancel</Button>
          <Button variant="contained" disabled={!canStart() || runMutation.isPending} onClick={() => runMutation.mutate()}>
            {runMutation.isPending ? 'Starting…' : 'Start workflow'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Execution details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
