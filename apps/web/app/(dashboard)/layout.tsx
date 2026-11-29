'use client';

import Avatar from '@mui/material/Avatar';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  ChevronDown,
  CircleUserRound,
  ClipboardList,
  FileCheck2,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu as MenuIcon,
  PackageCheck,
  PlugZap,
  Receipt,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Wallet,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { getAccessToken } from '@/lib/auth';
import { initials } from '@/lib/format';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
      { label: 'Reports', href: '/reports', icon: BarChart3 },
    ],
  },
  {
    label: 'Procurement',
    items: [
      { label: 'Purchase Orders', href: '/purchase-orders', icon: ClipboardList },
      { label: 'Goods Receipts', href: '/goods-receipts', icon: PackageCheck },
      { label: 'Vendors', href: '/vendors', icon: Truck },
    ],
  },
  {
    label: 'Inventory',
    items: [{ label: 'Inventory', href: '/inventory', icon: Boxes }],
  },
  {
    label: 'Sales',
    items: [{ label: 'Sales Orders', href: '/sales-orders', icon: ShoppingCart }],
  },
  {
    label: 'Finance',
    items: [
      { label: 'Invoices', href: '/invoices', icon: FileText },
      { label: 'Payments', href: '/payments', icon: Receipt },
    ],
  },
  {
    label: 'Governance',
    items: [
      { label: 'Approvals', href: '/approvals', icon: FileCheck2, badge: '!' },
      { label: 'Audit Trail', href: '/audit', icon: ScrollText },
      { label: 'Integrations', href: '/integrations', icon: PlugZap },
      { label: 'Workflows', href: '/workflows', icon: Workflow },
      { label: 'Settings', href: '/settings', icon: Settings },
    ],
  },
];

const flatNav = navGroups.flatMap((group) => group.items);

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="ex-sidebar-pattern flex h-full flex-col bg-navy-900 text-white">
      <div className="flex h-[72px] shrink-0 items-center gap-3 border-b border-white/10 px-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl ex-gradient shadow-lg shadow-emerald-500/20">
          <Boxes size={20} />
        </div>
        <div className="min-w-0">
          <p className="text-[15px] font-bold leading-tight tracking-tight">EnterpriseX</p>
          <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">ERP Workspace</p>
        </div>
      </div>

      <nav className="hide-scrollbar flex-1 overflow-y-auto px-3 py-5">
        {navGroups.map((group) => (
          <div key={group.label} className="mb-5">
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                      active
                        ? 'bg-gradient-to-r from-emerald-500/20 to-transparent text-white'
                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                    }`}
                  >
                    {active && <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-emerald-400" />}
                    <item.icon size={17} strokeWidth={active ? 2.1 : 1.8} className={active ? 'text-emerald-400' : ''} />
                    <span className="flex-1">{item.label}</span>
                    {item.badge && (
                      <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-300">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/10 p-4">
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.07] px-3 py-2.5">
          <Activity size={15} className="text-emerald-400" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-emerald-300">All systems operational</p>
            <p className="text-[10px] text-slate-500">Live API connection</p>
          </div>
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10B981]" />
        </div>
        <Link
          href="/settings"
          onClick={onNavigate}
          className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/5"
        >
          <LifeBuoy size={16} className="text-slate-500" />
          <span className="text-xs text-slate-400">Help & configuration</span>
        </Link>
      </div>
    </div>
  );
}

function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const router = useRouter();
  const results = useMemo(
    () => flatNav.filter((item) => item.label.toLowerCase().includes(query.toLowerCase())).slice(0, 8),
    [query],
  );

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  function go(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogContent sx={{ p: 0 }}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <Search size={18} className="text-slate-400" />
          <TextField
            autoFocus
            variant="standard"
            fullWidth
            placeholder="Search pages and modules…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0]) go(results[0].href);
            }}
            InputProps={{ disableUnderline: true }}
            sx={{ my: 1.5 }}
          />
          <IconButton size="small" onClick={onClose} aria-label="Close search">
            <X size={17} />
          </IconButton>
        </div>
        <div className="max-h-[360px] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No matching pages</p>
          ) : (
            results.map((item) => (
              <button
                key={item.href}
                type="button"
                onClick={() => go(item.href)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <item.icon size={17} className="text-slate-400" />
                {item.label}
                <span className="ml-auto text-[11px] text-slate-400">{item.href}</span>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, ready, signOut } = useAuth();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (ready && !getAccessToken()) router.replace('/');
  }, [ready, router]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  function handleLogout() {
    setAnchorEl(null);
    signOut();
    router.replace('/');
  }

  function goToSettings() {
    setAnchorEl(null);
    router.push('/settings');
  }

  if (!ready || (!user && !getAccessToken())) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-slate-200 border-t-emerald-500" />
          <p className="text-sm">Preparing your workspace…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] lg:block">
        <SidebarContent />
      </aside>
      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        slotProps={{ paper: { sx: { width: 264, backgroundColor: '#0B1220' } } }}
      >
        <SidebarContent onNavigate={() => setMobileOpen(false)} />
      </Drawer>

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-7">
          <IconButton className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <MenuIcon size={20} />
          </IconButton>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-10 min-w-0 max-w-md flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-left text-sm text-slate-400 transition hover:border-emerald-300 hover:bg-white"
          >
            <Search size={16} />
            <span className="truncate">Search modules, orders, invoices…</span>
            <kbd className="ml-auto hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 sm:block">
              ⌘K
            </kbd>
          </button>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <Chip
              size="small"
              icon={<ShieldCheck size={13} />}
              label={(user?.role ?? 'USER').replace(/_/g, ' ')}
              sx={{ display: { xs: 'none', sm: 'inline-flex' }, bgcolor: '#ECFDF5', color: '#047857', fontWeight: 700 }}
            />
            <IconButton aria-label="Notifications" sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
              <Bell size={19} className="text-slate-500" />
            </IconButton>
            <div className="hidden h-7 w-px bg-slate-200 sm:block" />
            <button
              type="button"
              onClick={(event) => setAnchorEl(event.currentTarget)}
              className="flex items-center gap-2.5 rounded-xl p-1 pr-2 transition hover:bg-slate-50"
            >
              <Avatar sx={{ width: 34, height: 34, bgcolor: '#0B1220', fontSize: 13, fontWeight: 700 }}>
                {initials(user?.name ?? 'ERP User')}
              </Avatar>
              <div className="hidden text-left sm:block">
                <p className="text-xs font-semibold leading-tight text-slate-800">{user?.name ?? 'ERP User'}</p>
                <p className="text-[10px] text-slate-400">{user?.orgName ?? 'EnterpriseX'}</p>
              </div>
              <ChevronDown size={14} className="text-slate-400" />
            </button>
            <Menu
              anchorEl={anchorEl}
              open={Boolean(anchorEl)}
              onClose={() => setAnchorEl(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <MenuItem disabled>
                <div>
                  <p className="text-xs font-semibold text-slate-800">{user?.email}</p>
                  <p className="text-[11px] text-slate-400">{(user?.role ?? 'USER').replace(/_/g, ' ')}</p>
                </div>
              </MenuItem>
              <Divider />
              <MenuItem onClick={() => goToSettings()} sx={{ gap: 1.5 }}>
                <CircleUserRound size={16} /> My profile
              </MenuItem>
              <MenuItem onClick={handleLogout} sx={{ gap: 1.5, color: '#E11D48' }}>
                <LogOut size={16} /> Sign out
              </MenuItem>
            </Menu>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-7 sm:py-8">{children}</main>
      </div>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
