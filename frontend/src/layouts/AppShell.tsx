import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../contexts/AuthContext';
import type { UserRole } from '../types/auth';

interface NavItem {
  label: string;
  staffLabel?: string;
  to: string;
  icon: React.ReactNode;
  roles: UserRole[];
  phaseBadge?: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Overview',
    to: '/overview',
    icon: <LayoutDashboard className="h-[18px] w-[18px]" />,
    roles: ['OWNER', 'STAFF'],
  },
  {
    label: 'Customers',
    to: '/customers',
    icon: <Users className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Products',
    to: '/products',
    icon: <Tag className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Inventory',
    to: '/inventory',
    icon: <Boxes className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Orders',
    to: '/orders',
    icon: <ShoppingBag className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Deliveries',
    staffLabel: 'My Deliveries',
    to: '/deliveries',
    icon: <Truck className="h-[18px] w-[18px]" />,
    roles: ['OWNER', 'STAFF'],
  },
  {
    label: 'Payments',
    to: '/payments',
    icon: <CreditCard className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Ledger',
    to: '/ledger',
    icon: <BookOpen className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Outstanding',
    to: '/outstanding',
    icon: <Scale className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Reports',
    to: '/reports',
    icon: <BarChart3 className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Audit Logs',
    to: '/audit-logs',
    icon: <ShieldCheck className="h-[18px] w-[18px]" />,
    roles: ['OWNER'],
  },
  {
    label: 'Settings',
    to: '/settings',
    icon: <Settings className="h-[18px] w-[18px]" />,
    roles: ['OWNER', 'STAFF'],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, tenant, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const role: UserRole = user?.role ?? 'STAFF';
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const currentNav =
    visibleItems.find((item) => location.pathname.startsWith(item.to)) ??
    (location.pathname.includes('/statement')
      ? { label: 'Customer Statement', to: '/outstanding', icon: null, roles: ['OWNER'] as UserRole[] }
      : location.pathname.includes('/ledger')
        ? { label: 'Customer Ledger', to: '/ledger', icon: null, roles: ['OWNER'] as UserRole[] }
        : visibleItems[0]);
  const currentTitle =
    role === 'STAFF' && currentNav.staffLabel ? currentNav.staffLabel : currentNav.label;

  const initials = (user?.fullName || user?.username || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col justify-between px-3 py-4">
      <div>
        <div
          className={`flex items-center px-2 pb-5 ${
            collapsed && !isMobile ? 'justify-center' : 'justify-between'
          }`}
        >
          <BrandLogo collapsed={collapsed && !isMobile} />
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface-muted text-ink-secondary hover:text-ink transition"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-muted text-ink-secondary hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav aria-label="Primary navigation" className="space-y-1">
          {visibleItems.map((item) => {
            const label = role === 'STAFF' && item.staffLabel ? item.staffLabel : item.label;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                title={collapsed && !isMobile ? label : undefined}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition ${
                    collapsed && !isMobile ? 'justify-center px-2' : 'justify-between'
                  } ${
                    isActive
                      ? 'bg-pill-active text-pill-active-fg shadow-sm'
                      : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
                    </span>
                    {(!collapsed || isMobile) && item.phaseBadge && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          isActive
                            ? 'bg-white/20 text-current'
                            : 'bg-surface-muted text-ink-muted border border-border'
                        }`}
                      >
                        {item.phaseBadge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border pt-3">
        <button
          type="button"
          onClick={handleLogout}
          title="Sign out"
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-danger transition ${
            collapsed && !isMobile ? 'justify-center px-2' : ''
          }`}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-border bg-surface transition-all duration-200 ${
          collapsed ? 'w-[78px]' : 'w-[244px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[260px] bg-surface border-r border-border h-full">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface-muted text-ink-secondary lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold tracking-tight text-ink">
                  {currentTitle}
                </h1>
                {tenant && (
                  <p className="truncate text-xs text-ink-muted">{tenant.businessName}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="relative hidden md:block w-56 lg:w-64">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Quick search..."
                  aria-label="Global search"
                  className="w-full rounded-full border border-border bg-surface-muted py-1.5 pl-9 pr-3.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>

              <ThemeToggle compact />

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((p) => !p);
                    setProfileMenuOpen(false);
                  }}
                  aria-label="Notifications"
                  className="relative flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-muted text-ink-secondary hover:text-ink hover:border-border-strong transition"
                >
                  <Bell className="h-4 w-4" />
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-border bg-elevated p-4 shadow-xl z-40">
                    <div className="text-xs font-semibold text-ink">Workspace Alerts</div>
                    <p className="mt-1.5 text-xs text-ink-secondary">
                      Phase 3 Financial Management & Analytics active. Check Inventory for low stock, Deliveries for runs, and Outstanding for receivables.
                    </p>
                  </div>
                )}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((p) => !p);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2.5 rounded-full border border-border bg-surface-muted py-1 pl-1.5 pr-3 hover:border-border-strong transition"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-pill-active text-pill-active-fg text-xs font-semibold">
                    {initials}
                  </div>
                  <div className="hidden sm:block text-left leading-tight">
                    <div className="max-w-[120px] truncate text-xs font-semibold text-ink">
                      {user?.fullName}
                    </div>
                    <div className="max-w-[120px] truncate text-[10px] text-ink-muted">
                      {user?.email || `@${user?.username}`}
                    </div>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-border bg-elevated p-2 shadow-xl z-40">
                    <div className="px-3 py-2 border-b border-border">
                      <div className="text-xs font-semibold text-ink truncate">{user?.fullName}</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        {user?.role} · {tenant?.businessName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigate('/settings');
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Profile & Settings
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-danger hover:bg-surface-muted"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
