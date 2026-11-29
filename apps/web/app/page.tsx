'use client';

import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Alert from '@mui/material/Alert';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Eye,
  EyeOff,
  FileCheck2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { useAuth } from '@/components/AuthProvider';
import { FormField } from '@/components/FormField';
import { api, getErrorMessage } from '@/lib/api';
import type { AuthSession, AuthUser } from '@/lib/types';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

const demoAccounts = [
  { role: 'Administrator', email: 'admin@enterprisex.dev', icon: ShieldCheck },
  { role: 'Finance', email: 'finance@enterprisex.dev', icon: Wallet },
  { role: 'Procurement', email: 'procurement@enterprisex.dev', icon: FileCheck2 },
  { role: 'Warehouse', email: 'warehouse@enterprisex.dev', icon: Boxes },
  { role: 'Sales', email: 'sales@enterprisex.dev', icon: BarChart3 },
  { role: 'Manager', email: 'manager@enterprisex.dev', icon: Sparkles },
];

const highlights = [
  { icon: Wallet, title: 'Finance that reconciles itself', text: 'Invoices, payments, journals and periods in one ledger.' },
  { icon: Boxes, title: 'Inventory you can trust', text: 'Live stock, valuations and a complete movement ledger.' },
  { icon: FileCheck2, title: 'Procurement with guardrails', text: 'Purchase orders, receipts and approvals, fully traceable.' },
];

export default function LoginPage() {
  const router = useRouter();
  const { signIn, signOut, user, ready } = useAuth();
  const [email, setEmail] = useState('admin@enterprisex.dev');
  const [password, setPassword] = useState('Password123!');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumeUser, setResumeUser] = useState<AuthUser | null>(null);
  const checkedStoredSession = useRef(false);

  // A stored session is offered as an explicit choice, never a silent redirect.
  useEffect(() => {
    if (!ready || checkedStoredSession.current) return;
    checkedStoredSession.current = true;
    if (user) setResumeUser(user);
  }, [ready, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your credentials');
      return;
    }
    setLoading(true);
    try {
      const session = await api.post<AuthSession>('/auth/login', parsed.data);
      if (!session?.accessToken) throw new Error('The server returned an invalid login response');
      signIn(session);
      setResumeUser(null);
      router.replace('/dashboard');
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen bg-white">
      {/* Brand panel */}
      <aside className="relative hidden w-[46%] overflow-hidden bg-navy-900 px-12 py-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="ex-sidebar-pattern pointer-events-none absolute inset-0 opacity-70" />
        <div className="pointer-events-none absolute -left-24 top-1/4 h-96 w-96 rounded-full bg-emerald-500/20 blur-[110px]" />
        <div className="pointer-events-none absolute -right-32 bottom-0 h-96 w-96 rounded-full bg-cyan-500/10 blur-[120px]" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl ex-gradient shadow-lg shadow-emerald-500/20">
            <Boxes size={22} className="text-white" />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight">EnterpriseX</p>
            <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">ERP Workspace</p>
          </div>
        </div>

        <div className="relative max-w-lg animate-fade-up">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <Sparkles size={13} /> One system. Every operation.
          </span>
          <h1 className="mt-6 text-[42px] font-bold leading-[1.1] tracking-tight">
            Run your business with{' '}
            <span className="bg-gradient-to-r from-emerald-300 via-teal-300 to-cyan-300 bg-clip-text text-transparent">
              absolute clarity
            </span>
          </h1>
          <p className="mt-5 text-[15px] leading-7 text-slate-300">
            Connects procurement, inventory, sales and finance with real-time reporting and an auditable trail for every decision.
          </p>

          <div className="mt-10 space-y-4">
            {highlights.map((item) => (
              <div key={item.title} className="flex gap-3.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-emerald-300">
                  <item.icon size={17} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/10 pt-6 text-xs text-slate-500">
          <span>© 2026 EnterpriseX Systems</span>
          <span className="inline-flex items-center gap-1.5">
            <LockKeyhole size={12} /> Secure workspace
          </span>
        </div>
      </aside>

      {/* Form panel */}
      <section className="flex flex-1 items-center justify-center bg-canvas px-5 py-10 sm:px-10">
        <div className="w-full max-w-[440px] animate-fade-up">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl ex-gradient text-white">
              <Boxes size={20} />
            </div>
            <p className="text-lg font-bold text-slate-900">EnterpriseX</p>
          </div>

          <div className="ex-card p-7 shadow-lift sm:p-9">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h2>
            <p className="mt-1.5 text-sm text-slate-500">Sign in to your organization workspace to continue.</p>

            {resumeUser && (
              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                    <ShieldCheck size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-emerald-900">
                      Active session: {resumeUser.name || resumeUser.email}
                    </p>
                    <p className="mt-0.5 text-xs text-emerald-700">
                      You are signed in as {resumeUser.role}. Continue, or sign out to use another account.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => router.replace('/dashboard')}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                      >
                        Continue to dashboard
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          signOut();
                          setResumeUser(null);
                          setError(null);
                        }}
                        className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50"
                      >
                        Sign out / use another account
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <Alert severity="error" sx={{ mt: 4, borderRadius: 2.5 }}>
                <span className="text-sm font-medium">{error}</span>
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
              <FormField
                label="Work email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Mail size={17} className="text-slate-400" />
                    </InputAdornment>
                  ),
                }}
              />
              <FormField
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <LockKeyhole size={17} className="text-slate-400" />
                    </InputAdornment>
                  ),
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        size="small"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </IconButton>
                    </InputAdornment>
                  ),
                }}
              />

              <Button
                type="submit"
                variant="contained"
                fullWidth
                disabled={loading}
                endIcon={loading ? <CircularProgress size={17} color="inherit" /> : <ArrowRight size={17} />}
                sx={{ mt: 2, minHeight: 44, background: 'linear-gradient(135deg,#059669,#10B981,#0891B2)' }}
              >
                {loading ? 'Signing in…' : 'Sign in to workspace'}
              </Button>
            </form>

            <div className="mt-7 border-t border-slate-100 pt-6">
              <div className="mb-3 flex items-center justify-between">
                <p className="ex-section-title">Demo accounts</p>
                <span className="text-[11px] text-slate-400">Password: Password123!</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {demoAccounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    onClick={() => {
                      setEmail(account.email);
                      setPassword('Password123!');
                      setError(null);
                    }}
                    className="group flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/60"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-500 shadow-sm group-hover:text-emerald-600">
                      <account.icon size={14} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11px] font-semibold text-slate-700">{account.role}</span>
                      <span className="block truncate text-[10px] text-slate-400">{account.email}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="mt-5 text-center text-xs text-slate-400">
            Need access? Contact your ERP administrator.
          </p>
        </div>
      </section>
    </main>
  );
}
