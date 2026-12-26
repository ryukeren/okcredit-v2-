import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, BookOpen, FileText, Plus, Search, X } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, customerApi, ledgerApi } from '../services/api';
import type { LedgerEntryRecord, LedgerEntryType } from '../types/financial';
import type { CustomerRecord, PaginationMeta } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

export function CustomerLedgerPage() {
  const { customerId: routeCustId } = useParams<{ customerId?: string }>();

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [customerId, setCustomerId] = useState(routeCustId ?? '');
  const [entryType, setEntryType] = useState<LedgerEntryType | ''>('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [entries, setEntries] = useState<LedgerEntryRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Adjustment modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjCustomerId, setAdjCustomerId] = useState(routeCustId ?? '');
  const [adjType, setAdjType] = useState<'CREDIT_NOTE' | 'DEBIT_ADJUSTMENT' | 'REVERSAL'>('CREDIT_NOTE');
  const [adjDirection, setAdjDirection] = useState<'DEBIT' | 'CREDIT'>('CREDIT');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjDescription, setAdjDescription] = useState('');
  const [adjRef, setAdjRef] = useState('');
  const [adjBusy, setAdjBusy] = useState(false);
  const [adjError, setAdjError] = useState<string | null>(null);

  useEffect(() => {
    if (routeCustId) {
      setCustomerId(routeCustId);
      setAdjCustomerId(routeCustId);
    }
  }, [routeCustId]);

  useEffect(() => {
    customerApi
      .list({ status: 'all', limit: 100 })
      .then((res) => setCustomers(res.customers))
      .catch(() => undefined);
  }, []);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ledgerApi.list({
        customerId: customerId || undefined,
        entryType: entryType || undefined,
        search: search.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 20,
      });
      setEntries(res.entries);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load customer ledger.');
    } finally {
      setLoading(false);
    }
  }, [customerId, entryType, search, dateFrom, dateTo, page]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjError(null);
    const numAmt = Number(adjAmount);
    if (!adjCustomerId) {
      setAdjError('Select a customer.');
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setAdjError('Enter a valid positive adjustment amount.');
      return;
    }

    setAdjBusy(true);
    try {
      await ledgerApi.createAdjustment(adjCustomerId, {
        entryType: adjType,
        ...(adjType === 'REVERSAL' ? { direction: adjDirection } : {}),
        amount: Number(numAmt.toFixed(2)),
        description: adjDescription.trim(),
        referenceNumber: adjRef.trim() || undefined,
      });
      setAdjOpen(false);
      setAdjAmount('');
      setAdjDescription('');
      setAdjRef('');
      await loadLedger();
    } catch (err) {
      setAdjError(err instanceof ApiClientError ? err.message : 'Failed to post adjustment entry.');
    } finally {
      setAdjBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="saas-card p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ink">Immutable Customer Financial Ledger</h2>
            <p className="mt-1 text-xs text-ink-secondary">
              Debit increases customer balance · Credit decreases customer balance · Append-only accounting history.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {customerId && (
              <Link to={`/customers/${customerId}/statement`} className="saas-btn-secondary">
                <FileText className="h-4 w-4" />
                Customer Statement
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setAdjCustomerId(customerId || customers[0]?.id || '');
                setAdjError(null);
                setAdjOpen(true);
              }}
              className="saas-btn-primary"
            >
              <Plus className="h-4 w-4" />
              Post Adjustment / Credit Note
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="Filter by customer"
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="">All Customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.businessName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by entry type"
            value={entryType}
            onChange={(e) => {
              setEntryType(e.target.value as LedgerEntryType | '');
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="">All Entry Types</option>
            <option value="OPENING_BALANCE">Opening Balance</option>
            <option value="ORDER_DEBIT">Order Debit</option>
            <option value="PAYMENT_CREDIT">Payment Credit</option>
            <option value="CREDIT_NOTE">Credit Note</option>
            <option value="DEBIT_ADJUSTMENT">Debit Adjustment</option>
            <option value="REVERSAL">Reversal</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Ref # or description..."
              className="saas-input pl-9"
            />
          </div>

          <input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="saas-input"
          />

          <input
            type="date"
            aria-label="Date to"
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
          <div className="py-12 text-center text-sm text-ink-muted">Loading ledger journal...</div>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-14 text-center">
            <BookOpen className="h-8 w-8 text-ink-muted mb-3" />
            <h3 className="text-sm font-semibold text-ink">No ledger entries match filters</h3>
            <p className="mt-1 text-xs text-ink-secondary">
              Ledger entries appear automatically as opening balances, orders, payments, or adjustments are recorded.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-4">Timestamp</th>
                    <th className="py-3 pr-4">Customer</th>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4">Reference</th>
                    <th className="py-3 pr-4">Description</th>
                    <th className="py-3 pr-4 text-right">Debit (+)</th>
                    <th className="py-3 pr-4 text-right">Credit (-)</th>
                    <th className="py-3 text-right">Running Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-surface-muted/40 transition">
                      <td className="py-3 pr-4 text-ink-secondary whitespace-nowrap">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="py-3 pr-4 font-medium text-ink">
                        <Link
                          to={`/customers/${entry.customerId}/statement`}
                          className="hover:underline"
                        >
                          {entry.customer?.businessName || 'Customer'}
                        </Link>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={entry.entryType} />
                      </td>
                      <td className="py-3 pr-4 font-mono text-ink-secondary">
                        {entry.referenceNumber || entry.referenceType}
                      </td>
                      <td className="py-3 pr-4 text-ink-secondary max-w-xs truncate">
                        {entry.description}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold text-danger">
                        {entry.debitAmount > 0 ? formatCurrency(entry.debitAmount) : '—'}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold text-success">
                        {entry.creditAmount > 0 ? formatCurrency(entry.creditAmount) : '—'}
                      </td>
                      <td className="py-3 text-right font-bold text-ink">
                        {formatCurrency(entry.balanceAfter)}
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

      {adjOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setAdjOpen(false)} />
          <form
            onSubmit={handleSubmitAdjustment}
            className="relative z-10 w-full max-w-md saas-card p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-semibold text-ink">Post Immutable Ledger Adjustment</h3>
              <button type="button" onClick={() => setAdjOpen(false)} className="text-ink-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            {adjError && (
              <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                {adjError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">Customer *</label>
              <select
                required
                value={adjCustomerId}
                onChange={(e) => setAdjCustomerId(e.target.value)}
                className="saas-input"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName} (Bal: {formatCurrency(c.outstandingBalance)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">Entry Type *</label>
                <select
                  value={adjType}
                  onChange={(e) =>
                    setAdjType(e.target.value as 'CREDIT_NOTE' | 'DEBIT_ADJUSTMENT' | 'REVERSAL')
                  }
                  className="saas-input"
                >
                  <option value="CREDIT_NOTE">Credit Note (Reduces balance)</option>
                  <option value="DEBIT_ADJUSTMENT">Debit Adjustment (Increases balance)</option>
                  <option value="REVERSAL">Reversal Entry</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="saas-input"
                />
              </div>
            </div>

            {adjType === 'REVERSAL' && (
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Reversal Effect
                </label>
                <select
                  value={adjDirection}
                  onChange={(e) => setAdjDirection(e.target.value as 'DEBIT' | 'CREDIT')}
                  className="saas-input"
                >
                  <option value="CREDIT">Credit (Decrease Balance)</option>
                  <option value="DEBIT">Debit (Increase Balance)</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Reference # (Optional)
              </label>
              <input
                type="text"
                value={adjRef}
                onChange={(e) => setAdjRef(e.target.value)}
                placeholder="e.g., CN-2026-01"
                className="saas-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Audit Reason / Description *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={adjDescription}
                onChange={(e) => setAdjDescription(e.target.value)}
                placeholder="Damaged return allowance or correction..."
                className="saas-input"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjOpen(false)} className="saas-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={adjBusy} className="saas-btn-primary">
                {adjBusy ? 'Posting...' : 'Post Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
