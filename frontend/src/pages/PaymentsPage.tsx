import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CreditCard, Eye, Plus, Search } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, paymentApi } from '../services/api';
import type { PaymentSummaryRecord } from '../types/financial';
import type { PaginationMeta, PaymentMethod } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

export function PaymentsPage() {
  const [payments, setPayments] = useState<PaymentSummaryRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await paymentApi.list({
        search: search.trim() || undefined,
        paymentMethod: paymentMethod || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 15,
      });
      setPayments(res.payments);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load payments.');
    } finally {
      setLoading(false);
    }
  }, [search, paymentMethod, dateFrom, dateTo, page]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  return (
    <div className="space-y-6">
      <section className="saas-card p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ink">Customer Payments</h2>
            <p className="mt-1 text-xs text-ink-secondary">
              Immutable cash, UPI, bank transfer, and cheque receipts with multi-order allocations & advance credits.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/outstanding" className="saas-btn-secondary">
              Outstanding Balances
            </Link>
            <Link to="/payments/new" className="saas-btn-primary">
              <Plus className="h-4 w-4" />
              Record Payment
            </Link>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Receipt #, ref #, customer..."
              className="saas-input pl-9"
            />
          </div>

          <select
            aria-label="Filter by payment method"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value as PaymentMethod | '');
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="">All Payment Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CHEQUE">Cheque</option>
            <option value="OTHER">Other</option>
          </select>

          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="saas-input"
          />

          <input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="saas-input"
          />
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <section className="saas-card p-6">
        {loading ? (
          <div className="py-12 text-center text-sm text-ink-muted">Loading payment records...</div>
        ) : payments.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-14 text-center">
            <CreditCard className="h-8 w-8 text-ink-muted mb-3" />
            <h3 className="text-sm font-semibold text-ink">No payments recorded yet</h3>
            <p className="mt-1 max-w-sm text-xs text-ink-secondary">
              Record a customer payment receipt to settle unpaid orders or hold advance customer credit.
            </p>
            <Link to="/payments/new" className="mt-4 saas-btn-primary">
              <Plus className="h-4 w-4" />
              Record First Payment
            </Link>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-4">Receipt</th>
                    <th className="py-3 pr-4">Date</th>
                    <th className="py-3 pr-4">Customer</th>
                    <th className="py-3 pr-4">Method / Ref</th>
                    <th className="py-3 pr-4 text-right">Amount</th>
                    <th className="py-3 pr-4 text-right">Allocated</th>
                    <th className="py-3 pr-4 text-right">Unallocated</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-muted/40 transition">
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-ink">
                        <Link to={`/payments/${p.id}`} className="hover:underline">
                          {p.paymentNumber}
                        </Link>
                        {p.isAdvancePayment && (
                          <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent">
                            Advance
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-ink-secondary">
                        {formatDateTime(p.paymentDate)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <Link
                          to={`/customers/${p.customerId}/statement`}
                          className="font-medium text-ink hover:underline"
                        >
                          {p.customer.businessName}
                        </Link>
                        <div className="text-[11px] text-ink-muted">
                          By {p.recordedBy.fullName}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-medium text-ink">
                          {p.paymentMethod.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {p.paymentReference || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 text-right font-semibold text-ink">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="py-3.5 pr-4 text-right text-success font-medium">
                        {formatCurrency(p.allocatedAmount)}
                      </td>
                      <td className="py-3.5 pr-4 text-right text-ink-secondary">
                        {formatCurrency(p.unallocatedAmount)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={p.allocationStatus} />
                      </td>
                      <td className="py-3.5 text-right">
                        <Link
                          to={`/payments/${p.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </Link>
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
