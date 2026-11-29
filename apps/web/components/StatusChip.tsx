'use client';

import Chip from '@mui/material/Chip';

type Tone = 'default' | 'primary' | 'success' | 'warning' | 'error' | 'info' | 'secondary';

const statusTones: Array<{ match: RegExp; tone: Tone }> = [
  { match: /^(approved|posted|paid|fulfilled|received|completed|success|active|open|synced|done|executed)$/i, tone: 'success' },
  { match: /^(pending|in.review|waiting|queued|processing|running|draft|scheduled)$/i, tone: 'info' },
  { match: /^(rejected|failed|error|cancelled|canceled|overdue|blocked|inactive|closed)$/i, tone: 'error' },
  { match: /^(submitted|confirmed|escalated|attention|partial|warning)$/i, tone: 'warning' },
];

export function StatusChip({ status, label }: { status?: string | null; label?: string }) {
  const value = status ?? '';
  const tone: Tone = statusTones.find((entry) => entry.match.test(value))?.tone ?? 'default';
  return (
    <Chip
      size="small"
      variant="outlined"
      color={tone}
      label={label ?? (value ? value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—')}
      sx={{
        borderColor: tone === 'default' ? '#E2E8F0' : undefined,
        bgcolor: tone === 'default' ? '#F8FAFC' : undefined,
        fontWeight: 650,
      }}
    />
  );
}
