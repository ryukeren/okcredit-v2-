import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BarChart3 } from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { ApiClientError, reportsApi } from '../services/api';
import type { AnalyticsOverviewPayload, PaymentSummaryRecord } from '../types/financial';
import type { PaginationMeta, PaymentMethod } from '../types/wholesale';
import { formatCurrency, formatDateTime } from '../utils/format';

type ReportTab = 'sales' | 'collections' | 'products' | 'topCustomers';

export function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('sales');
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [salesReport, setSalesReport] = useState<{
    summary: {
      totalSalesValue: number;
      amountCollected: number;
      rangeOrdersDue: number;
      numberOfOrders: number;
      averageOrderValue: number;
      collectionRate: number;
    };
    buckets: AnalyticsOverviewPayload['trends'];
    orderPaymentBreakdown: AnalyticsOverviewPayload['orderPaymentBreakdown'];
  } | null>(null);

  const [collectionsReport, setCollectionsReport] = useState<{
    summary: {
      grossCollected: number;
      refundedAmount: number;
      netCollected: number;
      unallocatedCustomerCredit: number;
      numberOfPayments: number;
      collectionRate: number;
    };
    methodBreakdown: AnalyticsOverviewPayload['paymentMethodDistribution'];
    payments: PaymentSummaryRecord[];
    pagination: PaginationMeta;
  } | null>(null);

  const [productRows, setProductRows] = useState<
    Array<{
      productId: string;
      sku: string;
      name: string;
      unit: string;
      orderCount: number;
      unitsSold: number;
      salesValue: number;
      estimatedCost: number;
      grossMargin: number;
    }>
  >([]);
  const [productPagination, setProductPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [topCustRows, setTopCustRows] = useState<
    Array<{
      customerId: string;
      businessName: string;
      phone: string | null;
      orderCount: number;
      salesValue: number;
      allocatedCollected: number;
      rangeOrdersDue: number;
      currentOutstanding: number;
      unallocatedCredit: number;
    }>
  >([]);
  const [custPagination, setCustPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const loadTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'sales') {
        const res = await reportsApi.sales({
          granularity,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        });
        setSalesReport(res.report);
      } else if (tab === 'collections') {
        const res = await reportsApi.collections({
          paymentMethod: paymentMethod || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page,
          limit: 15,
        });
        setCollectionsReport(res);
      } else if (tab === 'products') {
        const res = await reportsApi.products({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page,
          limit: 15,
        });
        setProductRows(res.products);
        setProductPagination(res.pagination);
      } else {
        const res = await reportsApi.topCustomers({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page,
          limit: 15,
        });
        setTopCustRows(res.customers);
        setCustPagination(res.pagination);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate financial report.');
    } finally {
      setLoading(false);
    }
  }, [tab, granularity, dateFrom, dateTo, paymentMethod, page]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  return (
    <div className="space-y-6">
      <section className="saas-card p-6 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-accent" />
              <h2 className="text-lg font-semibold text-ink">Owner Financial Reports</h2>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Distinct tracking of Order Sales Value, Cash Actually Collected, Outstanding Receivables, and Product Margins.
            </p>
          </div>
          <Link to="/outstanding" className="saas-btn-secondary text-xs">
            View Customer-Wise Receivables
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          {(
            [
              ['sales', 'Sales & Order Status'],
              ['collections', 'Collections & Methods'],
              ['products', 'Sales by Product'],
              ['topCustomers', 'Top Customers'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setPage(1);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                tab === id
                  ? 'bg-pill-active text-pill-active-fg shadow-sm'
                  : 'border border-border bg-surface-muted text-ink-secondary hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">From Date</label>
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
            <label className="block text-[11px] font-medium text-ink-muted mb-1">To Date</label>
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

          {tab === 'sales' && (
            <div>
              <label className="block text-[11px] font-medium text-ink-muted mb-1">
                Sales Period Breakdown
              </label>
              <select
                value={granularity}
                onChange={(e) =>
                  setGranularity(e.target.value as 'daily' | 'weekly' | 'monthly')
                }
                className="saas-input"
              >
                <option value="daily">Daily Sales</option>
                <option value="weekly">Weekly Sales</option>
                <option value="monthly">Monthly Sales</option>
              </select>
            </div>
          )}

          {tab === 'collections' && (
            <div>
              <label className="block text-[11px] font-medium text-ink-muted mb-1">
                Filter Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  setPaymentMethod(e.target.value as PaymentMethod | '');
                  setPage(1);
                }}
                className="saas-input"
              >
                <option value="">All Methods</option>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="saas-card p-10 text-center text-sm text-ink-muted">Calculating report...</div>
      ) : tab === 'sales' && salesReport ? (
        <div className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Order Sales Value (Invoiced)</div>
              <div className="mt-1 text-xl font-bold text-ink">
                {formatCurrency(salesReport.summary.totalSalesValue)}
              </div>
              <div className="mt-1 text-[11px] text-ink-secondary">
                {salesReport.summary.numberOfOrders} active order(s)
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Cash Actually Collected</div>
              <div className="mt-1 text-xl font-bold text-success">
                {formatCurrency(salesReport.summary.amountCollected)}
              </div>
              <div className="mt-1 text-[11px] text-ink-secondary">
                Collection Rate: {salesReport.summary.collectionRate}%
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Unpaid Order Balance (Period)</div>
              <div className="mt-1 text-xl font-bold text-danger">
                {formatCurrency(salesReport.summary.rangeOrdersDue)}
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Average Order Value</div>
              <div className="mt-1 text-xl font-bold text-ink">
                {formatCurrency(salesReport.summary.averageOrderValue)}
              </div>
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="saas-card p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">
                {granularity.charAt(0).toUpperCase() + granularity.slice(1)} Sales vs Collections
              </h3>
              {salesReport.buckets.length === 0 ? (
                <p className="text-xs text-ink-muted py-6 text-center">No sales buckets in range.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                        <th className="py-2 pr-3">Period</th>
                        <th className="py-2 pr-3 text-right">Orders</th>
                        <th className="py-2 pr-3 text-right">Sales Value</th>
                        <th className="py-2 text-right">Cash Collected</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {salesReport.buckets.map((b) => (
                        <tr key={b.bucketDate}>
                          <td className="py-2.5 pr-3 font-mono text-ink">{b.label}</td>
                          <td className="py-2.5 pr-3 text-right text-ink-secondary">{b.orderCount}</td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-ink">
                            {formatCurrency(b.salesValue)}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-success">
                            {formatCurrency(b.collectedAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="saas-card p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">Order Payment-Status Breakdown</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">Orders</th>
                      <th className="py-2 pr-3 text-right">Order Value</th>
                      <th className="py-2 pr-3 text-right">Allocated Paid</th>
                      <th className="py-2 text-right">Remaining Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {salesReport.orderPaymentBreakdown.map((row) => (
                      <tr key={row.paymentStatus}>
                        <td className="py-3 pr-3">
                          <StatusBadge status={row.paymentStatus} />
                        </td>
                        <td className="py-3 pr-3 text-right font-medium text-ink">{row.orderCount}</td>
                        <td className="py-3 pr-3 text-right text-ink">{formatCurrency(row.totalValue)}</td>
                        <td className="py-3 pr-3 text-right text-success">
                          {formatCurrency(row.paidAmount)}
                        </td>
                        <td className="py-3 text-right text-danger">{formatCurrency(row.dueAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      ) : tab === 'collections' && collectionsReport ? (
        <div className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Gross Receipts</div>
              <div className="mt-1 text-xl font-bold text-ink">
                {formatCurrency(collectionsReport.summary.grossCollected)}
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Refunds Issued</div>
              <div className="mt-1 text-xl font-bold text-danger">
                {formatCurrency(collectionsReport.summary.refundedAmount)}
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Net Cash Collected</div>
              <div className="mt-1 text-xl font-bold text-success">
                {formatCurrency(collectionsReport.summary.netCollected)}
              </div>
            </div>
            <div className="saas-card p-5">
              <div className="text-xs text-ink-muted">Unallocated / Advance Pool</div>
              <div className="mt-1 text-xl font-bold text-accent">
                {formatCurrency(collectionsReport.summary.unallocatedCustomerCredit)}
              </div>
            </div>
          </section>

          <section className="saas-card p-6">
            <h3 className="text-sm font-semibold text-ink mb-4">Payment Method Breakdown</h3>
            {collectionsReport.methodBreakdown.length === 0 ? (
              <p className="text-xs text-ink-muted py-4 text-center">No collections in range.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                      <th className="py-2 pr-3">Payment Method</th>
                      <th className="py-2 pr-3 text-right">Receipts</th>
                      <th className="py-2 pr-3 text-right">Gross Amount</th>
                      <th className="py-2 pr-3 text-right">Refunded</th>
                      <th className="py-2 text-right">Net Collected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {collectionsReport.methodBreakdown.map((m) => (
                      <tr key={m.method}>
                        <td className="py-3 pr-3 font-medium text-ink">
                          {m.method.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 pr-3 text-right">{m.count}</td>
                        <td className="py-3 pr-3 text-right">{formatCurrency(m.grossAmount)}</td>
                        <td className="py-3 pr-3 text-right text-danger">
                          {formatCurrency(m.refundedAmount)}
                        </td>
                        <td className="py-3 text-right font-bold text-success">
                          {formatCurrency(m.netAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="saas-card p-6">
            <h3 className="text-sm font-semibold text-ink mb-4">Collection Receipts</h3>
            {collectionsReport.payments.length === 0 ? (
              <p className="text-xs text-ink-muted py-6 text-center">No payment receipts found.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                        <th className="py-2 pr-3">Receipt #</th>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Method</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {collectionsReport.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-ink">
                            <Link to={`/payments/${p.id}`} className="hover:underline">
                              {p.paymentNumber}
                            </Link>
                          </td>
                          <td className="py-2.5 pr-3 text-ink-secondary">{formatDateTime(p.paymentDate)}</td>
                          <td className="py-2.5 pr-3 text-ink">{p.customer.businessName}</td>
                          <td className="py-2.5 pr-3">{p.paymentMethod.replace(/_/g, ' ')}</td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-success">
                            {formatCurrency(p.amount)}
                          </td>
                          <td className="py-2.5 text-right">
                            <StatusBadge status={p.allocationStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={collectionsReport.pagination}
                  onPageChange={setPage}
                />
              </>
            )}
          </section>
        </div>
      ) : tab === 'products' ? (
        <section className="saas-card p-6">
          <h3 className="text-sm font-semibold text-ink mb-4">Sales by Product</h3>
          {productRows.length === 0 ? (
            <p className="text-xs text-ink-muted py-8 text-center">No product sales found in range.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                      <th className="py-2 pr-3">SKU</th>
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">Orders</th>
                      <th className="py-2 pr-3 text-right">Units Sold</th>
                      <th className="py-2 pr-3 text-right">Order Sales Value</th>
                      <th className="py-2 pr-3 text-right">Est. Cost</th>
                      <th className="py-2 text-right">Est. Gross Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {productRows.map((p) => (
                      <tr key={p.productId}>
                        <td className="py-3 pr-3 font-mono text-ink-muted">{p.sku}</td>
                        <td className="py-3 pr-3 font-medium text-ink">{p.name}</td>
                        <td className="py-3 pr-3 text-right">{p.orderCount}</td>
                        <td className="py-3 pr-3 text-right font-semibold text-ink">
                          {p.unitsSold} {p.unit}
                        </td>
                        <td className="py-3 pr-3 text-right font-semibold text-ink">
                          {formatCurrency(p.salesValue)}
                        </td>
                        <td className="py-3 pr-3 text-right text-ink-secondary">
                          {formatCurrency(p.estimatedCost)}
                        </td>
                        <td className="py-3 text-right font-semibold text-success">
                          {formatCurrency(p.grossMargin)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationControls pagination={productPagination} onPageChange={setPage} />
            </>
          )}
        </section>
      ) : (
        <section className="saas-card p-6">
          <h3 className="text-sm font-semibold text-ink mb-4">Top Customers by Order Volume</h3>
          {topCustRows.length === 0 ? (
            <p className="text-xs text-ink-muted py-8 text-center">No customer sales found in range.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-ink-muted">
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3 text-right">Orders</th>
                      <th className="py-2 pr-3 text-right">Sales Value</th>
                      <th className="py-2 pr-3 text-right">Allocated Paid</th>
                      <th className="py-2 pr-3 text-right">Current Outstanding</th>
                      <th className="py-2 text-right">Statement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {topCustRows.map((c) => (
                      <tr key={c.customerId}>
                        <td className="py-3 pr-3 font-medium text-ink">{c.businessName}</td>
                        <td className="py-3 pr-3 text-right">{c.orderCount}</td>
                        <td className="py-3 pr-3 text-right font-semibold text-ink">
                          {formatCurrency(c.salesValue)}
                        </td>
                        <td className="py-3 pr-3 text-right text-success">
                          {formatCurrency(c.allocatedCollected)}
                        </td>
                        <td className="py-3 pr-3 text-right font-bold text-danger">
                          {formatCurrency(c.currentOutstanding)}
                        </td>
                        <td className="py-3 text-right">
                          <Link
                            to={`/customers/${c.customerId}/statement`}
                            className="text-accent font-medium hover:underline"
                          >
                            Statement
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationControls pagination={custPagination} onPageChange={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
