import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  CreditCard,
  Eye,
  FileText,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ApiClientError, customerApi } from '../services/api';
import type { CustomerDetail, CustomerRecord, PaginationMeta } from '../types/wholesale';
import { formatCurrency, formatDate } from '../utils/format';

interface CustomerFormState {
  businessName: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  creditLimit: string;
  openingBalance: string;
}

const EMPTY_FORM: CustomerFormState = {
  businessName: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
  creditLimit: '0',
  openingBalance: '0',
};

export function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<'businessName' | 'creditLimit' | 'createdAt'>('businessName');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [detailCustomer, setDetailCustomer] = useState<CustomerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CustomerRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await customerApi.list({
        search: debouncedSearch.trim() || undefined,
        status: statusFilter,
        sortBy,
        sortDir,
        page,
        limit: 10,
      });
      setCustomers(res.customers);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, sortBy, sortDir, page]);

  useEffect(() => {
    void fetchCustomers();
  }, [fetchCustomers]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (c: CustomerRecord) => {
    setEditingCustomer(c);
    setForm({
      businessName: c.businessName,
      contactPerson: c.contactPerson ?? '',
      phone: c.phone ?? '',
      email: c.email ?? '',
      address: c.address ?? '',
      city: c.city ?? '',
      state: c.state ?? '',
      postalCode: c.postalCode ?? '',
      creditLimit: String(c.creditLimit),
      openingBalance: String(c.openingBalance),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openDetailModal = async (c: CustomerRecord) => {
    setLoadingDetail(true);
    setDetailCustomer(null);
    setError(null);
    try {
      const res = await customerApi.detail(c.id);
      setDetailCustomer(res.customer);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load customer details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (form.businessName.trim().length < 2) {
      setFormError('Business name must be at least 2 characters.');
      return;
    }

    const creditLimit = Number(form.creditLimit);
    const openingBalance = Number(form.openingBalance);
    if (Number.isNaN(creditLimit) || creditLimit < 0 || Number.isNaN(openingBalance) || openingBalance < 0) {
      setFormError('Credit limit and opening balance must be 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        businessName: form.businessName.trim(),
        contactPerson: form.contactPerson.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        city: form.city.trim() || undefined,
        state: form.state.trim() || undefined,
        postalCode: form.postalCode.trim() || undefined,
        creditLimit,
        openingBalance,
      };
      if (editingCustomer) {
        await customerApi.update(editingCustomer.id, payload);
      } else {
        await customerApi.create(payload);
      }
      setModalOpen(false);
      await fetchCustomers();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (c: CustomerRecord) => {
    setError(null);
    try {
      await customerApi.updateStatus(c.id, !c.isActive);
      await fetchCustomers();
      if (detailCustomer?.id === c.id) {
        await openDetailModal(c);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update customer status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await customerApi.remove(deleteTarget.id);
      setDeleteTarget(null);
      if (detailCustomer?.id === deleteTarget.id) setDetailCustomer(null);
      await fetchCustomers();
    } catch (err) {
      setDeleteTarget(null);
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete customer.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Customers</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage retailer accounts, approved credit limits, and current credit exposure.
          </p>
        </div>
        <button type="button" onClick={openAddModal} className="saas-btn-primary">
          <Plus className="h-4 w-4" />
          <span>Add Customer</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Search, Filter & Sort Controls */}
      <section className="saas-card p-5 space-y-5">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search business, contact, phone, or city..."
              className="saas-input pl-10"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Archived / Inactive</option>
          </select>

          <select
            aria-label="Sort customers"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':') as [
                'businessName' | 'creditLimit' | 'createdAt',
                'asc' | 'desc',
              ];
              setSortBy(field);
              setSortDir(dir);
              setPage(1);
            }}
            className="saas-input"
          >
            <option value="businessName:asc">Name (A → Z)</option>
            <option value="businessName:desc">Name (Z → A)</option>
            <option value="creditLimit:desc">Credit Limit (High → Low)</option>
            <option value="createdAt:desc">Newest Registered</option>
          </select>
        </div>

        {/* Table */}
        {loading ? (
          <div className="py-12 text-center text-sm text-ink-secondary">Loading customers...</div>
        ) : customers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-ink-muted" />
            <div className="mt-3 text-sm font-semibold text-ink">No customers found</div>
            <p className="mt-1 text-xs text-ink-secondary">
              Add your first wholesale retailer to configure credit limits and start taking orders.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 pr-4">Business</th>
                  <th className="py-3 pr-4">Contact</th>
                  <th className="py-3 pr-4">Phone</th>
                  <th className="py-3 pr-4 text-right">Credit Limit</th>
                  <th className="py-3 pr-4 text-right">Outstanding</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Registered</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-muted/50 transition-colors">
                    <td className="py-3.5 pr-4">
                      <div className="font-medium text-ink">{c.businessName}</div>
                      {c.city && <div className="text-xs text-ink-muted">{c.city}</div>}
                    </td>
                    <td className="py-3.5 pr-4 text-ink-secondary">{c.contactPerson || '—'}</td>
                    <td className="py-3.5 pr-4 text-ink-secondary">{c.phone || '—'}</td>
                    <td className="py-3.5 pr-4 text-right font-medium text-ink">
                      {formatCurrency(c.creditLimit)}
                    </td>
                    <td className="py-3.5 pr-4 text-right">
                      <span
                        className={`font-semibold ${
                          c.creditLimit > 0 && c.outstandingBalance >= c.creditLimit * 0.9
                            ? 'text-danger'
                            : 'text-ink'
                        }`}
                      >
                        {formatCurrency(c.outstandingBalance)}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4">
                      <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-ink-muted">
                      {formatDate(c.createdAt)}
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDetailModal(c)}
                          title="View Details"
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          title="Edit Customer"
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(c)}
                          title={c.isActive ? 'Deactivate' : 'Activate'}
                          className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Delete Customer"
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

      {/* Customer Detail Drawer / Modal */}
      {(loadingDetail || detailCustomer) && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              setDetailCustomer(null);
              setLoadingDetail(false);
            }}
          />
          <div className="relative z-10 h-full w-full max-w-2xl overflow-y-auto bg-surface border-l border-border p-6 space-y-6">
            {loadingDetail ? (
              <div className="py-12 text-center text-sm text-ink-secondary">
                Loading customer dossier...
              </div>
            ) : detailCustomer ? (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-lg font-bold text-ink">{detailCustomer.businessName}</h3>
                      <StatusBadge status={detailCustomer.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Registered {formatDate(detailCustomer.createdAt)} ·{' '}
                      {detailCustomer.contactPerson || 'No primary contact'} ·{' '}
                      {detailCustomer.phone || 'No phone'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailCustomer(null)}
                    className="rounded-lg border border-border bg-surface-muted p-1.5 text-ink-secondary hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Credit Summary */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">
                      Credit Limit
                    </div>
                    <div className="mt-1.5 text-base font-bold text-ink">
                      {formatCurrency(detailCustomer.creditLimit)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">
                      Outstanding Balance
                    </div>
                    <div className="mt-1.5 text-base font-bold text-ink">
                      {formatCurrency(detailCustomer.outstandingBalance)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface-muted p-4">
                    <div className="text-[11px] font-medium uppercase text-ink-muted">
                      Available Credit
                    </div>
                    <div className="mt-1.5 text-base font-bold text-success">
                      {formatCurrency(detailCustomer.availableCredit)}
                    </div>
                  </div>
                </div>

                {/* Address & Contact Info */}
                <div className="rounded-2xl border border-border p-4 text-xs space-y-1.5">
                  <div className="font-semibold text-ink">Business Address & Ledger Hook</div>
                  <div className="text-ink-secondary">
                    {[
                      detailCustomer.address,
                      detailCustomer.city,
                      detailCustomer.state,
                      detailCustomer.postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'No address recorded.'}
                  </div>
                  <div className="pt-2 border-t border-border text-ink-muted">
                    Opening Balance: {formatCurrency(detailCustomer.ledgerStructure.openingBalance)} ·
                    Active Unpaid Orders: {formatCurrency(detailCustomer.ledgerStructure.activeOrdersDue)} ·{' '}
                    Unallocated Credit: {formatCurrency(detailCustomer.ledgerStructure.unallocatedCredit ?? 0)} ·{' '}
                    {detailCustomer.ledgerStructure.note}
                  </div>
                  <div className="pt-2 flex flex-wrap gap-2">
                    <Link
                      to={`/customers/${detailCustomer.id}/statement`}
                      onClick={() => setDetailCustomer(null)}
                      className="saas-btn-secondary py-1.5 px-3 text-xs"
                    >
                      <FileText className="h-3.5 w-3.5" /> Statement
                    </Link>
                    <Link
                      to={`/customers/${detailCustomer.id}/ledger`}
                      onClick={() => setDetailCustomer(null)}
                      className="saas-btn-secondary py-1.5 px-3 text-xs"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> Full Ledger
                    </Link>
                    <Link
                      to={`/payments/new?customerId=${detailCustomer.id}`}
                      onClick={() => setDetailCustomer(null)}
                      className="saas-btn-primary py-1.5 px-3 text-xs"
                    >
                      <CreditCard className="h-3.5 w-3.5" /> Record Payment
                    </Link>
                  </div>
                </div>

                {/* Order & Delivery History */}
                <div>
                  <h4 className="text-sm font-semibold text-ink mb-3">
                    Order & Delivery History ({detailCustomer.orders.length})
                  </h4>
                  {detailCustomer.orders.length === 0 ? (
                    <p className="text-xs text-ink-secondary">No orders placed by this customer yet.</p>
                  ) : (
                    <div className="divide-y divide-border rounded-2xl border border-border">
                      {detailCustomer.orders.map((o) => (
                        <div key={o.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-ink">
                              {o.orderNumber} · {formatCurrency(o.totalAmount)}
                            </div>
                            <div className="text-ink-muted mt-0.5">
                              {formatDate(o.createdAt)}
                              {o.delivery && ` · Delivery ${o.delivery.deliveryNumber}`}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={o.status} />
                            {o.delivery && <StatusBadge status={o.delivery.deliveryStatus} />}
                          </div>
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
          <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto saas-card p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-semibold text-ink">
                {editingCustomer ? 'Edit Customer' : 'Add New Customer'}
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
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Business Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.businessName}
                    onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                    className="saas-input"
                    placeholder="Mahalaxmi Kirana Mart"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={form.contactPerson}
                    onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                    className="saas-input"
                    placeholder="Suresh Gupta"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">Phone</label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="saas-input"
                    placeholder="9876543210"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="saas-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="saas-input"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="saas-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">State</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="saas-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Postal Code
                  </label>
                  <input
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    className="saas-input"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Credit Limit (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.creditLimit}
                    onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                    className="saas-input"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Setting ₹0 blocks new credit orders until a limit is approved.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Opening Balance (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={Boolean(editingCustomer && editingCustomer.openingBalance > 0)}
                    value={form.openingBalance}
                    onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                    className="saas-input disabled:opacity-60"
                  />
                  {editingCustomer && (
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Protected by immutable ledger; use Ledger Adjustment if modifying after transactions begin.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="saas-btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="saas-btn-primary">
                  {saving ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Create Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Customer"
        description={`Delete "${deleteTarget?.businessName}" permanently? Customers with historical orders cannot be deleted and must be deactivated instead.`}
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
