'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, FileCheck2, ShieldCheck, XCircle } from 'lucide-react';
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
import type { Approval } from '@/lib/types';

/** The API decides with the full ApprovalStatus enum values APPROVED / REJECTED. */
type Decision = 'APPROVED' | 'REJECTED';
interface DecisionTarget { approval: Approval; decision: Decision }

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [target, setTarget] = useState<DecisionTarget | null>(null);
  const [comment, setComment] = useState('');
  const [selected, setSelected] = useState<Approval | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  // The approvals list endpoint does not expose a search query parameter.
  const query = usePagedQuery<Approval>('approvals', '/approvals', { page, limit: 10 });
  const rows = filterBySearch(query.data?.items ?? [], debouncedSearch);

  const decideMutation = useMutation({
    mutationFn: (input: DecisionTarget) =>
      api.post<Approval>(`/approvals/${input.approval.id}/decide`, {
        decision: input.decision,
        comment: comment || undefined,
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
      notify(variables.decision === 'APPROVED' ? 'Request approved' : 'Request rejected');
      setTarget(null);
      setComment('');
    },
    onError: (error) => notify(getErrorMessage(error), 'error'),
  });

  const columns: DataTableColumn<Approval>[] = [
    {
      key: 'title',
      header: 'Request',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-800">
            {row.title ?? `${row.entityType ?? 'Request'} ${String(row.entityId ?? '').slice(0, 8)}`}
          </p>
          <p className="text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</p>
        </div>
      ),
      minWidth: 230,
    },
    { key: 'type', header: 'Type', render: (row) => <StatusChip status={row.type ?? row.entityType} /> },
    {
      key: 'requestedBy',
      header: 'Requested by',
      render: (row) => row.requestedBy ?? row.approver?.name ?? '—',
      minWidth: 160,
    },
    { key: 'assignee', header: 'Approver', render: (row) => row.assigneeName ?? row.approver?.name, minWidth: 160 },
    { key: 'risk', header: 'Risk', render: (row) => <StatusChip status={row.risk ?? 'NORMAL'} /> },
    { key: 'status', header: 'Status', render: (row) => <StatusChip status={row.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const pending = String(row.status ?? '').toUpperCase() === 'PENDING';
        return (
          <div className="flex justify-end gap-0.5">
            <Tooltip title="View request"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View approval"><Eye size={16} /></IconButton></Tooltip>
            {pending && (
              <>
                <Tooltip title="Approve">
                  <IconButton size="small" color="primary" onClick={() => setTarget({ approval: row, decision: 'APPROVED' })} aria-label="Approve request">
                    <CheckCircle2 size={16} />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Reject">
                  <IconButton size="small" color="error" onClick={() => setTarget({ approval: row, decision: 'REJECTED' })} aria-label="Reject request">
                    <XCircle size={16} />
                  </IconButton>
                </Tooltip>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Approvals"
        subtitle="Review and decide on requests routed through your governance workflows."
        icon={ShieldCheck}
        badge={`${query.data?.meta.total ?? 0} requests`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            searchPlaceholder="Search approval requests…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState title="Nothing awaiting review" description="Approval requests will appear here when a workflow needs a decision." icon={FileCheck2} />
          ) : (
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <Dialog open={Boolean(target)} onClose={() => setTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {target?.decision === 'APPROVED' ? 'Approve request' : 'Reject request'}
        </DialogTitle>
        <DialogContent dividers>
          <p className="mb-3 text-sm text-slate-600">
            {target?.approval.title ?? 'This request'} will be {target?.decision === 'APPROVED' ? 'approved' : 'rejected'} and recorded in the audit trail.
          </p>
          <FormField
            label="Comment"
            multiline
            minRows={3}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Add context for your decision (optional)"
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setTarget(null)} color="inherit">Cancel</Button>
          <Button
            variant="contained"
            color={target?.decision === 'REJECTED' ? 'error' : 'primary'}
            disabled={decideMutation.isPending}
            onClick={() => target && decideMutation.mutate(target)}
          >
            {decideMutation.isPending ? 'Saving…' : target?.decision === 'APPROVED' ? 'Confirm approval' : 'Confirm rejection'}
          </Button>
        </DialogActions>
      </Dialog>

      <RecordDialog open={Boolean(selected)} title="Approval details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
