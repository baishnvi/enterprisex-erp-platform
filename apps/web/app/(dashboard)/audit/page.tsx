'use client';

import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { Eye, ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorBanner } from '@/components/ErrorBanner';
import { ListToolbar } from '@/components/ListToolbar';
import { PageHeader } from '@/components/PageHeader';
import { RecordDialog } from '@/components/RecordDialog';
import { StatusChip } from '@/components/StatusChip';
import { useDebouncedValue, usePagedQuery } from '@/components/useApiQuery';
import { filterBySearch, formatDateTime } from '@/lib/format';
import type { AuditLog } from '@/lib/types';

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [selected, setSelected] = useState<AuditLog | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  // The audit list schema supports entity/action/user filters but not free-text search.
  const query = usePagedQuery<AuditLog>('audit', '/audit', { page, limit: 10 });
  const rows = filterBySearch(query.data?.items ?? [], debouncedSearch);

  const columns: DataTableColumn<AuditLog>[] = [
    { key: 'time', header: 'Timestamp', render: (row) => formatDateTime(row.createdAt ?? row.timestamp), minWidth: 170 },
    { key: 'actor', header: 'Actor', render: (row) => <span className="font-semibold text-slate-800">{row.actorName ?? row.actor ?? row.userId ?? 'System'}</span>, minWidth: 160 },
    { key: 'action', header: 'Action', render: (row) => <StatusChip status={row.action} /> },
    { key: 'entity', header: 'Entity', accessor: (row) => row.entityType, minWidth: 130 },
    { key: 'entityId', header: 'Entity ID', render: (row) => <span className="font-mono text-[11px] text-slate-500">{row.entityId ?? '—'}</span>, minWidth: 140 },
    { key: 'ip', header: 'IP address', accessor: (row) => row.ipAddress, minWidth: 130 },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <Tooltip title="View audit event"><IconButton size="small" onClick={() => setSelected(row)} aria-label="View audit event"><Eye size={16} /></IconButton></Tooltip>
      ),
    },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Audit trail"
        subtitle="An immutable record of every action taken across the ERP."
        icon={ScrollText}
        badge={`${query.data?.meta.total ?? 0} events`}
      />
      <ErrorBanner error={query.error} onRetry={() => void query.refetch()} />

      <div className="ex-card mb-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Activity log</h2>
            <p className="mt-0.5 text-xs text-slate-500">Filter by actor, action or entity type.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Tamper-evident logging
          </span>
        </div>
        <div className="px-5 py-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            searchPlaceholder="Search audit events…"
          />
          {!query.isLoading && rows.length === 0 && !query.error ? (
            <EmptyState title="No audit events found" description="User and system actions will be logged here automatically." icon={ScrollText} />
          ) : (
            <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} loading={query.isLoading} page={page} limit={10} total={query.data?.meta.total} onPageChange={setPage} />
          )}
        </div>
      </div>

      <RecordDialog open={Boolean(selected)} title="Audit event details" record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
