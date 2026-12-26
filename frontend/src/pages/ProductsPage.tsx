import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  Pencil,
  Plus,
  Power,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ApiClientError, productApi } from '../services/api';
import type { PaginationMeta, ProductDetail, ProductRecord } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

const UNITS = [
  'pcs',
  'kg',
  'g',
  'L',
  'mL',
  'bag',
  'box',
  'pkg',
  'btl',
  'loaf',
  'carton',
  'dozen',
  'pack',
  'quintal',
  'ton',
];

interface ProductFormState {
  sku: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  sellingPrice: string;
  costPrice: string;
  initialStock: string;
  minStockLevel: string;
}

const EMPTY_FORM: ProductFormState = {
  sku: '',
  name: '',
  description: '',
  category: '',
  unit: 'pcs',
  sellingPrice: '0',
  costPrice: '0',
  initialStock: '0',
  minStockLevel: '10',
};

export function ProductsPage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRecord | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ProductRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await productApi.list({
        search: debouncedSearch.trim() || undefined,
        category: categoryFilter,
        status: statusFilter,
        lowStockOnly,
        page,
        limit: 12,
      });
      setProducts(res.products);
      setCategories(res.categories);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, categoryFilter, statusFilter, lowStockOnly, page]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: ProductRecord) => {
    setEditing(p);
    setForm({
      sku: p.sku,
      name: p.name,
      description: p.description ?? '',
      category: p.category ?? '',
      unit: p.unit,
      sellingPrice: String(p.sellingPrice),
      costPrice: String(p.costPrice),
      initialStock: String(p.stockQty),
      minStockLevel: String(p.minStockLevel),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openDetail = async (p: ProductRecord) => {
    setLoadingDetail(true);
    setDetail(null);
    try {
      const res = await productApi.detail(p.id);
      setDetail(res.product);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load product details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const sellingPrice = Number(form.sellingPrice);
    const costPrice = Number(form.costPrice);
    const initialStock = Number(form.initialStock);
    const minStockLevel = Number(form.minStockLevel);

    if (!form.sku.trim() || !form.name.trim()) {
      setFormError('SKU and product name are required.');
      return;
    }
    if (sellingPrice < 0 || costPrice < 0) {
      setFormError('Prices cannot be negative.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await productApi.update(editing.id, {
          sku: form.sku.trim(),
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          category: form.category.trim() || undefined,
          unit: form.unit,
          sellingPrice,
          costPrice,
          minStockLevel,
        });
      } else {
        await productApi.create({
          sku: form.sku.trim(),
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          category: form.category.trim() || undefined,
          unit: form.unit,
          sellingPrice,
          costPrice,
          initialStock,
          minStockLevel,
        });
      }
      setModalOpen(false);
      await fetchProducts();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (p: ProductRecord) => {
    setError(null);
    try {
      await productApi.updateStatus(p.id, !p.isActive);
      await fetchProducts();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update product status.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await productApi.remove(deleteTarget.id);
      setDeleteTarget(null);
      await fetchProducts();
    } catch (err) {
      setDeleteTarget(null);
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete product.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Products</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage SKUs, wholesale sell/cost pricing, units, and catalog status.
          </p>
        </div>
        <button type="button" onClick={openAdd} className="saas-btn-primary">
          <Plus className="h-4 w-4" />
          <span>Add Product</span>
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <section className="saas-card p-5 space-y-5">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search SKU, product name, or category..."
              className="saas-input pl-10"
            />
          </div>

          <select
            aria-label="Category filter"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Product status filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Archived</option>
          </select>

          <label className="flex items-center gap-2 rounded-xl border border-border bg-surface-muted px-3.5 py-2 text-xs font-medium text-ink-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => {
                setLowStockOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded border-border text-accent"
            />
            Low Stock Only
          </label>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-ink-secondary">Loading products...</div>
        ) : products.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-10 text-center">
            <Tag className="mx-auto h-8 w-8 text-ink-muted" />
            <div className="mt-3 text-sm font-semibold text-ink">No products found</div>
            <p className="mt-1 text-xs text-ink-secondary">
              Add products with unique SKUs to build your wholesale catalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 pr-4">SKU</th>
                  <th className="py-3 pr-4">Product</th>
                  <th className="py-3 pr-4">Category</th>
                  <th className="py-3 pr-4 text-right">Sell Price</th>
                  <th className="py-3 pr-4 text-right">Cost Price</th>
                  <th className="py-3 pr-4 text-right">Stock</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-muted/50 transition-colors">
                    <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-ink">{p.sku}</td>
                    <td className="py-3.5 pr-4">
                      <div className="font-medium text-ink">{p.name}</div>
                      <div className="text-xs text-ink-muted">Unit: {p.unit}</div>
                    </td>
                    <td className="py-3.5 pr-4 text-ink-secondary">{p.category || '—'}</td>
                    <td className="py-3.5 pr-4 text-right font-medium text-ink">
                      {formatCurrency(p.sellingPrice)}
                    </td>
                    <td className="py-3.5 pr-4 text-right text-ink-secondary">
                      {formatCurrency(p.costPrice)}
                    </td>
                    <td className="py-3.5 pr-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-semibold text-ink">
                          {p.stockQty} {p.unit}
                        </span>
                        {p.isLowStock && <StatusBadge status="LOW_STOCK" label="Low" />}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <StatusBadge status={p.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDetail(p)}
                          title="View Details"
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          title="Edit Product"
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(p)}
                          title={p.isActive ? 'Archive' : 'Activate'}
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          title="Delete Product"
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-danger hover:border-danger/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationControls pagination={pagination} onPageChange={setPage} />
      </section>

      {/* Product Detail Drawer */}
      {(loadingDetail || detail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              setDetail(null);
              setLoadingDetail(false);
            }}
          />
          <div className="relative z-10 h-full w-full max-w-xl overflow-y-auto bg-surface border-l border-border p-6 space-y-6">
            {loadingDetail ? (
              <div className="py-12 text-center text-sm text-ink-secondary">Loading product...</div>
            ) : detail ? (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-ink-muted">{detail.sku}</span>
                      <StatusBadge status={detail.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-ink">{detail.name}</h3>
                    {detail.description && (
                      <p className="mt-1 text-xs text-ink-secondary">{detail.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetail(null)}
                    className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 grid-cols-3">
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">Sell Price</div>
                    <div className="mt-1 text-base font-bold text-ink">
                      {formatCurrency(detail.sellingPrice)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">Cost Price</div>
                    <div className="mt-1 text-base font-bold text-ink">
                      {formatCurrency(detail.costPrice)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">Current Stock</div>
                    <div className="mt-1 text-base font-bold text-ink">
                      {detail.stockQty} {detail.unit}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-ink mb-3">
                    Recent Stock Movements ({detail.recentMovements.length})
                  </h4>
                  {detail.recentMovements.length === 0 ? (
                    <p className="text-xs text-ink-secondary">No stock movements recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-border rounded-2xl border border-border">
                      {detail.recentMovements.map((m) => (
                        <div key={m.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="flex items-center gap-2">
                              <StatusBadge status={m.movementType} />
                              <span className="font-semibold text-ink">
                                {m.quantity > 0 ? `+${m.quantity}` : m.quantity} {detail.unit}
                              </span>
                              <span className="text-ink-muted">→ bal: {m.balanceAfter}</span>
                            </div>
                            <div className="text-ink-muted mt-1">
                              {formatDateTime(m.createdAt)} · {m.notes || m.referenceType}
                            </div>
                          </div>
                          <span className="text-ink-secondary shrink-0">{m.createdBy.fullName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto saas-card p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-semibold text-ink">
                {editing ? 'Edit Product' : 'Add Product'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">SKU *</label>
                  <input
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="saas-input font-mono"
                    placeholder="RICE-25KG"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">Unit *</label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="saas-input"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="saas-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="saas-input"
                    placeholder="Grains"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="saas-input"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Selling Price (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
                    className="saas-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Cost Price (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                    className="saas-input"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {!editing && (
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary mb-1">
                      Initial Opening Stock
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.initialStock}
                      onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
                      className="saas-input"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Low-Stock Alert Threshold
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.minStockLevel}
                    onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })}
                    className="saas-input"
                  />
                </div>
              </div>

              {editing && (
                <p className="text-[11px] text-ink-muted">
                  Stock quantity is audited and must be updated via the Inventory module.
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="saas-btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="saas-btn-primary">
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Product"
        description={`Delete "${deleteTarget?.name}" (${deleteTarget?.sku}) permanently? Products used in existing orders cannot be deleted and should be archived instead.`}
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
