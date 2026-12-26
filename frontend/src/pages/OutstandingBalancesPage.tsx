import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  FileText,
  Scale,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { ApiClientError, ledgerApi, reportsApi } from '../services/api';
import type { CustomerOutstandingRow, ReconciliationReportPayload } from '../types/financial';
import type { PaginationMeta } from '../types/wholesale';
import { formatCurrency } from '../utils/format';

export function OutstandingBalancesPage() {
  const [customers, setCustomers] = useState<CustomerOutstandingRow[]>([]);
  const [summary, setSummary] = useState({
    totalReceivables: 0,
    totalOpenOrdersDue: 0,
    totalUnallocatedCredit: 0,
    totalAdvanceCredit: 0,
    totalOverdue: 0,
    customersWithDueCount: 0,
    totalCustomers: 0,
  });
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [onlyWithBalance, setOnlyWithBalance] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reconcileResult, setReconcileResult] = useState<ReconciliationReportPayload | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const loadOutstanding = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.outstanding({
        search: search.trim() || undefined,
        onlyWithBalance,
        page,
        limit: 15,
      });
      setSummary(res.summary);
      setCustomers(res.customers);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load outstanding balances.');
    } finally {
      setLoading(false);
    }
  }, [search, onlyWithBalance, page]);

  useEffect(() => {
    void loadOutstanding();
  }, [loadOutstanding]);

  const handleRunReconcile = async () => {
    setReconciling(true);
    try {
      const res = await ledgerApi.reconcile();
      setReconcileResult(res.reconciliation);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Reconciliation check failed.');
    } finally {
      setReconciling(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="saas-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">
            Outstanding Receivables
          </div>
          <div className="mt-2 text-2xl font-bold text-danger">
            {formatCurrency(summary.totalReceivables)}
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            Across {summary.customersWithDueCount} of {summary.totalCustomers} customers
          </div>
        </div>

        <div className="saas-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">
            Open Order Dues
          </div>
          <div className="mt-2 text-2xl font-bold text-ink">
            {formatCurrency(summary.totalOpenOrdersDue)}
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            Overdue invoices: <strong className="text-danger">{formatCurrency(summary.totalOverdue)}</strong>
          </div>
        </div>

        <div className="saas-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">
            Unallocated Customer Credit
          </div>
          <div className="mt-2 text-2xl font-bold text-success">
            {formatCurrency(summary.totalUnallocatedCredit)}
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            Net advance balances: {formatCurrency(summary.totalAdvanceCredit)}
          </div>
        </div>

        <div className="saas-card p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Ledger Reconciliation
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Verify order dues, payment allocations, and customer ledger balance parity.
            </p>
          </div>
          <button
            type="button"
            disabled={reconciling}
            onClick={() => void handleRunReconcile()}
            className="mt-3 saas-btn-secondary w-full py-2 text-xs"
          >
            <Scale className="h-3.5 w-3.5" />
            {reconciling ? 'Verifying...' : 'Run Integrity Check'}
          </button>
        </div>
      </section>

      {reconcileResult && (
        <section
          className={`saas-card p-5 border ${
            reconcileResult.isHealthy ? 'border-success/40' : 'border-danger/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {reconcileResult.isHealthy ? (
                <CheckCircle2 className="h-5 w-5 text-success" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-danger" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {reconcileResult.isHealthy
                    ? 'Financial Integrity Verified — Zero Discrepancies Found'
                    : `Detected ${reconcileResult.discrepancyCount} Financial Discrepancies (Manual Review Required)`}
                </h3>
                <p className="text-xs text-ink-muted">
                  Checked {reconcileResult.checkedCounts.customers} customers ·{' '}
                  {reconcileResult.checkedCounts.orders} orders ·{' '}
                  {reconcileResult.checkedCounts.payments} payments ·{' '}
                  {reconcileResult.checkedCounts.allocations} allocations ·{' '}
                  {reconcileResult.checkedCounts.ledgerEntries} ledger entries.
                </p>
              </div>
            </div>
          </div>

          {!reconcileResult.isHealthy && reconcileResult.discrepancies.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Entity</th>
                    <th className="py-2 pr-3 text-right">Expected</th>
                    <th className="py-2 pr-3 text-right">Actual</th>
                    <th className="py-2">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reconcileResult.discrepancies.map((d, idx) => (
                    <tr key={`${d.entityId}-${idx}`}>
                      <td className="py-2 pr-3 font-mono text-danger">{d.category}</td>
                      <td className="py-2 pr-3 font-medium text-ink">{d.referenceNumber}</td>
                      <td className="py-2 pr-3 text-right">{formatCurrency(d.expected)}</td>
                      <td className="py-2 pr-3 text-right">{formatCurrency(d.actual)}</td>
                      <td className="py-2 text-ink-secondary">{d.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <section className="saas-card p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search customer..."
              className="saas-input pl-9"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={onlyWithBalance}
              onChange={(e) => {
                setOnlyWithBalance(e.target.checked);
                setPage(1);
              }}
              className="rounded border-border"
            />
            Show only customers with balance or credit
          </label>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-ink-muted">Loading customer balances...</div>
        ) : customers.length === 0 ? (
          <div className="py-12 text-center text-xs text-ink-muted">
            No matching customers found.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-3">Customer</th>
                    <th className="py-3 pr-3 text-right">Opening Bal</th>
                    <th className="py-3 pr-3 text-right">Total Orders</th>
                    <th className="py-3 pr-3 text-right">Total Payments</th>
                    <th className="py-3 pr-3 text-right">Unalloc Credit</th>
                    <th className="py-3 pr-3 text-right">Current Due</th>
                    <th className="py-3 pr-3 text-right">Overdue</th>
                    <th className="py-3 pr-3 text-right">Credit Limit</th>
                    <th className="py-3 pr-3 text-right">Avail Credit</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-muted/40 transition">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-ink">{c.businessName}</div>
                        <div className="text-[11px] text-ink-muted">{c.phone || '—'}</div>
                      </td>
                      <td className="py-3 pr-3 text-right text-ink-secondary">
                        {formatCurrency(c.openingBalance)}
                      </td>
                      <td className="py-3 pr-3 text-right text-ink">
                        {formatCurrency(c.totalOrders)}
                      </td>
                      <td className="py-3 pr-3 text-right text-success font-medium">
                        {formatCurrency(c.totalPayments)}
                      </td>
                      <td className="py-3 pr-3 text-right text-accent font-medium">
                        {formatCurrency(c.unallocatedCredit)}
                      </td>
                      <td className="py-3 pr-3 text-right font-bold text-danger">
                        {formatCurrency(c.outstandingBalance)}
                      </td>
                      <td className="py-3 pr-3 text-right text-warning font-medium">
                        {formatCurrency(c.overdueAmount)}
                      </td>
                      <td className="py-3 pr-3 text-right text-ink-secondary">
                        {formatCurrency(c.creditLimit)}
                      </td>
                      <td className="py-3 pr-3 text-right text-success font-medium">
                        {formatCurrency(c.availableCredit)}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/customers/${c.id}/statement`}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-muted"
                          >
                            <FileText className="h-3 w-3" />
                            Statement
                          </Link>
                          <Link
                            to={`/payments/new?customerId=${c.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-[11px] font-medium text-accent-fg hover:opacity-90"
                          >
                            <CreditCard className="h-3 w-3" />
                            Collect
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationControls pagination={pagination} onPageChange={setPage} />
          </>
        )}
      </section>
    </div>
  );
}
