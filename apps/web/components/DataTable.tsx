'use client';

import Pagination from '@mui/material/Pagination';
import Skeleton from '@mui/material/Skeleton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { ReactNode } from 'react';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  accessor?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyMessage?: string;
  onRowClick?: (row: T) => void;
  page?: number;
  limit?: number;
  total?: number;
  onPageChange?: (page: number) => void;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyMessage = 'No records found',
  onRowClick,
  page = 1,
  limit = 10,
  total,
  onPageChange,
}: DataTableProps<T>) {
  const skeletonRows = [0, 1, 2, 3, 4];
  const showPagination = typeof total === 'number' && Boolean(onPageChange);
  const pageCount = Math.max(1, Math.ceil((total ?? 0) / Math.max(1, limit)));

  return (
    <div className="overflow-hidden rounded-card border border-slate-200/80 bg-white">
      <TableContainer sx={{ maxHeight: 620 }}>
        <Table stickyHeader size="small" aria-label="data table">
          <TableHead>
            <TableRow sx={{ backgroundColor: '#F8FAFC' }}>
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  align={column.align ?? 'left'}
                  sx={{ minWidth: column.minWidth, borderBottom: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}
                >
                  {column.header}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading
              ? skeletonRows.map((index) => (
                  <TableRow key={`skeleton-${index}`}>
                    {columns.map((column) => (
                      <TableCell key={column.key}>
                        <Skeleton variant="text" width={`${45 + ((index * 17 + column.key.length * 3) % 50)}%`} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              : rows.length === 0
                ? (
                    <TableRow>
                      <TableCell colSpan={columns.length} align="center" sx={{ py: 7 }}>
                        <div className="flex flex-col items-center gap-1.5 text-slate-500">
                          <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <span className="text-lg">∅</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-700">{emptyMessage}</p>
                          <p className="text-xs text-slate-400">Try adjusting your search or create a new record.</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                : rows.map((row) => (
                    <TableRow
                      key={rowKey(row)}
                      hover
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      sx={{ cursor: onRowClick ? 'pointer' : 'default', '&:last-child td, &:last-child th': { border: 0 } }}
                    >
                      {columns.map((column) => (
                        <TableCell key={column.key} align={column.align ?? 'left'}>
                          {column.render ? column.render(row) : (column.accessor ? column.accessor(row) ?? '—' : '—')}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
          </TableBody>
        </Table>
      </TableContainer>
      {showPagination && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row">
          <p className="text-xs text-slate-500">
            Showing <span className="font-semibold text-slate-700">{rows.length}</span> of{' '}
            <span className="font-semibold text-slate-700">{total ?? 0}</span> records
          </p>
          <Pagination
            size="small"
            shape="rounded"
            color="primary"
            count={pageCount}
            page={Math.min(page, pageCount)}
            onChange={(_, value) => onPageChange?.(value)}
          />
        </div>
      )}
    </div>
  );
}
