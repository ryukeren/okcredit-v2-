import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BookOpen, CreditCard, FileText, Printer } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, customerApi, ledgerApi } from '../services/api';
import type { CustomerStatementPayload } from '../types/financial';
import type { CustomerRecord, PaginationMeta } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

export function CustomerStatementPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [statement, setStatement] = useState<CustomerStatementPayload | null>(null);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    customerApi
      .list({ status: 'all', limit: 100 })
      .then((res) => setCustomers(res.customers))
      .catch(() => undefined);
  }, []);

  const loadStatement = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ledgerApi.statement(customerId, {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 50,
      });
      setStatement(res);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load customer statement.');
    } finally {
      setLoading(false);
    }
  }, [customerId, dateFrom, dateTo, page]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  return (
    <div className="space-y-6">
      <section className="saas-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/outstanding"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Outstanding
            </Link>
            <span className="text-border-strong">/</span>
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-accent" />
              <h2 className="text-lg font-semibold text-ink">Customer Account Statement</h2>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="saas-btn-secondary text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Statement
            </button>
            {customerId && (
              <>
                <Link to={`/customers/${customerId}/ledger`} className="saas-btn-secondary text-xs">
                  <BookOpen className="h-3.5 w-3.5" />
                  Ledger View
                </Link>
                <Link to={`/payments/new?customerId=${customerId}`} className="saas-btn-primary text-xs">
                  <CreditCard className="h-3.5 w-3.5" />
                  Record Payment
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Switch Customer</label>
            <select
              value={customerId || ''}
              onChange={(e) => {
                if (e.target.value) {
                  setPage(1);
                  navigate(`/customers/${e.target.value}/statement`);
                }
              }}
              className="saas-input"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Period From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="saas-input"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Period To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="saas-input"
            />
          </div>
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="saas-card p-10 text-center text-sm text-ink-muted">Loading statement...</div>
      ) : statement ? (
        <>
          <section className="saas-card p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <h3 className="text-base font-bold text-ink">{statement.customer.businessName}</h3>
                <p className="text-xs text-ink-secondary mt-0.5">
                  {statement.customer.contactPerson || 'Retailer'} · {statement.customer.phone || 'No phone'}{' '}
                  {statement.customer.address ? `· ${statement.customer.address}` : ''}
                </p>
              </div>
              <StatusBadge status={statement.customer.isActive ? 'ACTIVE' : 'INACTIVE'} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-2xl border border-border bg-surface-muted/50 p-3.5">
                <div className="text-ink-muted">Opening Balance</div>
                <div className="mt-1 text-base font-bold text-ink">
                  {formatCurrency(statement.customer.openingBalance)}
                </div>
              </div>
              <div className="rounded-2xl border border-border bg-surface-muted/50 p-3.5">
                <div className="text-ink-muted">Active Orders / Total Payments</div>
                <div className="mt-1 text-base font-bold text-ink">
                  {formatCurrency(statement.customer.totalOrders)}{' '}
                  <span className="text-xs font-medium text-success">
                    / -{formatCurrency(statement.customer.totalPayments)}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-border bg-surface-muted/50 p-3.5">
                <div className="text-ink-muted">Unallocated Credit / Overdue</div>
                <div className="mt-1 text-base font-bold text-ink">
                  <span className="text-success">{formatCurrency(statement.customer.unallocatedCredit)}</span>
                  {' · '}
                  <span className="text-danger">{formatCurrency(statement.customer.overdueAmount)}</span>
                </div>
              </div>
              <div className="rounded-2xl border border-border bg-surface-muted/50 p-3.5">
                <div className="text-ink-muted">Current Outstanding / Credit Limit</div>
                <div className="mt-1 text-base font-bold text-danger">
                  {formatCurrency(statement.customer.outstandingBalance)}{' '}
                  <span className="text-xs font-normal text-ink-muted">
                    / {formatCurrency(statement.customer.creditLimit)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4 rounded-2xl border border-border bg-surface-muted/40 p-4 text-xs">
              <div>
                <div className="text-ink-muted">Opening Balance (Period)</div>
                <div className="font-bold text-ink mt-0.5">
                  {formatCurrency(statement.periodSummary.openingBalance)}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Period Debits (+)</div>
                <div className="font-bold text-danger mt-0.5">
                  {formatCurrency(statement.periodSummary.totalDebits)}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Period Credits (-)</div>
                <div className="font-bold text-success mt-0.5">
                  {formatCurrency(statement.periodSummary.totalCredits)}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Closing Balance</div>
                <div className="font-bold text-ink mt-0.5">
                  {formatCurrency(statement.periodSummary.closingBalance)}
                </div>
              </div>
            </div>
          </section>

          <section className="saas-card p-6">
            {statement.transactions.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted">
                No ledger transactions found in the selected period.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="py-3 pr-4">Transaction Date</th>
                        <th className="py-3 pr-4">Transaction Reference</th>
                        <th className="py-3 pr-4">Description</th>
                        <th className="py-3 pr-4 text-right">Debit</th>
                        <th className="py-3 pr-4 text-right">Credit</th>
                        <th className="py-3 text-right">Running Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {statement.transactions.map((t) => (
                        <tr key={t.id} className="hover:bg-surface-muted/40 transition">
                          <td className="py-3 pr-4 text-ink-secondary whitespace-nowrap">
                            {formatDateTime(t.createdAt)}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2">
                              <StatusBadge status={t.entryType} />
                              <span className="font-mono text-ink">
                                {t.referenceNumber || t.referenceType}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-ink-secondary">{t.description}</td>
                          <td className="py-3 pr-4 text-right font-semibold text-danger">
                            {t.debitAmount > 0 ? formatCurrency(t.debitAmount) : '—'}
                          </td>
                          <td className="py-3 pr-4 text-right font-semibold text-success">
                            {t.creditAmount > 0 ? formatCurrency(t.creditAmount) : '—'}
                          </td>
                          <td className="py-3 text-right font-bold text-ink">
                            {formatCurrency(t.balanceAfter)}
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
        </>
      ) : null}
    </div>
  );
}
