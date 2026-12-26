import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowUpDown, Boxes, X } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, inventoryApi, productApi } from '../services/api';
import type {
  PaginationMeta,
  ProductRecord,
  StockMovementRecord,
  StockMovementType,
} from '../types/wholesale';
import { formatDateTime } from '../utils/format';

export function InventoryPage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [alerts, setAlerts] = useState<ProductRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [movPagination, setMovPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [activeTab, setActiveTab] = useState<'levels' | 'history'>('levels');
  const [filterProductId, setFilterProductId] = useState('');
  const [filterType, setFilterType] = useState<StockMovementType | ''>('');
  const [movPage, setMovPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stock adjustment modal
  const [adjustTarget, setAdjustTarget] = useState<ProductRecord | null>(null);
  const [action, setAction] = useState<'ADD' | 'REDUCE' | 'ADJUST'>('ADD');
  const [quantity, setQuantity] = useState('1');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Threshold editor modal
  const [threshTarget, setThreshTarget] = useState<ProductRecord | null>(null);
  const [minThreshold, setMinThreshold] = useState('10');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, alertRes, movRes] = await Promise.all([
        productApi.list({ status: 'active', limit: 100 }),
        inventoryApi.lowStockAlerts(),
        inventoryApi.listMovements({
          productId: filterProductId || undefined,
          movementType: filterType || undefined,
          page: movPage,
          limit: 15,
        }),
      ]);
      setProducts(prodRes.products);
      setAlerts(alertRes.alerts);
      setMovements(movRes.movements);
      setMovPagination(movRes.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load inventory data.');
    } finally {
      setLoading(false);
    }
  }, [filterProductId, filterType, movPage]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const openMovementModal = (p: ProductRecord, defaultAction: 'ADD' | 'REDUCE' | 'ADJUST') => {
    setAdjustTarget(p);
    setAction(defaultAction);
    setQuantity('1');
    setNotes('');
    setModalError(null);
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setModalError(null);

    const qtyNum = Number(quantity);
    if (!Number.isInteger(qtyNum) || qtyNum === 0) {
      setModalError('Quantity must be a non-zero whole number.');
      return;
    }

    setSubmitting(true);
    try {
      await inventoryApi.recordMovement({
        productId: adjustTarget.id,
        action,
        quantity: qtyNum,
        notes: notes.trim() || undefined,
      });
      setAdjustTarget(null);
      await fetchAll();
    } catch (err) {
      setModalError(err instanceof ApiClientError ? err.message : 'Unable to update stock.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threshTarget) return;
    setModalError(null);
    setSubmitting(true);
    try {
      await inventoryApi.updateThreshold(threshTarget.id, Number(minThreshold));
      setThreshTarget(null);
      await fetchAll();
    } catch (err) {
      setModalError(err instanceof ApiClientError ? err.message : 'Unable to update threshold.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Inventory & Stock Movements</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Track live stock balances, configure reorder thresholds, and audit every movement.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setActiveTab('levels')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === 'levels'
                ? 'bg-pill-active text-pill-active-fg'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            Stock Levels
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === 'history'
                ? 'bg-pill-active text-pill-active-fg'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            Movement Ledger
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Low-stock alert banner */}
      {alerts.length > 0 && (
        <div className="rounded-2xl border border-warning/30 bg-warning/10 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-warning">
            <AlertTriangle className="h-4 w-4" />
            <span>{alerts.length} active product(s) below minimum stock threshold</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {alerts.slice(0, 6).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => openMovementModal(a, 'ADD')}
                className="inline-flex items-center gap-2 rounded-xl border border-warning/30 bg-surface px-3 py-1.5 text-xs text-ink hover:border-warning"
              >
                <span className="font-mono text-[11px] text-ink-muted">{a.sku}</span>
                <span className="font-medium">{a.name}</span>
                <span className="text-danger font-semibold">
                  {a.stockQty}/{a.minStockLevel} {a.unit}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'levels' ? (
        <section className="saas-card p-5">
          {loading ? (
            <div className="py-12 text-center text-sm text-ink-secondary">Loading stock levels...</div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <Boxes className="mx-auto h-8 w-8 text-ink-muted" />
              <div className="mt-3 text-sm font-semibold text-ink">No active inventory items</div>
              <p className="mt-1 text-xs text-ink-secondary">
                Create products in the Products page first to record stock movements.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-4">SKU</th>
                    <th className="py-3 pr-4">Product</th>
                    <th className="py-3 pr-4 text-right">Current Stock</th>
                    <th className="py-3 pr-4 text-right">Min Threshold</th>
                    <th className="py-3 pr-4">Health</th>
                    <th className="py-3 text-right">Stock Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {products.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-muted/50">
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-ink">
                        {p.sku}
                      </td>
                      <td className="py-3.5 pr-4">
                        <div className="font-medium text-ink">{p.name}</div>
                        <div className="text-xs text-ink-muted">{p.category || 'Uncategorized'}</div>
                      </td>
                      <td className="py-3.5 pr-4 text-right font-semibold text-ink">
                        {p.stockQty} {p.unit}
                      </td>
                      <td className="py-3.5 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setThreshTarget(p);
                            setMinThreshold(String(p.minStockLevel));
                            setModalError(null);
                          }}
                          className="text-xs font-medium text-accent hover:underline"
                        >
                          {p.minStockLevel} {p.unit} (Edit)
                        </button>
                      </td>
                      <td className="py-3.5 pr-4">
                        {p.isLowStock ? (
                          <StatusBadge status="LOW_STOCK" label="Low Stock" />
                        ) : (
                          <StatusBadge status="ACTIVE" label="Healthy" />
                        )}
                      </td>
                      <td className="py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openMovementModal(p, 'ADD')}
                            className="saas-btn-secondary px-2.5 py-1 text-xs"
                          >
                            + Add
                          </button>
                          <button
                            type="button"
                            onClick={() => openMovementModal(p, 'REDUCE')}
                            className="saas-btn-secondary px-2.5 py-1 text-xs"
                          >
                            - Reduce
                          </button>
                          <button
                            type="button"
                            onClick={() => openMovementModal(p, 'ADJUST')}
                            className="saas-btn-secondary px-2.5 py-1 text-xs"
                          >
                            <ArrowUpDown className="h-3 w-3" />
                            Adjust
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="saas-card p-5 space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Filter movements by product"
              value={filterProductId}
              onChange={(e) => {
                setFilterProductId(e.target.value);
                setMovPage(1);
              }}
              className="saas-input"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter movements by type"
              value={filterType}
              onChange={(e) => {
                setFilterType(e.target.value as StockMovementType | '');
                setMovPage(1);
              }}
              className="saas-input"
            >
              <option value="">All Movement Types</option>
              <option value="INITIAL_STOCK">Initial Stock</option>
              <option value="STOCK_ADDITION">Stock Addition</option>
              <option value="STOCK_REDUCTION">Stock Reduction</option>
              <option value="MANUAL_ADJUSTMENT">Manual Adjustment</option>
              <option value="ORDER_DEDUCTION">Order Deduction</option>
              <option value="ORDER_CANCEL_RESTORE">Order Cancel Restore</option>
            </select>
          </div>

          {movements.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-secondary">
              No stock movements match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 pr-4">Timestamp</th>
                    <th className="py-3 pr-4">Product</th>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4 text-right">Delta</th>
                    <th className="py-3 pr-4 text-right">Balance After</th>
                    <th className="py-3 pr-4">Notes</th>
                    <th className="py-3">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 pr-4 text-xs text-ink-muted whitespace-nowrap">
                        {formatDateTime(m.createdAt)}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-ink">{m.product?.name}</div>
                        <div className="font-mono text-[11px] text-ink-muted">{m.product?.sku}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={m.movementType} />
                      </td>
                      <td
                        className={`py-3 pr-4 text-right font-semibold ${
                          m.quantity > 0 ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                      </td>
                      <td className="py-3 pr-4 text-right font-medium text-ink">
                        {m.balanceAfter}
                      </td>
                      <td className="py-3 pr-4 text-xs text-ink-secondary max-w-xs truncate">
                        {m.notes || m.referenceType}
                      </td>
                      <td className="py-3 text-xs text-ink-secondary">{m.createdBy.fullName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <PaginationControls pagination={movPagination} onPageChange={setMovPage} />
        </section>
      )}

      {/* Stock Movement Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setAdjustTarget(null)} />
          <div className="relative z-10 w-full max-w-md saas-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-semibold text-ink">Record Stock Movement</h3>
                <p className="text-xs text-ink-secondary">
                  {adjustTarget.name} ({adjustTarget.sku}) · Current: {adjustTarget.stockQty}{' '}
                  {adjustTarget.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
                {modalError}
              </div>
            )}

            <form onSubmit={handleRecordMovement} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Movement Type
                </label>
                <select
                  value={action}
                  onChange={(e) => setAction(e.target.value as 'ADD' | 'REDUCE' | 'ADJUST')}
                  className="saas-input"
                >
                  <option value="ADD">Stock Addition (+)</option>
                  <option value="REDUCE">Stock Reduction (-)</option>
                  <option value="ADJUST">Manual Adjustment (+ or - delta)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  {action === 'ADJUST' ? 'Signed Quantity Delta (e.g. +5 or -3)' : 'Quantity'}
                </label>
                <input
                  type="number"
                  step="1"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="saas-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Reason / Reference Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Supplier restock, damaged goods writeoff, audit recount..."
                  className="saas-input"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="saas-btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="saas-btn-primary">
                  {submitting ? 'Recording...' : 'Save Movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Threshold Modal */}
      {threshTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setThreshTarget(null)} />
          <div className="relative z-10 w-full max-w-sm saas-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-ink">
              Minimum Threshold — {threshTarget.sku}
            </h3>
            {modalError && (
              <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
                {modalError}
              </div>
            )}
            <form onSubmit={handleSaveThreshold} className="space-y-4">
              <input
                type="number"
                min="0"
                step="1"
                required
                value={minThreshold}
                onChange={(e) => setMinThreshold(e.target.value)}
                className="saas-input"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setThreshTarget(null)}
                  className="saas-btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="saas-btn-primary">
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
