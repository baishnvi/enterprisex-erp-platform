'use client';

import Skeleton from '@mui/material/Skeleton';
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react';

type Tone = 'emerald' | 'blue' | 'violet' | 'amber' | 'rose' | 'slate';

const toneStyles: Record<Tone, { icon: string; glow: string }> = {
  emerald: { icon: 'bg-emerald-50 text-emerald-600', glow: 'from-emerald-500/20' },
  blue: { icon: 'bg-sky-50 text-sky-600', glow: 'from-sky-500/20' },
  violet: { icon: 'bg-violet-50 text-violet-600', glow: 'from-violet-500/20' },
  amber: { icon: 'bg-amber-50 text-amber-600', glow: 'from-amber-500/20' },
  rose: { icon: 'bg-rose-50 text-rose-600', glow: 'from-rose-500/20' },
  slate: { icon: 'bg-slate-100 text-slate-600', glow: 'from-slate-400/20' },
};

interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
  change?: string | number | null;
  loading?: boolean;
}

export function StatCard({ label, value, icon: Icon, tone = 'emerald', hint, change, loading = false }: StatCardProps) {
  const style = toneStyles[tone];
  const changeText = change === undefined || change === null ? '' : String(change);
  const positive = !changeText.startsWith('-');

  if (loading) {
    return (
      <div className="ex-card p-5">
        <Skeleton variant="rounded" width={42} height={42} />
        <Skeleton variant="text" width="62%" height={18} sx={{ mt: 2 }} />
        <Skeleton variant="text" width="38%" height={32} />
      </div>
    );
  }

  return (
    <div className="ex-card ex-card-hover group relative overflow-hidden p-5">
      <div className={`pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-gradient-to-br ${style.glow} to-transparent blur-2xl`} />
      <div className="relative flex items-start justify-between gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${style.icon}`}>
          <Icon size={19} strokeWidth={1.9} />
        </div>
        {changeText && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              positive ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
            }`}
          >
            {positive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {changeText}
          </span>
        )}
      </div>
      <p className="relative mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="relative mt-1 truncate text-[26px] font-bold tracking-tight text-slate-900">{value}</p>
      {hint && <p className="relative mt-1 truncate text-xs text-slate-400">{hint}</p>}
    </div>
  );
}
