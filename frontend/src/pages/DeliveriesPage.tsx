import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError, deliveryApi, staffApi } from '../services/api';
import type { AuthUser } from '../types/auth';
import type { DeliveryRecord, DeliveryStatus, PaginationMeta } from '../types/wholesale';
import {
  buildGoogleMapsUrl,
  buildTelHref,
  formatCurrency,
  formatDateTime,
} from '../utils/format';

export function DeliveriesPage() {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';

  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [activeStaff, setActiveStaff] = useState<AuthUser[]>([]);

  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Assign / Reschedule / Status modals
  const [assignTarget, setAssignTarget] = useState<DeliveryRecord | null>(null);
  const [assignStaffId, setAssignStaffId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  const [rescheduleTarget, setRescheduleTarget] = useState<DeliveryRecord | null>(null);
  const [reschedStaffId, setReschedStaffId] = useState('');
  const [reschedDate, setReschedDate] = useState('');
  const [reschedNotes, setReschedNotes] = useState('');

  const [failTarget, setFailTarget] = useState<DeliveryRecord | null>(null);
  const [failNotes, setFailNotes] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (isOwner) {
        const [delRes, staffRes] = await Promise.all([
          deliveryApi.listAll({
            status: statusFilter || undefined,
            search: search.trim() || undefined,
            page,
            limit: 15,
          }),
          staffApi.list(),
        ]);
        setDeliveries(delRes.deliveries);
        setPagination(delRes.pagination);
        setActiveStaff(staffRes.members.filter((m) => m.role === 'STAFF' && m.isActive));
      } else {
        const delRes = await deliveryApi.listMine({
          status: statusFilter || undefined,
          page,
          limit: 20,
        });
        setDeliveries(delRes.deliveries);
        setPagination(delRes.pagination);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load deliveries.');
    } finally {
      setLoading(false);
    }
  }, [isOwner, statusFilter, search, page]);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !assignStaffId) return;
    setBusyId(assignTarget.id);
    setError(null);
    try {
      await deliveryApi.assign(assignTarget.id, {
        assignedStaffId: assignStaffId,
        notes: assignNotes.trim() || undefined,
      });
      setAssignTarget(null);
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to assign staff.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTransition = async (
    delivery: DeliveryRecord,
    nextStatus: DeliveryStatus,
    notes?: string
  ) => {
    setBusyId(delivery.id);
    setError(null);
    try {
      await deliveryApi.updateStatus(delivery.id, { deliveryStatus: nextStatus, notes });
      setFailTarget(null);
      setFailNotes('');
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setBusyId(rescheduleTarget.id);
    setError(null);
    try {
      await deliveryApi.reschedule(rescheduleTarget.id, {
        scheduledAt: reschedDate ? new Date(reschedDate).toISOString() : undefined,
        assignedStaffId: reschedStaffId || undefined,
        notes: reschedNotes.trim() || undefined,
      });
      setRescheduleTarget(null);
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to reschedule delivery.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-ink">
          {isOwner ? 'Delivery Management' : 'My Deliveries'}
        </h2>
        <p className="mt-1 text-sm text-ink-secondary">
          {isOwner
            ? 'Assign active staff drivers, dispatch deliveries, track status transitions, and reschedule failed runs.'
            : 'Your assigned delivery queue. Start deliveries, navigate to retailers, and mark delivered or failed.'}
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters */}
      <section className="saas-card p-5 space-y-5">
        <div className="grid gap-3 md:grid-cols-3">
          {isOwner && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search delivery #, order #, or customer..."
                className="saas-input pl-10"
              />
            </div>
          )}

          <select
            aria-label="Filter by delivery status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as DeliveryStatus | '');
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="">All Statuses</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="DISPATCHED">Dispatched</option>
            <option value="IN_TRANSIT">In Transit</option>
            <option value="DELIVERED">Delivered</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-ink-secondary">Loading deliveries...</div>
        ) : deliveries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-10 text-center">
            <Truck className="mx-auto h-8 w-8 text-ink-muted" />
            <div className="mt-3 text-sm font-semibold text-ink">No deliveries found</div>
            <p className="mt-1 text-xs text-ink-secondary">
              {isOwner
                ? 'Orders automatically create scheduled deliveries ready for staff assignment.'
                : 'No deliveries are currently assigned to your account.'}
            </p>
          </div>
        ) : isOwner ? (
          /* OWNER TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 pr-4">Delivery / Order</th>
                  <th className="py-3 pr-4">Customer & Address</th>
                  <th className="py-3 pr-4">Assigned Staff</th>
                  <th className="py-3 pr-4">Scheduled</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {deliveries.map((d) => (
                  <tr key={d.id} className="hover:bg-surface-muted/50">
                    <td className="py-3.5 pr-4">
                      <div className="font-mono text-xs font-semibold text-ink">
                        {d.deliveryNumber}
                      </div>
                      <div className="text-xs text-ink-muted">
                        {d.order.orderNumber} · {formatCurrency(d.order.totalAmount)}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-medium text-ink">{d.order.customer.businessName}</div>
                      <div className="text-xs text-ink-muted max-w-xs truncate">
                        {[d.order.customer.address, d.order.customer.city]
                          .filter(Boolean)
                          .join(', ') || 'No address'}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-ink-secondary">
                      {d.assignedStaff ? (
                        <div>
                          <div className="font-medium text-ink">{d.assignedStaff.fullName}</div>
                          <div className="text-ink-muted">{d.assignedStaff.staffTitle}</div>
                        </div>
                      ) : (
                        <span className="text-ink-muted">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-ink-muted whitespace-nowrap">
                      {formatDateTime(d.scheduledAt)}
                    </td>
                    <td className="py-3.5 pr-4">
                      <StatusBadge status={d.deliveryStatus} />
                      {d.notes && (
                        <div className="mt-1 text-[11px] text-ink-muted max-w-[180px] truncate">
                          {d.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {(d.deliveryStatus === 'SCHEDULED' ||
                          d.deliveryStatus === 'DISPATCHED' ||
                          d.deliveryStatus === 'IN_TRANSIT') && (
                          <button
                            type="button"
                            onClick={() => {
                              setAssignTarget(d);
                              setAssignStaffId(d.assignedStaffId ?? activeStaff[0]?.id ?? '');
                              setAssignNotes(d.notes ?? '');
                            }}
                            className="saas-btn-secondary px-2.5 py-1 text-xs"
                          >
                            <UserCheck className="h-3 w-3" />
                            {d.assignedStaff ? 'Reassign' : 'Assign'}
                          </button>
                        )}
                        {d.deliveryStatus === 'SCHEDULED' && d.assignedStaffId && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleTransition(d, 'DISPATCHED')}
                            className="saas-btn-primary px-2.5 py-1 text-xs"
                          >
                            Dispatch
                          </button>
                        )}
                        {d.deliveryStatus === 'DISPATCHED' && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleTransition(d, 'IN_TRANSIT')}
                            className="saas-btn-secondary px-2.5 py-1 text-xs"
                          >
                            In Transit
                          </button>
                        )}
                        {(d.deliveryStatus === 'DISPATCHED' ||
                          d.deliveryStatus === 'IN_TRANSIT') && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleTransition(d, 'DELIVERED')}
                              className="rounded-lg border border-success/40 bg-success/10 px-2.5 py-1 text-xs font-medium text-success"
                            >
                              Delivered
                            </button>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => {
                                setFailTarget(d);
                                setFailNotes('');
                              }}
                              className="rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1 text-xs font-medium text-danger"
                            >
                              Failed
                            </button>
                          </>
                        )}
                        {d.deliveryStatus === 'FAILED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(d);
                              setReschedStaffId(d.assignedStaffId ?? '');
                              setReschedDate('');
                              setReschedNotes('');
                            }}
                            className="saas-btn-primary px-2.5 py-1 text-xs"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Reschedule
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* STAFF MOBILE-FIRST CARD QUEUE */
          <div className="grid gap-4 md:grid-cols-2">
            {deliveries.map((d) => {
              const telHref = buildTelHref(d.order.customer.phone);
              const mapsUrl = buildGoogleMapsUrl([
                d.order.customer.address,
                d.order.customer.city,
                d.order.customer.state,
                d.order.customer.postalCode,
              ]);

              return (
                <div key={d.id} className="rounded-2xl border border-border bg-surface-muted/40 p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-xs text-ink-muted">
                        {d.deliveryNumber} · {d.order.orderNumber}
                      </div>
                      <h3 className="mt-1 text-base font-bold text-ink">
                        {d.order.customer.businessName}
                      </h3>
                      {d.order.customer.contactPerson && (
                        <div className="text-xs text-ink-secondary">
                          Contact: {d.order.customer.contactPerson}
                        </div>
                      )}
                    </div>
                    <StatusBadge status={d.deliveryStatus} />
                  </div>

                  <div className="text-xs text-ink-secondary space-y-1">
                    <div>
                      Address:{' '}
                      {[
                        d.order.customer.address,
                        d.order.customer.city,
                        d.order.customer.state,
                      ]
                        .filter(Boolean)
                        .join(', ') || 'Not specified'}
                    </div>
                    <div>Scheduled: {formatDateTime(d.scheduledAt)}</div>
                    <div>
                      Order Summary: {d.order.items.length} item(s) ·{' '}
                      <strong className="text-ink">{formatCurrency(d.order.totalAmount)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {telHref && (
                      <a href={telHref} className="saas-btn-secondary px-3 py-1.5 text-xs">
                        <Phone className="h-3.5 w-3.5" />
                        Call Customer
                      </a>
                    )}
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="saas-btn-secondary px-3 py-1.5 text-xs"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Navigate
                      </a>
                    )}
                  </div>

                  {(d.deliveryStatus === 'SCHEDULED' ||
                    d.deliveryStatus === 'DISPATCHED' ||
                    d.deliveryStatus === 'IN_TRANSIT') && (
                    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                      {d.deliveryStatus === 'SCHEDULED' && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleTransition(d, 'DISPATCHED')}
                          className="saas-btn-primary px-3 py-1.5 text-xs"
                        >
                          Start Delivery
                        </button>
                      )}
                      {d.deliveryStatus === 'DISPATCHED' && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleTransition(d, 'IN_TRANSIT')}
                          className="saas-btn-secondary px-3 py-1.5 text-xs"
                        >
                          Mark In Transit
                        </button>
                      )}
                      {(d.deliveryStatus === 'DISPATCHED' || d.deliveryStatus === 'IN_TRANSIT') && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => void handleTransition(d, 'DELIVERED')}
                            className="rounded-xl bg-success px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Mark Delivered
                          </button>
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => {
                              setFailTarget(d);
                              setFailNotes('');
                            }}
                            className="rounded-xl bg-danger px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Mark Failed
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <PaginationControls pagination={pagination} onPageChange={setPage} />
      </section>

      {/* Assign Staff Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setAssignTarget(null)} />
          <form onSubmit={handleAssignSubmit} className="relative z-10 w-full max-w-md saas-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-semibold text-ink">
                Assign Staff — {assignTarget.deliveryNumber}
              </h3>
              <button type="button" onClick={() => setAssignTarget(null)} className="text-ink-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeStaff.length === 0 ? (
              <p className="text-xs text-warning">
                No active staff members found. Invite staff in Settings first.
              </p>
            ) : (
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Active Staff Driver *
                </label>
                <select
                  required
                  value={assignStaffId}
                  onChange={(e) => setAssignStaffId(e.target.value)}
                  className="saas-input"
                >
                  <option value="">Select staff...</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.staffTitle || 'Staff'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">Notes</label>
              <input
                type="text"
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                className="saas-input"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssignTarget(null)} className="saas-btn-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!assignStaffId || busyId === assignTarget.id}
                className="saas-btn-primary"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Failed Modal */}
      {failTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setFailTarget(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleTransition(failTarget, 'FAILED', failNotes.trim() || undefined);
            }}
            className="relative z-10 w-full max-w-md saas-card p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-ink">
              Mark Delivery Failed — {failTarget.deliveryNumber}
            </h3>
            <p className="text-xs text-ink-secondary">
              Recording a delivery failure preserves order financials for owner review or rescheduling.
            </p>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Failure Reason / Notes
              </label>
              <input
                type="text"
                required
                value={failNotes}
                onChange={(e) => setFailNotes(e.target.value)}
                placeholder="Shop closed, unreachable contact, rescheduled request..."
                className="saas-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFailTarget(null)} className="saas-btn-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === failTarget.id}
                className="rounded-xl bg-danger px-4 py-2 text-xs font-semibold text-white"
              >
                Confirm Failed
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reschedule Failed Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setRescheduleTarget(null)} />
          <form onSubmit={handleRescheduleSubmit} className="relative z-10 w-full max-w-md saas-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-ink">
              Reschedule Delivery — {rescheduleTarget.deliveryNumber}
            </h3>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                New Scheduled Date/Time
              </label>
              <input
                type="datetime-local"
                value={reschedDate}
                onChange={(e) => setReschedDate(e.target.value)}
                className="saas-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Reassign Staff (optional)
              </label>
              <select
                value={reschedStaffId}
                onChange={(e) => setReschedStaffId(e.target.value)}
                className="saas-input"
              >
                <option value="">Keep current / unassigned</option>
                {activeStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">Notes</label>
              <input
                type="text"
                value={reschedNotes}
                onChange={(e) => setReschedNotes(e.target.value)}
                className="saas-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRescheduleTarget(null)} className="saas-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={busyId === rescheduleTarget.id} className="saas-btn-primary">
                Reschedule
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
