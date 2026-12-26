import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, CreditCard } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, customerApi, orderApi, paymentApi } from '../services/api';
import type { CustomerRecord, OrderSummary, PaymentMethod } from '../types/wholesale';
import { formatCurrency, formatDate } from '../utils/format';

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function RecordPaymentPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') ?? '';

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [openOrders, setOpenOrders] = useState<OrderSummary[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [isAdvancePayment, setIsAdvancePayment] = useState(false);
  const [allocationMode, setAllocationMode] = useState<'MANUAL' | 'FIFO' | 'UNALLOCATED'>('MANUAL');
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    customerApi
      .list({ status: 'all', limit: 100 })
      .then((res) => setCustomers(res.customers))
      .catch(() => undefined);
  }, []);

  const loadCustomerAndOrders = useCallback(async (custId: string) => {
    if (!custId) {
      setSelectedCustomer(null);
      setOpenOrders([]);
      setAllocMap({});
      return;
    }

    setLoadingOrders(true);
    try {
      const [custRes, ordRes] = await Promise.all([
        customerApi.detail(custId),
        orderApi.list({ customerId: custId, limit: 100 }),
      ]);
      setSelectedCustomer(custRes.customer);
      const dueOrders = ordRes.orders.filter(
        (o) => o.status !== 'CANCELLED' && o.dueAmount > 0
      );
      setOpenOrders(dueOrders);
      setAllocMap({});
    } catch {
      setOpenOrders([]);
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomerAndOrders(customerId);
  }, [customerId, loadCustomerAndOrders]);

  const numericAmount = Math.max(0, Number(amount) || 0);
  const manualAllocList = Object.entries(allocMap)
    .map(([orderId, raw]) => ({ orderId, amount: Number(raw) || 0 }))
    .filter((a) => a.amount > 0);
  const manualAllocatedSum = manualAllocList.reduce((acc, a) => acc + a.amount, 0);
  const manualRemainingUnallocated = Math.max(0, numericAmount - manualAllocatedSum);

  const handleSetOrderFullDue = (order: OrderSummary) => {
    const otherSum = Object.entries(allocMap)
      .filter(([id]) => id !== order.id)
      .reduce((acc, [, v]) => acc + (Number(v) || 0), 0);
    const availableForThis = Math.max(0, numericAmount - otherSum);
    const apply = Math.min(order.dueAmount, availableForThis || order.dueAmount);
    setAllocMap((prev) => ({ ...prev, [order.id]: String(Number(apply.toFixed(2))) }));
    if (!amount || numericAmount === 0) {
      setAmount(String(Number(order.dueAmount.toFixed(2))));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerId) {
      setError('Select a customer first.');
      return;
    }
    if (numericAmount <= 0) {
      setError('Payment amount must be greater than 0.');
      return;
    }
    if (allocationMode === 'MANUAL' && manualAllocatedSum - numericAmount > 0.001) {
      setError('Total order allocations exceed payment amount.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await paymentApi.record({
        customerId,
        amount: Number(numericAmount.toFixed(2)),
        paymentMethod,
        paymentReference: paymentReference.trim() || undefined,
        notes: notes.trim() || undefined,
        paymentDate: paymentDate || undefined,
        isAdvancePayment,
        allocationMode,
        allocations: allocationMode === 'MANUAL' ? manualAllocList : [],
        idempotencyKey,
      });
      setIdempotencyKey(generateIdempotencyKey());
      navigate(`/payments/${res.payment.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to="/payments"
          className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Payments
        </Link>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <section className="saas-card p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <CreditCard className="h-4 w-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">Record Customer Payment</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Customer *
                </label>
                <select
                  required
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    setIdempotencyKey(generateIdempotencyKey());
                  }}
                  className="saas-input"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.businessName} (Outstanding: {formatCurrency(c.outstandingBalance)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Amount Received (₹) *
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setIdempotencyKey(generateIdempotencyKey());
                  }}
                  placeholder="0.00"
                  className="saas-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Payment Method *
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="saas-input"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="saas-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Receipt / UTR / Cheque Ref #
                </label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="e.g., UTR-4821992 or Cash Receipt"
                  className="saas-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment remark..."
                  className="saas-input"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-muted/60 p-3.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isAdvancePayment}
                onChange={(e) => setIsAdvancePayment(e.target.checked)}
                className="mt-0.5 rounded border-border"
              />
              <div>
                <span className="font-semibold text-ink block">
                  Allow Advance / Excess Customer Credit
                </span>
                <span className="text-ink-muted">
                  Permits payment greater than current outstanding balance; unallocated remainder stays as customer credit.
                </span>
              </div>
            </label>
          </section>

          <section className="saas-card p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">Order Allocation Strategy</h3>
                <p className="text-xs text-ink-muted">
                  Choose how this receipt allocates across open customer orders.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-border bg-surface-muted p-1 text-xs">
                {(['MANUAL', 'FIFO', 'UNALLOCATED'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setAllocationMode(mode)}
                    className={`rounded-lg px-3 py-1.5 font-medium transition ${
                      allocationMode === mode
                        ? 'bg-pill-active text-pill-active-fg shadow-sm'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {mode === 'MANUAL'
                      ? 'Manual Orders'
                      : mode === 'FIFO'
                        ? 'Auto FIFO'
                        : 'Hold Unallocated'}
                  </button>
                ))}
              </div>
            </div>

            {allocationMode === 'FIFO' && (
              <p className="text-xs text-ink-secondary rounded-xl border border-border bg-surface-muted/50 p-3.5">
                Server will automatically allocate this payment against the customer&apos;s oldest unpaid or partially paid orders first; any surplus remains unallocated customer credit.
              </p>
            )}

            {allocationMode === 'UNALLOCATED' && (
              <p className="text-xs text-ink-secondary rounded-xl border border-border bg-surface-muted/50 p-3.5">
                Full payment amount will be posted to the customer ledger immediately and held as unallocated customer credit for later invoice settlement.
              </p>
            )}

            {allocationMode === 'MANUAL' && (
              <div>
                {!customerId ? (
                  <p className="text-xs text-ink-muted py-4">Select a customer to view open orders.</p>
                ) : loadingOrders ? (
                  <p className="text-xs text-ink-muted py-4">Loading customer open orders...</p>
                ) : openOrders.length === 0 ? (
                  <p className="text-xs text-ink-secondary rounded-xl border border-border bg-surface-muted/40 p-4">
                    This customer has no unpaid orders. You can still record an advance/account payment and leave allocations empty.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[11px] uppercase tracking-wider text-ink-muted">
                          <th className="py-2 pr-3">Order #</th>
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3 text-right">Due</th>
                          <th className="py-2 pr-3 text-right">Allocate (₹)</th>
                          <th className="py-2 text-right">Quick</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {openOrders.map((ord) => (
                          <tr key={ord.id}>
                            <td className="py-2.5 pr-3 font-mono font-semibold text-ink">
                              {ord.orderNumber}
                            </td>
                            <td className="py-2.5 pr-3 text-ink-secondary">
                              {formatDate(ord.createdAt)}
                            </td>
                            <td className="py-2.5 pr-3">
                              <StatusBadge status={ord.paymentStatus} />
                            </td>
                            <td className="py-2.5 pr-3 text-right font-semibold text-danger">
                              {formatCurrency(ord.dueAmount)}
                            </td>
                            <td className="py-2.5 pr-3 text-right">
                              <input
                                type="number"
                                min="0"
                                max={ord.dueAmount}
                                step="0.01"
                                value={allocMap[ord.id] ?? ''}
                                onChange={(e) =>
                                  setAllocMap((prev) => ({ ...prev, [ord.id]: e.target.value }))
                                }
                                placeholder="0.00"
                                className="saas-input w-28 text-right py-1 px-2 text-xs"
                              />
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleSetOrderFullDue(ord)}
                                className="text-[11px] font-medium text-accent hover:underline"
                              >
                                Full Due
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <section className="saas-card p-6 space-y-4">
            <h3 className="text-sm font-semibold text-ink border-b border-border pb-2.5">
              Customer Balance Summary
            </h3>
            {selectedCustomer ? (
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Customer</dt>
                  <dd className="font-semibold text-ink">{selectedCustomer.businessName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Opening Balance</dt>
                  <dd className="font-medium text-ink">{formatCurrency(selectedCustomer.openingBalance)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Current Outstanding</dt>
                  <dd className="font-bold text-danger">
                    {formatCurrency(selectedCustomer.outstandingBalance)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Existing Advance Credit</dt>
                  <dd className="font-medium text-success">
                    {formatCurrency(selectedCustomer.advanceCredit ?? 0)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Credit Limit</dt>
                  <dd className="font-medium text-ink">{formatCurrency(selectedCustomer.creditLimit)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Available Credit</dt>
                  <dd className="font-semibold text-success">
                    {formatCurrency(selectedCustomer.availableCredit)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-ink-muted">
                Choose a customer to load their live ledger balance and open invoices.
              </p>
            )}

            <div className="rounded-xl border border-border bg-surface-muted p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Receipt Amount</span>
                <span className="font-semibold text-ink">{formatCurrency(numericAmount)}</span>
              </div>
              {allocationMode === 'MANUAL' && (
                <>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Allocated to Orders</span>
                    <span className="font-medium text-success">
                      {formatCurrency(manualAllocatedSum)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1.5">
                    <span className="text-ink-secondary">Unallocated Credit</span>
                    <span className="font-medium text-ink">
                      {formatCurrency(manualRemainingUnallocated)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !customerId || numericAmount <= 0}
              className="saas-btn-primary w-full"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Posting Atomic Payment...' : 'Confirm & Record Payment'}
            </button>

            <p className="text-[11px] text-ink-muted text-center">
              Idempotency protected · Creates immutable receipt & ledger entry atomically.
            </p>
          </section>
        </div>
      </form>
    </div>
  );
}
