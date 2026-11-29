'use client';

import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import { X } from 'lucide-react';
import { asArray, asRecord } from '@/lib/format';

interface RecordDialogProps {
  open: boolean;
  title: string;
  record: unknown;
  onClose: () => void;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '[unavailable]';
  }
}

export function RecordDialog({ open, title, record, onClose }: RecordDialogProps) {
  const entries = Object.entries(asRecord(record)).filter(([key]) => key !== '__meta');
  const rootArray = Array.isArray(record) ? asArray(record) : [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontWeight: 700 }}>
        {title}
        <IconButton size="small" onClick={onClose} aria-label="Close details">
          <X size={18} />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {rootArray.length > 0 ? (
          <div className="space-y-2 py-1">
            {rootArray.map((item, index) => (
              <pre key={index} className="overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                {displayValue(item)}
              </pre>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No details available.</p>
        ) : (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 py-1 sm:grid-cols-2">
            {entries.map(([key, value]) => (
              <div key={key} className="border-b border-slate-100 pb-2.5 last:border-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  {key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')}
                </dt>
                <dd className="mt-1 break-words text-sm text-slate-800">
                  {Array.isArray(value) ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Chip size="small" label={`${value.length} item(s)`} variant="outlined" />
                    </div>
                  ) : (
                    <span className="whitespace-pre-wrap">{displayValue(value)}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
