import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ApiClientError, auditApi } from '../services/api';
import type { AuditLogRecord } from '../types/financial';
import type { PaginationMeta } from '../types/wholesale';
import { formatDateTime } from '../utils/format';

const ACTION_OPTIONS = [
  'OWNER_REGISTERED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'INVITATION_CREATED',
  'INVITATION_REVOKED',
  'INVITATION_ACCEPTED',
  'STAFF_STATUS_CHANGED',
  'CUSTOMER_CREATED',
  'CUSTOMER_UPDATED',
  'CUSTOMER_STATUS_CHANGED',
  'CUSTOMER_DELETED',
  'PRODUCT_CREATED',
  'PRODUCT_UPDATED',
  'PRODUCT_STATUS_CHANGED',
  'PRODUCT_DELETED',
  'PRODUCT_THRESHOLD_UPDATED',
  'STOCK_MOVEMENT_RECORDED',
  'ORDER_CREATED',
  'ORDER_CANCELLED',
  'DELIVERY_STAFF_ASSIGNED',
  'DELIVERY_RESCHEDULED',
  'DELIVERY_STATUS_CHANGED',
  'PAYMENT_RECORDED',
  'PAYMENT_ALLOCATED',
  'LEDGER_ADJUSTMENT_CREATED',
];

const ENTITY_OPTIONS = [
  'TENANT',
  'AUTH',
  'INVITATION',
  'USER',
  'CUSTOMER',
  'PRODUCT',
  'STOCK_MOVEMENT',
  'ORDER',
  'DELIVERY',
  'PAYMENT',
  'LEDGER_ENTRY',
];

function getActionBadgeClass(action: string): string {
  if (action.includes('FAILED') || action.includes('CANCELLED') || action.includes('DELETED')) {
    return 'border-danger/30 bg-danger/10 text-danger';
  }
  if (action.includes('CREATED') || action.includes('RECORDED') || action.includes('ACCEPTED') || action.includes('SUCCESS')) {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (action.includes('STATUS') || action.includes('REVOKED') || action.includes('ADJUSTMENT')) {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  return 'border-border-strong bg-surface-muted text-ink-secondary';
}

function formatMetadataSummary(metadata: Record<string, unknown> | null): string {
  if (!metadata) return '—';
  const entries = Object.entries(metadata).slice(0, 4);
  if (entries.length === 0) return '—';
  return entries
    .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
    .join(' · ');
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await auditApi.list({
        action: action || undefined,
        entityType: entityType || undefined,
        search: debouncedSearch.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 25,
      });
      setLogs(data.auditLogs);
      setPagination(data.pagination);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load workspace audit logs.'
      );
    } finally {
      setLoading(false);
    }
  }, [action, entityType, debouncedSearch, dateFrom, dateTo, page]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-ink">Security & Activity Audit Logs</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
              <ShieldCheck className="h-3.5 w-3.5 text-success" />
              Append-Only
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-secondary">
            Tamper-resistant audit trail of authentication, team access, inventory, orders, and financial postings.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-muted"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Trail
        </button>
      </div>

      {/* Filters */}
      <div className="saas-card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">Search</label>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Actor, entity ID, or correlation ID..."
              className="saas-input text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">Action</label>
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="saas-input text-xs"
            >
              <option value="">All Actions</option>
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">Entity Type</label>
            <select
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
              className="saas-input text-xs"
            >
              <option value="">All Entities</option>
              {ENTITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="saas-input text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="saas-input text-xs"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="saas-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-ink-muted">Loading security audit trail...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-ink-muted" />
            <p className="mt-2 text-sm font-medium text-ink">No audit entries match your filters</p>
            <p className="mt-1 text-xs text-ink-muted">
              Try clearing date or action filters to inspect the full workspace trail.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-muted/60 text-ink-secondary">
                <tr>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Entity</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Details (Redacted)</th>
                  <th className="px-4 py-3 font-medium">Correlation ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/40">
                    <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${getActionBadgeClass(
                          row.action
                        )}`}
                      >
                        {row.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-ink">{row.entityType}</span>
                      {row.entityId && (
                        <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                          {row.entityId.slice(0, 12)}
                          {row.entityId.length > 12 ? '...' : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {row.user ? (
                        <div>
                          <div className="font-medium text-ink">{row.user.fullName}</div>
                          <div className="text-[11px] text-ink-muted">
                            @{row.user.username} · {row.user.role}
                          </div>
                        </div>
                      ) : (
                        <span className="text-ink-muted">System / Anonymous</span>
                      )}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-ink-secondary" title={formatMetadataSummary(row.metadata)}>
                      {formatMetadataSummary(row.metadata)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-ink-muted">
                      {row.correlationId ? `${row.correlationId.slice(0, 14)}...` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && pagination.total > 0 && (
          <div className="border-t border-border px-4 py-3">
            <PaginationControls
              pagination={pagination}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>
    </div>
  );
}
