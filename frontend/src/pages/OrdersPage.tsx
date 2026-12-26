import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Eye,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, customerApi, orderApi, productApi } from '../services/api';
import type {
  CustomerRecord,
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PaginationMeta,
  ProductRecord,
} from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

interface CartItem {
  product: ProductRecord;
  quantity: number;
}

export function OrdersPage() {
  const [tab, setTab] = useState<'history' | 'create'>('history');

  // Order history state
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Order detail + cancellation modal
  const [detailOrder, setDetailOrder] = useState<OrderDetail | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OrderDetail | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Order creation state (5-step flow)
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [dueDate, setDueDate] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Paid-order cancellation workflow fields
  const [cancelResolution, setCancelResolution] = useState<'CREDIT_TO_BALANCE' | 'REFUND_CUSTOMER'>('CREDIT_TO_BALANCE');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER'>('CASH');
  const [refundReference, setRefundReference] = useState('');

  const loadHistory = useCallback(async () => {
    setLoadingOrders(true);
    setError(null);
    try {
      const res = await orderApi.list({
        search: search.trim() || undefined,
        customerId: customerFilter || undefined,
        status: statusFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 12,
      });
      setOrders(res.orders);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load orders.');
    } finally {
      setLoadingOrders(false);
    }
  }, [search, customerFilter, statusFilter, dateFrom, dateTo, page]);

  const loadDropdownData = useCallback(async () => {
    try {
      const [custRes, prodRes] = await Promise.all([
        customerApi.list({ status: 'active', limit: 100 }),
        productApi.list({ status: 'active', limit: 100 }),
      ]);
      setCustomers(custRes.customers);
      setProducts(prodRes.products);
    } catch {
      // Handled inside individual action states
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    void loadDropdownData();
  }, [loadDropdownData]);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;
  const availableProducts = products.filter((p) => p.isActive && p.stockQty > 0);
  const selectedProduct = availableProducts.find((p) => p.id === selectedProductId) ?? null;

  const subtotal = cart.reduce((sum, item) => sum + item.product.sellingPrice * item.quantity, 0);
  const discountNum = Math.max(0, Number(discountAmount) || 0);
  const previewTotal = Math.max(0, subtotal - discountNum);

  const handleAddToCart = () => {
    if (!selectedProduct) return;
    const qty = Number(itemQty);
    if (!Number.isInteger(qty) || qty <= 0) {
      setCreateError('Quantity must be at least 1.');
      return;
    }

    setCreateError(null);
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === selectedProduct.id);
      if (existing) {
        const nextQty = existing.quantity + qty;
        if (nextQty > selectedProduct.stockQty) {
          setCreateError(
            `Only ${selectedProduct.stockQty} ${selectedProduct.unit} available for ${selectedProduct.name}.`
          );
          return prev;
        }
        return prev.map((c) =>
          c.product.id === selectedProduct.id ? { ...c, quantity: nextQty } : c
        );
      }
      if (qty > selectedProduct.stockQty) {
        setCreateError(
          `Only ${selectedProduct.stockQty} ${selectedProduct.unit} available for ${selectedProduct.name}.`
        );
        return prev;
      }
      return [...prev, { product: selectedProduct, quantity: qty }];
    });
    setItemQty('1');
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!selectedCustomerId) {
      setCreateError('Step 1: Please select an active customer.');
      return;
    }
    if (cart.length === 0) {
      setCreateError('Step 2: Please add at least one product to the order.');
      return;
    }

    setCreating(true);
    try {
      const res = await orderApi.create({
        customerId: selectedCustomerId,
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        discountAmount: discountNum,
        dueDate: dueDate || undefined,
        notes: orderNotes.trim() || undefined,
      });

      setCart([]);
      setDiscountAmount('0');
      setDueDate('');
      setOrderNotes('');
      setSelectedCustomerId('');
      setSelectedProductId('');
      setDetailOrder(res.order);
      setTab('history');
      await Promise.all([loadHistory(), loadDropdownData()]);
    } catch (err) {
      setCreateError(err instanceof ApiClientError ? err.message : 'Unable to place order.');
    } finally {
      setCreating(false);
    }
  };

  const openOrderDetail = async (id: string) => {
    setError(null);
    try {
      const res = await orderApi.detail(id);
      setDetailOrder(res.order);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load order detail.');
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelling(true);
    setError(null);
    try {
      const hasPayments = cancelTarget.paidAmount > 0;
      const res = await orderApi.cancel(cancelTarget.id, {
        reason: cancelReason.trim(),
        ...(hasPayments
          ? {
              resolution: cancelResolution,
              ...(cancelResolution === 'REFUND_CUSTOMER'
                ? {
                    refundMethod,
                    refundReference: refundReference.trim() || undefined,
                  }
                : {}),
            }
          : {}),
      });
      setCancelTarget(null);
      setCancelReason('');
      setRefundReference('');
      setDetailOrder(res.order);
      await Promise.all([loadHistory(), loadDropdownData()]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to cancel order.');
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Wholesale Orders</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Atomic order creation with server-verified totals, credit checks, stock deduction, and cancellation recovery.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              tab === 'history'
                ? 'bg-pill-active text-pill-active-fg'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            Order History
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setCreateError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              tab === 'create'
                ? 'bg-pill-active text-pill-active-fg'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            New Order
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'create' ? (
        <form onSubmit={handlePlaceOrder} className="space-y-6">
          {createError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{createError}</span>
            </div>
          )}

          {/* Step 1: Select Customer */}
          <section className="saas-card p-6 space-y-4">
            <h3 className="text-sm font-semibold text-ink">Step 1 — Select Active Retailer</h3>
            <select
              aria-label="Select Customer"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="saas-input"
            >
              <option value="">Choose customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName} {c.phone ? `(${c.phone})` : ''} · Credit Limit{' '}
                  {formatCurrency(c.creditLimit)}
                </option>
              ))}
            </select>

            {selectedCustomer && (
              <div className="grid gap-3 sm:grid-cols-3 rounded-2xl border border-border bg-surface-muted p-4 text-xs">
                <div>
                  <div className="text-ink-muted">Credit Limit</div>
                  <div className="mt-1 font-semibold text-ink">
                    {formatCurrency(selectedCustomer.creditLimit)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-muted">Current Outstanding</div>
                  <div className="mt-1 font-semibold text-ink">
                    {formatCurrency(selectedCustomer.outstandingBalance)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-muted">Available Credit</div>
                  <div
                    className={`mt-1 font-semibold ${
                      selectedCustomer.creditLimit <= 0 ? 'text-danger' : 'text-success'
                    }`}
                  >
                    {selectedCustomer.creditLimit <= 0
                      ? '₹0.00 (Credit limit required)'
                      : formatCurrency(selectedCustomer.availableCredit)}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Step 2 & 3: Select Products & Quantities */}
          <section className="saas-card p-6 space-y-4">
            <h3 className="text-sm font-semibold text-ink">
              Step 2 & 3 — Select Products & Quantities
            </h3>
            <div className="grid gap-3 sm:grid-cols-4">
              <select
                aria-label="Select Product"
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="saas-input sm:col-span-2"
              >
                <option value="">Choose in-stock product...</option>
                {availableProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name} ({p.stockQty} {p.unit} avail · {formatCurrency(p.sellingPrice)})
                  </option>
                ))}
              </select>

              <input
                type="number"
                min="1"
                step="1"
                max={selectedProduct?.stockQty ?? undefined}
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                placeholder="Qty"
                className="saas-input"
              />

              <button
                type="button"
                disabled={!selectedProduct}
                onClick={handleAddToCart}
                className="saas-btn-secondary"
              >
                <Plus className="h-4 w-4" />
                Add Item
              </button>
            </div>

            {cart.length > 0 && (
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-2.5 pr-4">Product</th>
                      <th className="py-2.5 pr-4">SKU</th>
                      <th className="py-2.5 pr-4 text-right">Avail</th>
                      <th className="py-2.5 pr-4 text-right">Qty</th>
                      <th className="py-2.5 pr-4 text-right">Unit Price</th>
                      <th className="py-2.5 pr-4 text-right">Line Total</th>
                      <th className="py-2.5 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cart.map((item) => (
                      <tr key={item.product.id}>
                        <td className="py-3 pr-4 font-medium text-ink">{item.product.name}</td>
                        <td className="py-3 pr-4 font-mono text-xs text-ink-muted">
                          {item.product.sku}
                        </td>
                        <td className="py-3 pr-4 text-right text-xs text-ink-secondary">
                          {item.product.stockQty} {item.product.unit}
                        </td>
                        <td className="py-3 pr-4 text-right">
                          <input
                            type="number"
                            min={1}
                            max={item.product.stockQty}
                            value={item.quantity}
                            onChange={(e) => {
                              const next = Math.max(
                                1,
                                Math.min(item.product.stockQty, Number(e.target.value) || 1)
                              );
                              setCart((prev) =>
                                prev.map((row) =>
                                  row.product.id === item.product.id
                                    ? { ...row, quantity: next }
                                    : row
                                )
                              );
                            }}
                            className="saas-input w-20 text-right py-1 px-2"
                          />
                        </td>
                        <td className="py-3 pr-4 text-right text-ink">
                          {formatCurrency(item.product.sellingPrice)}
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold text-ink">
                          {formatCurrency(item.product.sellingPrice * item.quantity)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.filter((row) => row.product.id !== item.product.id)
                              )
                            }
                            className="text-danger hover:opacity-80 p-1"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Step 4 & 5: Totals, Review & Confirm */}
          <section className="saas-card p-6 grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-ink">Step 4 — Discount, Due Date & Delivery Notes</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Order Discount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="saas-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Payment Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="saas-input"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Order / Dispatch Notes
                </label>
                <textarea
                  rows={2}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Optional delivery instructions..."
                  className="saas-input"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface-muted p-5 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">Step 5 — Review & Confirm</h3>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Totals, stock availability, and customer credit are authoritatively recalculated and locked server-side. Newly created orders initialize UNPAID and post to the customer ledger; payments settle dues via the Payments workflow.
                </p>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-ink-secondary">Subtotal</dt>
                    <dd className="font-medium text-ink">{formatCurrency(subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-secondary">Discount</dt>
                    <dd className="font-medium text-ink">-{formatCurrency(discountNum)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-ink">
                    <dt>Final Order Total</dt>
                    <dd>{formatCurrency(previewTotal)}</dd>
                  </div>
                </dl>
              </div>

              <button
                type="submit"
                disabled={creating || cart.length === 0 || !selectedCustomerId}
                className="saas-btn-primary w-full"
              >
                {creating ? 'Creating Order...' : 'Confirm & Create Order'}
              </button>
            </div>
          </section>
        </form>
      ) : (
        <section className="saas-card p-5 space-y-5">
          {/* History Filters */}
          <div className="grid gap-3 md:grid-cols-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Order # or customer..."
                className="saas-input pl-10"
              />
            </div>

            <select
              aria-label="Filter by customer"
              value={customerFilter}
              onChange={(e) => {
                setCustomerFilter(e.target.value);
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
              aria-label="Filter by order status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as OrderStatus | '');
                setPage(1);
              }}
              className="saas-input"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="PROCESSING">Processing</option>
              <option value="DELIVERED">Delivered</option>
              <option value="CANCELLED">Cancelled</option>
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

          {loadingOrders ? (
            <div className="py-12 text-center text-sm text-ink-secondary">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 text-ink-muted" />
              <div className="mt-3 text-sm font-semibold text-ink">No orders yet</div>
              <p className="mt-1 text-xs text-ink-secondary">
                Create a wholesale order to deduct stock and generate a delivery run automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-4">Order #</th>
                    <th className="py-3 pr-4">Customer</th>
                    <th className="py-3 pr-4">Date</th>
                    <th className="py-3 pr-4 text-right">Total</th>
                    <th className="py-3 pr-4">Order Status</th>
                    <th className="py-3 pr-4">Delivery</th>
                    <th className="py-3 pr-4">Payment</th>
                    <th className="py-3 text-right">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-surface-muted/50">
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-ink">
                        {o.orderNumber}
                      </td>
                      <td className="py-3.5 pr-4">
                        <div className="font-medium text-ink">{o.customer.businessName}</div>
                        <div className="text-xs text-ink-muted">{o.itemCount} line item(s)</div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-ink-muted whitespace-nowrap">
                        {formatDateTime(o.createdAt)}
                      </td>
                      <td className="py-3.5 pr-4 text-right font-semibold text-ink">
                        {formatCurrency(o.totalAmount)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="py-3.5 pr-4">
                        {o.delivery ? <StatusBadge status={o.delivery.deliveryStatus} /> : '—'}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={o.paymentStatus} />
                      </td>
                      <td className="py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => void openOrderDetail(o.id)}
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <PaginationControls pagination={pagination} onPageChange={setPage} />
        </section>
      )}

      {/* Order Detail Drawer */}
      {detailOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setDetailOrder(null)}
          />
          <div className="relative z-10 h-full w-full max-w-2xl overflow-y-auto bg-surface border-l border-border p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-lg font-bold font-mono text-ink">{detailOrder.orderNumber}</h3>
                  <StatusBadge status={detailOrder.status} />
                  <StatusBadge status={detailOrder.paymentStatus} />
                </div>
                <p className="mt-1 text-xs text-ink-secondary">
                  {detailOrder.customer.businessName} · Created {formatDateTime(detailOrder.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailOrder.status === 'CANCELLED' && detailOrder.cancellationReason && (
              <div className="rounded-xl border border-border bg-surface-muted p-3.5 text-xs text-ink-secondary space-y-1">
                <div>
                  <strong className="text-ink">Cancelled:</strong> {detailOrder.cancellationReason}
                </div>
                {detailOrder.cancellationResolution && (
                  <div className="text-[11px] text-ink-muted">
                    Financial Resolution: <span className="font-mono text-ink">{detailOrder.cancellationResolution}</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <h4 className="text-sm font-semibold text-ink mb-2">Line Items (Price Snapshots)</h4>
              <div className="overflow-x-auto rounded-2xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-muted text-ink-muted uppercase">
                    <tr>
                      <th className="p-3">Product</th>
                      <th className="p-3">SKU</th>
                      <th className="p-3 text-right">Qty</th>
                      <th className="p-3 text-right">Unit Price</th>
                      <th className="p-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {detailOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td className="p-3 font-medium text-ink">{item.productNameSnapshot}</td>
                        <td className="p-3 font-mono text-ink-muted">{item.skuSnapshot}</td>
                        <td className="p-3 text-right">
                          {item.quantity} {item.unitSnapshot}
                        </td>
                        <td className="p-3 text-right">{formatCurrency(item.unitPrice)}</td>
                        <td className="p-3 text-right font-semibold text-ink">
                          {formatCurrency(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface-muted p-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Subtotal</span>
                <span>{formatCurrency(detailOrder.subtotalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Discount</span>
                <span>-{formatCurrency(detailOrder.discountAmount)}</span>
              </div>
              <div className="flex justify-between font-bold text-ink border-t border-border pt-2">
                <span>
                  Order Total (Paid: {formatCurrency(detailOrder.paidAmount)} · Due: {formatCurrency(detailOrder.dueAmount)})
                </span>
                <span>{formatCurrency(detailOrder.totalAmount)}</span>
              </div>
            </div>

            {detailOrder.paymentAllocations && detailOrder.paymentAllocations.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold text-ink mb-2">Payment Allocations</h4>
                <div className="overflow-x-auto rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-muted text-ink-muted uppercase">
                      <tr>
                        <th className="p-2.5">Receipt</th>
                        <th className="p-2.5">Type</th>
                        <th className="p-2.5">Method</th>
                        <th className="p-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detailOrder.paymentAllocations.map((a) => (
                        <tr key={a.id}>
                          <td className="p-2.5 font-mono text-ink">{a.payment.paymentNumber}</td>
                          <td className="p-2.5">
                            <StatusBadge status={a.entryType === 'ALLOCATION' ? 'PAYMENT_CREDIT' : 'REVERSAL'} label={a.entryType} />
                          </td>
                          <td className="p-2.5 text-ink-secondary">{a.payment.paymentMethod}</td>
                          <td className={`p-2.5 text-right font-semibold ${a.entryType === 'REVERSAL' ? 'text-danger' : 'text-success'}`}>
                            {a.entryType === 'REVERSAL' ? '-' : ''}
                            {formatCurrency(a.allocatedAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailOrder.status !== 'CANCELLED' && detailOrder.dueAmount > 0 && (
              <div className="flex justify-end">
                <Link
                  to={`/payments/new?customerId=${detailOrder.customerId}`}
                  onClick={() => setDetailOrder(null)}
                  className="saas-btn-secondary text-xs"
                >
                  Record Payment for Customer
                </Link>
              </div>
            )}

            {detailOrder.delivery && (
              <div className="rounded-2xl border border-border p-4 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-ink">
                    Delivery {detailOrder.delivery.deliveryNumber}
                  </div>
                  <div className="text-ink-muted mt-0.5">
                    Assigned: {detailOrder.delivery.assignedStaff?.fullName || 'Unassigned'}
                  </div>
                </div>
                <StatusBadge status={detailOrder.delivery.deliveryStatus} />
              </div>
            )}

            {detailOrder.status !== 'CANCELLED' &&
              detailOrder.status !== 'DELIVERED' &&
              (!detailOrder.delivery ||
                detailOrder.delivery.deliveryStatus === 'SCHEDULED' ||
                detailOrder.delivery.deliveryStatus === 'FAILED') && (
                <div className="pt-2 border-t border-border flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setCancelTarget(detailOrder);
                      setCancelReason('');
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-2 text-xs font-semibold text-danger hover:bg-danger/20"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Cancel Order & Restore Stock
                  </button>
                </div>
              )}
          </div>
        </div>
      )}

      {/* Cancel Order Reason Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setCancelTarget(null)} />
          <form onSubmit={handleConfirmCancel} className="relative z-10 w-full max-w-md saas-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-ink">
              Cancel Order {cancelTarget.orderNumber}
            </h3>
            <p className="text-xs text-ink-secondary">
              Cancelling restores deducted inventory cleanly and posts an immutable financial reversal without deleting history.
            </p>
            {cancelTarget.paidAmount > 0 && (
              <div className="rounded-xl border border-warning/40 bg-warning/10 p-3.5 space-y-3 text-xs">
                <div className="font-semibold text-warning">
                  Paid Order Detected — Allocated Paid: {formatCurrency(cancelTarget.paidAmount)}
                </div>
                <div>
                  <label className="block font-medium text-ink mb-1">Financial Reversal Policy *</label>
                  <select
                    value={cancelResolution}
                    onChange={(e) =>
                      setCancelResolution(e.target.value as 'CREDIT_TO_BALANCE' | 'REFUND_CUSTOMER')
                    }
                    className="saas-input text-xs"
                  >
                    <option value="CREDIT_TO_BALANCE">
                      Issue Credit Note & Release Payment to Customer Unallocated Credit
                    </option>
                    <option value="REFUND_CUSTOMER">
                      Issue Credit Note & Refund Customer Payment Outbound
                    </option>
                  </select>
                </div>
                {cancelResolution === 'REFUND_CUSTOMER' && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-ink-secondary mb-1">Refund Method *</label>
                      <select
                        value={refundMethod}
                        onChange={(e) =>
                          setRefundMethod(
                            e.target.value as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER'
                          )
                        }
                        className="saas-input text-xs"
                      >
                        <option value="CASH">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="BANK_TRANSFER">Bank Transfer</option>
                        <option value="CHEQUE">Cheque</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-ink-secondary mb-1">Refund Reference</label>
                      <input
                        type="text"
                        value={refundReference}
                        onChange={(e) => setRefundReference(e.target.value)}
                        placeholder="UTR / Cash voucher"
                        className="saas-input text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Cancellation Reason *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Customer cancelled or postponed..."
                className="saas-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="saas-btn-secondary"
              >
                Keep Order
              </button>
              <button
                type="submit"
                disabled={cancelling || cancelReason.trim().length < 3}
                className="rounded-xl bg-danger px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
