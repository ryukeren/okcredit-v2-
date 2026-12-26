import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, CreditCard } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, orderApi, paymentApi } from '../services/api';
import type { PaymentDetailRecord } from '../types/financial';
import type { OrderSummary } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

export function PaymentDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [payment, setPayment] = useState<PaymentDetailRecord | null>(null);
  const [openOrders, setOpenOrders] = useState<OrderSummary[]>([]);
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [allocating, setAllocating] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadPayment = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await paymentApi.detail(id);
      setPayment(res.payment);

      if (res.payment.unallocatedAmount > 0) {
        const ordRes = await orderApi.list({ customerId: res.payment.customerId, limit: 100 });
        setOpenOrders(ordRes.orders.filter((o) => o.status !== 'CANCELLED' && o.dueAmount > 0));
      } else {
        setOpenOrders([]);
      }
      setAllocMap({});
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load payment details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadPayment();
  }, [loadPayment]);

  const handleAllocateCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payment) return;
    setError(null);
    setSuccessMsg(null);

    const allocations = Object.entries(allocMap)
      .map(([orderId, v]) => ({ orderId, amount: Number(v) || 0 }))
      .filter((a) => a.amount > 0);

    if (allocations.length === 0) {
      setError('Enter an allocation amount for at least one open order.');
      return;
    }

    setAllocating(true);
    try {
      await paymentApi.allocate(payment.id, allocations);
      setSuccessMsg('Unallocated credit successfully applied to selected order(s).');
      await loadPayment();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to allocate credit.');
    } finally {
      setAllocating(false);
    }
  };

  if (loading) {
    return <div className="saas-card p-10 text-center text-sm text-ink-muted">Loading payment receipt...</div>;
  }

  if (!payment) {
    return (
      <div className="space-y-4">
        <Link to="/payments" className="inline-flex items-center gap-2 text-xs text-ink-secondary">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Payments
        </Link>
        <div className="saas-card p-8 text-center text-sm text-danger">{error || 'Payment not found.'}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/payments"
          className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Payments
        </Link>
        <div className="flex gap-2">
          <Link to={`/customers/${payment.customerId}/statement`} className="saas-btn-secondary text-xs">
            View Customer Statement
          </Link>
          <Link to={`/payments/new?customerId=${payment.customerId}`} className="saas-btn-primary text-xs">
            New Payment
          </Link>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-success/30 bg-success/10 p-4 text-sm text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <section className="saas-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-5 w-5 text-accent" />
              <h2 className="text-xl font-bold text-ink font-mono">{payment.paymentNumber}</h2>
              <StatusBadge status={payment.allocationStatus} />
              {payment.isAdvancePayment && (
                <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent">
                  Advance Payment
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Customer: <strong className="text-ink">{payment.customer.businessName}</strong> · Recorded by{' '}
              {payment.recordedBy.fullName} on {formatDateTime(payment.paymentDate)}
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs text-ink-muted">Total Payment Receipt</div>
            <div className="text-2xl font-bold text-ink">{formatCurrency(payment.amount)}</div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="rounded-2xl border border-border bg-surface-muted/50 p-4">
            <div className="text-xs text-ink-muted">Payment Method</div>
            <div className="mt-1 font-semibold text-ink">{payment.paymentMethod.replace(/_/g, ' ')}</div>
            <div className="mt-0.5 text-xs text-ink-secondary">
              Ref: {payment.paymentReference || 'None'}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-surface-muted/50 p-4">
            <div className="text-xs text-ink-muted">Net Allocated to Orders</div>
            <div className="mt-1 text-lg font-bold text-success">{formatCurrency(payment.allocatedAmount)}</div>
          </div>
          <div className="rounded-2xl border border-border bg-surface-muted/50 p-4">
            <div className="text-xs text-ink-muted">Unallocated Credit Remaining</div>
            <div className="mt-1 text-lg font-bold text-ink">{formatCurrency(payment.unallocatedAmount)}</div>
          </div>
          <div className="rounded-2xl border border-border bg-surface-muted/50 p-4">
            <div className="text-xs text-ink-muted">Refunded on Cancellations</div>
            <div className="mt-1 text-lg font-bold text-danger">{formatCurrency(payment.refundedAmount)}</div>
          </div>
        </div>

        {payment.notes && (
          <div className="rounded-xl border border-border bg-surface-muted/40 px-4 py-3 text-xs text-ink-secondary">
            <strong className="text-ink">Notes:</strong> {payment.notes}
          </div>
        )}
      </section>

      <section className="saas-card p-6 space-y-4">
        <h3 className="text-sm font-semibold text-ink">Order Allocation Log (Immutable)</h3>
        {payment.allocations.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No order allocations recorded on this payment yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Order #</th>
                  <th className="py-2.5 pr-4">Order Status</th>
                  <th className="py-2.5 pr-4">Order Payment Status</th>
                  <th className="py-2.5 pr-4 text-right">Amount</th>
                  <th className="py-2.5 pr-4">Notes</th>
                  <th className="py-2.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payment.allocations.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pr-4">
                      <StatusBadge status={a.entryType === 'ALLOCATION' ? 'PAYMENT_CREDIT' : 'REVERSAL'} label={a.entryType} />
                    </td>
                    <td className="py-3 pr-4 font-mono font-semibold text-ink">{a.order.orderNumber}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={a.order.status} />
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={a.order.paymentStatus} />
                    </td>
                    <td
                      className={`py-3 pr-4 text-right font-semibold ${
                        a.entryType === 'REVERSAL' ? 'text-danger' : 'text-success'
                      }`}
                    >
                      {a.entryType === 'REVERSAL' ? '-' : ''}
                      {formatCurrency(a.allocatedAmount)}
                    </td>
                    <td className="py-3 pr-4 text-ink-secondary">{a.notes || '—'}</td>
                    <td className="py-3 text-ink-muted">{formatDateTime(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {payment.refunds.length > 0 && (
        <section className="saas-card p-6 space-y-4">
          <h3 className="text-sm font-semibold text-ink">Refunds Issued (Original Payment Preserved)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Order</th>
                  <th className="py-2.5 pr-4">Method / Ref</th>
                  <th className="py-2.5 pr-4 text-right">Refund Amount</th>
                  <th className="py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payment.refunds.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 text-ink-secondary">{formatDateTime(r.createdAt)}</td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-ink">
                      {r.order?.orderNumber || 'Account Refund'}
                    </td>
                    <td className="py-2.5 pr-4 text-ink">
                      {r.refundMethod.replace(/_/g, ' ')} {r.refundReference ? `(${r.refundReference})` : ''}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-semibold text-danger">
                      {formatCurrency(r.amount)}
                    </td>
                    <td className="py-2.5 text-ink-secondary">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {payment.unallocatedAmount > 0 && openOrders.length > 0 && (
        <section className="saas-card p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Allocate Remaining Unallocated Credit ({formatCurrency(payment.unallocatedAmount)})
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              Apply unused customer credit from this payment to open orders without creating duplicate ledger credits.
            </p>
          </div>
          <form onSubmit={handleAllocateCredit} className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase tracking-wider text-ink-muted">
                    <th className="py-2 pr-3">Order #</th>
                    <th className="py-2 pr-3">Payment Status</th>
                    <th className="py-2 pr-3 text-right">Due Amount</th>
                    <th className="py-2 pr-3 text-right">Apply Amount (₹)</th>
                    <th className="py-2 text-right">Fill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {openOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-ink">{o.orderNumber}</td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={o.paymentStatus} />
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-danger">
                        {formatCurrency(o.dueAmount)}
                      </td>
                      <td className="py-2.5 pr-3 text-right">
                        <input
                          type="number"
                          min="0"
                          max={Math.min(o.dueAmount, payment.unallocatedAmount)}
                          step="0.01"
                          value={allocMap[o.id] ?? ''}
                          onChange={(e) =>
                            setAllocMap((prev) => ({ ...prev, [o.id]: e.target.value }))
                          }
                          placeholder="0.00"
                          className="saas-input w-28 text-right py-1 px-2 text-xs"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setAllocMap((prev) => ({
                              ...prev,
                              [o.id]: String(
                                Number(Math.min(o.dueAmount, payment.unallocatedAmount).toFixed(2))
                              ),
                            }))
                          }
                          className="text-accent font-medium hover:underline"
                        >
                          Max
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={allocating} className="saas-btn-primary text-xs">
                {allocating ? 'Applying Credit...' : 'Apply Unallocated Credit'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
