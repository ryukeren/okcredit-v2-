import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  Boxes,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  KeyRound,
  Percent,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AreaTrendChart,
  HorizontalRankChart,
  MultiColorDonutChart,
  SalesBarTrendChart,
} from '../components/charts/FinancialCharts';
import { useAuth } from '../contexts/AuthContext';
import { analyticsApi, healthApi } from '../services/api';
import type { AnalyticsOverviewPayload } from '../types/financial';
import type { HealthData } from '../types/auth';
import { formatCurrency } from '../utils/format';

export function OverviewPage() {
  const { user, tenant } = useAuth();
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsOverviewPayload | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  const isOwner = user?.role === 'OWNER';

  useEffect(() => {
    let active = true;
    healthApi
      .check()
      .then((res) => {
        if (active) {
          setHealth(res);
          setHealthError(false);
        }
      })
      .catch(() => {
        if (active) setHealthError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAnalytics = useCallback(async () => {
    if (!isOwner) return;
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    try {
      const res = await analyticsApi.overview({
        granularity,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      setAnalytics(res.analytics);
    } catch {
      setAnalyticsError('Unable to load financial dashboard metrics.');
    } finally {
      setLoadingAnalytics(false);
    }
  }, [isOwner, granularity, dateFrom, dateTo]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (!user || !tenant) return null;

  return (
    <div className="space-y-6">
      <section className="saas-card p-6 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold tracking-tight text-ink">{tenant.businessName}</h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                {tenant.isActive ? 'Workspace Active' : 'Workspace Inactive'}
              </span>
              <span className="rounded-full border border-border bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-secondary">
                {isOwner ? 'Owner Account' : `Staff · ${user.staffTitle || 'Team Member'}`}
              </span>
            </div>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Signed in as <strong className="text-ink font-medium">{user.fullName}</strong> (@
              {user.username}) · Tenant slug <code className="text-xs text-ink">{tenant.slug}</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isOwner ? (
              <>
                <Link to="/payments/new" className="saas-btn-primary">
                  <CreditCard className="h-4 w-4" />
                  <span>Record Payment</span>
                </Link>
                <Link to="/orders" className="saas-btn-secondary">
                  <Plus className="h-4 w-4" />
                  <span>Create Order</span>
                </Link>
                <Link to="/settings" className="saas-btn-secondary">
                  <KeyRound className="h-4 w-4" />
                  <span>Invite Staff</span>
                </Link>
              </>
            ) : (
              <Link to="/deliveries" className="saas-btn-primary">
                <Truck className="h-4 w-4" />
                <span>My Deliveries</span>
              </Link>
            )}
            <a
              href="http://127.0.0.1:4000/api/docs"
              target="_blank"
              rel="noreferrer"
              className="saas-btn-secondary"
            >
              <span>API Docs</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>

      {isOwner && (
        <>
          <section className="saas-card p-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-ink">Financial Analytics Filter</h3>
              <p className="text-xs text-ink-muted">
                Aggregated from live PostgreSQL orders, payments, and immutable customer ledger.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="date"
                aria-label="Dashboard From Date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="saas-input w-40 py-1.5 text-xs"
              />
              <input
                type="date"
                aria-label="Dashboard To Date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="saas-input w-40 py-1.5 text-xs"
              />
              <div className="inline-flex rounded-xl border border-border bg-surface-muted p-1 text-xs">
                {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`rounded-lg px-3 py-1 font-medium capitalize transition ${
                      granularity === g
                        ? 'bg-pill-active text-pill-active-fg shadow-sm'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Clear dates
                </button>
              )}
            </div>
          </section>

          {analyticsError && (
            <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-xs text-danger">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{analyticsError}</span>
            </div>
          )}

          {/* 6 KPI Cards */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Order Sales Value</span>
                <TrendingUp className="h-4 w-4" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-ink">
                {loadingAnalytics ? '—' : formatCurrency(analytics?.kpis.totalSalesValue ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">Invoiced value (excl. cancelled)</div>
            </div>

            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Cash Collected</span>
                <Wallet className="h-4 w-4 text-success" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-success">
                {loadingAnalytics ? '—' : formatCurrency(analytics?.kpis.amountCollected ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">
                {analytics?.kpis.numberOfPayments ?? 0} receipt(s) · Net of refunds
              </div>
            </div>

            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Receivables</span>
                <Receipt className="h-4 w-4 text-danger" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-danger">
                {loadingAnalytics ? '—' : formatCurrency(analytics?.kpis.outstandingReceivables ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">
                Advance pool: {formatCurrency(analytics?.kpis.unallocatedCustomerCredit ?? 0)}
              </div>
            </div>

            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Orders</span>
                <ShoppingBag className="h-4 w-4" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-ink">
                {loadingAnalytics ? '—' : (analytics?.kpis.numberOfOrders ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">Active wholesale orders</div>
            </div>

            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Avg Order Value</span>
                <BarChart3 className="h-4 w-4" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-ink">
                {loadingAnalytics ? '—' : formatCurrency(analytics?.kpis.averageOrderValue ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">Per active order</div>
            </div>

            <div className="saas-card p-5">
              <div className="flex items-center justify-between text-ink-muted">
                <span className="text-[11px] font-medium uppercase tracking-wider">Collection Rate</span>
                <Percent className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2.5 text-lg font-bold text-accent">
                {loadingAnalytics ? '—' : `${(analytics?.kpis.collectionRate ?? 0).toFixed(1)}%`}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">Cash collected vs order value</div>
            </div>
          </section>

          {/* Primary Sales Trend Chart + Order Payment Breakdown */}
          <section className="grid gap-6 lg:grid-cols-3">
            <div className="saas-card p-6 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-semibold text-ink">
                    Order Sales Trend ({granularity})
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Hover bars to inspect period sales value (distinct from cash collected).
                  </p>
                </div>
                <Link to="/reports" className="text-xs font-medium text-accent hover:underline">
                  Full Reports
                </Link>
              </div>
              <SalesBarTrendChart
                data={(analytics?.trends ?? []).map((t) => ({
                  label: t.label,
                  value: t.salesValue,
                  subLabel: `${t.orderCount} order(s)`,
                }))}
              />
            </div>

            <div className="saas-card p-6">
              <h3 className="text-base font-semibold text-ink mb-1">
                Order Settlement Breakdown
              </h3>
              <p className="text-xs text-ink-muted mb-5">
                Paid vs Partially Paid vs Unpaid order values
              </p>
              <MultiColorDonutChart
                slices={(analytics?.orderPaymentBreakdown ?? []).map((item) => ({
                  label: item.paymentStatus.replace(/_/g, ' '),
                  value: item.totalValue,
                  subLabel: `${item.orderCount}`,
                  color:
                    item.paymentStatus === 'PAID'
                      ? '#22C55E'
                      : item.paymentStatus === 'PARTIALLY_PAID'
                        ? '#F59E0B'
                        : '#EF4444',
                }))}
                centerTitle="Order Value"
                centerValue={formatCurrency(analytics?.kpis.totalSalesValue ?? 0)}
                emptyMessage="No active orders to display payment status distribution."
              />
            </div>
          </section>

          {/* Collections Trend + Outstanding Balance Trend + Payment Methods */}
          <section className="grid gap-6 lg:grid-cols-3">
            <div className="saas-card p-6">
              <h3 className="text-sm font-semibold text-ink">Cash Collections Trend</h3>
              <p className="text-xs text-ink-muted mb-4">Net receipts over selected period</p>
              <AreaTrendChart
                data={(analytics?.trends ?? []).map((t) => ({
                  label: t.label,
                  value: t.collectedAmount,
                }))}
                strokeColor="#22C55E"
                emptyMessage="No cash collections recorded in this range."
              />
            </div>

            <div className="saas-card p-6">
              <h3 className="text-sm font-semibold text-ink">Outstanding Balance Trend</h3>
              <p className="text-xs text-ink-muted mb-4">Running customer receivables trajectory</p>
              <AreaTrendChart
                data={(analytics?.trends ?? []).map((t) => ({
                  label: t.label,
                  value: t.outstandingBalance,
                }))}
                strokeColor="#F97316"
                emptyMessage="No ledger balance movements in this range."
              />
            </div>

            <div className="saas-card p-6">
              <h3 className="text-sm font-semibold text-ink">Payment Method Distribution</h3>
              <p className="text-xs text-ink-muted mb-4">Cash, UPI, Bank Transfer & Cheque mix</p>
              <MultiColorDonutChart
                slices={(analytics?.paymentMethodDistribution ?? []).map((m) => ({
                  label: m.method.replace(/_/g, ' '),
                  value: m.netAmount,
                  subLabel: `${m.count}`,
                }))}
                centerTitle="Collected"
                centerValue={formatCurrency(analytics?.kpis.amountCollected ?? 0)}
                emptyMessage="No payment collections in the selected range."
              />
            </div>
          </section>

          {/* Top Customers & Best-Selling Products */}
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="saas-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Top Customers by Sales</h3>
                  <p className="text-xs text-ink-muted">Highest ordering wholesale retailers</p>
                </div>
                <Link to="/outstanding" className="text-xs font-medium text-accent hover:underline">
                  Outstanding Dues
                </Link>
              </div>
              <HorizontalRankChart
                items={(analytics?.topCustomers ?? []).map((c) => ({
                  id: c.customerId,
                  title: c.businessName,
                  subtitle: `${c.orderCount} order(s) · Open balance: ${formatCurrency(c.currentOutstanding)}`,
                  value: c.salesValue,
                  secondaryText: `Paid ${formatCurrency(c.allocatedCollected)}`,
                }))}
                emptyMessage="No customer sales in this date range."
              />
            </div>

            <div className="saas-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Best-Selling Products</h3>
                  <p className="text-xs text-ink-muted">Top SKUs by invoiced sales volume & value</p>
                </div>
                <Link to="/products" className="text-xs font-medium text-accent hover:underline">
                  Product Catalog
                </Link>
              </div>
              <HorizontalRankChart
                items={(analytics?.bestSellingProducts ?? []).map((p) => ({
                  id: p.productId,
                  title: `${p.name} (${p.sku})`,
                  subtitle: `${p.unitsSold} ${p.unit} sold`,
                  value: p.salesValue,
                  secondaryText: `Margin ${formatCurrency(p.grossMargin)}`,
                }))}
                emptyMessage="No product sales in this date range."
              />
            </div>
          </section>
        </>
      )}

      {/* Workspace & Session Health Cards (preserved cleanly for both Owner & Staff) */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="saas-card p-5">
          <div className="flex items-center justify-between text-ink-muted">
            <span className="text-xs font-medium uppercase tracking-wider">Tenant Workspace</span>
            <Building2 className="h-4 w-4" />
          </div>
          <div className="mt-3 text-base font-semibold text-ink truncate">{tenant.businessName}</div>
          <div className="mt-1 text-xs text-ink-secondary truncate">
            Created {new Date(tenant.createdAt).toLocaleDateString()}
          </div>
        </div>

        <div className="saas-card p-5">
          <div className="flex items-center justify-between text-ink-muted">
            <span className="text-xs font-medium uppercase tracking-wider">Access Role</span>
            <Users className="h-4 w-4" />
          </div>
          <div className="mt-3 text-base font-semibold text-ink">
            {user.role} {user.staffTitle ? `(${user.staffTitle})` : ''}
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            {isOwner ? 'Full wholesale & financial access' : 'Assigned delivery operations'}
          </div>
        </div>

        <div className="saas-card p-5">
          <div className="flex items-center justify-between text-ink-muted">
            <span className="text-xs font-medium uppercase tracking-wider">Database Status</span>
            <Database className="h-4 w-4" />
          </div>
          <div className="mt-3 flex items-center gap-2 text-base font-semibold text-ink">
            <span
              className={`h-2 w-2 rounded-full ${
                healthError ? 'bg-danger' : health ? 'bg-success' : 'bg-warning'
              }`}
            />
            <span>
              {healthError ? 'Unavailable' : health ? 'PostgreSQL Connected' : 'Checking...'}
            </span>
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            {health ? `${health.service} (${health.phase})` : 'Isolated V2 database check'}
          </div>
        </div>

        <div className="saas-card p-5">
          <div className="flex items-center justify-between text-ink-muted">
            <span className="text-xs font-medium uppercase tracking-wider">Session Security</span>
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="mt-3 text-base font-semibold text-ink">Argon2id + Cookie</div>
          <div className="mt-1 text-xs text-ink-secondary">HTTP-only server session & CSRF guard</div>
        </div>
      </section>

      {!isOwner && (
        <section className="saas-card p-6">
          <div className="border-b border-border pb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-ink">Delivery Driver Workspace</h3>
              <p className="mt-1 text-xs text-ink-secondary">
                Quick links to your assigned delivery runs.
              </p>
            </div>
            <Link to="/settings" className="text-xs font-medium text-accent hover:underline flex items-center gap-1">
              <Settings className="h-3.5 w-3.5" /> Settings
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-sm">
            {[
              'View deliveries assigned specifically to your account',
              'Call customers or launch Google Maps navigation directly',
              'Update permitted delivery statuses cleanly',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-ink-secondary">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
            <Link to="/deliveries" className="rounded-xl border border-border bg-surface-muted/50 p-3 flex items-center gap-2 font-medium text-ink">
              <Truck className="h-4 w-4 text-accent" /> Open My Deliveries
            </Link>
            <div className="rounded-xl border border-border bg-surface-muted/50 p-3 flex items-center gap-2 text-ink-secondary">
              <Boxes className="h-4 w-4" /> Account: @{user.username}
            </div>
            <div className="rounded-xl border border-border bg-surface-muted/50 p-3 flex items-center gap-2 text-ink-secondary">
              <Tag className="h-4 w-4" /> Role: Staff
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
