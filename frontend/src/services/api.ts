import type {
  AuthSessionPayload,
  AuthUser,
  HealthData,
  InvitationPreview,
  InvitationRecord,
} from '../types/auth';
import type {
  CustomerDetail,
  CustomerRecord,
  DeliveryRecord,
  DeliveryStatus,
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PaginationMeta,
  PaymentMethod,
  ProductDetail,
  ProductRecord,
  StockMovementRecord,
  StockMovementType,
} from '../types/wholesale';
import type {
  AnalyticsOverviewPayload,
  AuditLogRecord,
  CustomerOutstandingRow,
  CustomerStatementPayload,
  LedgerEntryRecord,
  LedgerEntryType,
  PaymentDetailRecord,
  PaymentSummaryRecord,
  ReconciliationReportPayload,
} from '../types/financial';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

let inMemoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  inMemoryCsrfToken = token;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && inMemoryCsrfToken) {
    headers.set('x-csrf-token', inMemoryCsrfToken);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.success) {
    const code = payload?.error?.code || 'REQUEST_FAILED';
    const message = payload?.error?.message || `Request failed with status ${response.status}`;
    throw new ApiClientError(response.status, code, message, payload?.error?.details);
  }

  return payload.data as T;
}

export const authApi = {
  registerOwner: async (body: {
    fullName: string;
    businessName: string;
    username: string;
    email?: string;
    phone?: string;
    password: string;
    confirmPassword: string;
  }) => {
    const data = await requestJson<AuthSessionPayload>('/auth/register-owner', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setCsrfToken(data.csrfToken);
    return data;
  },

  login: async (body: { identifier: string; password: string }) => {
    const data = await requestJson<AuthSessionPayload>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setCsrfToken(data.csrfToken);
    return data;
  },

  logout: async () => {
    const data = await requestJson<{ message: string }>('/auth/logout', {
      method: 'POST',
    });
    setCsrfToken(null);
    return data;
  },

  me: async () => {
    const data = await requestJson<AuthSessionPayload>('/auth/me');
    setCsrfToken(data.csrfToken);
    return data;
  },
};

export const invitationApi = {
  list: () => requestJson<{ invitations: InvitationRecord[] }>('/invitations'),

  create: (body: {
    inviteeName: string;
    inviteeEmail?: string;
    inviteePhone?: string;
    staffTitle: string;
    expiresInHours?: number;
  }) =>
    requestJson<{ invitation: InvitationRecord; inviteToken: string }>('/invitations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  revoke: (id: string) =>
    requestJson<{ message: string }>(`/invitations/${id}/revoke`, {
      method: 'POST',
    }),

  verify: (token: string) =>
    requestJson<InvitationPreview>(`/invitations/verify/${encodeURIComponent(token)}`),

  accept: async (body: {
    token: string;
    fullName?: string;
    username: string;
    email?: string;
    phone?: string;
    password: string;
    confirmPassword: string;
  }) => {
    const data = await requestJson<AuthSessionPayload>('/invitations/accept', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setCsrfToken(data.csrfToken);
    return data;
  },
};

export const staffApi = {
  list: () => requestJson<{ members: AuthUser[] }>('/staff'),

  updateStatus: (id: string, isActive: boolean) =>
    requestJson<{ member: AuthUser }>(`/staff/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
};

export const customerApi = {
  list: (params: {
    search?: string;
    status?: 'all' | 'active' | 'inactive';
    sortBy?: 'businessName' | 'creditLimit' | 'createdAt';
    sortDir?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  } = {}) =>
    requestJson<{ customers: CustomerRecord[]; pagination: PaginationMeta }>(
      `/customers${buildQuery(params)}`
    ),

  detail: (id: string) => requestJson<{ customer: CustomerDetail }>(`/customers/${id}`),

  create: (body: {
    businessName: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    creditLimit: number;
    openingBalance: number;
    isActive?: boolean;
  }) =>
    requestJson<{ customer: CustomerRecord }>('/customers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (
    id: string,
    body: {
      businessName: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      address?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      creditLimit: number;
      openingBalance?: number;
      isActive?: boolean;
    }
  ) =>
    requestJson<{ customer: CustomerRecord }>(`/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateStatus: (id: string, isActive: boolean) =>
    requestJson<{ customer: CustomerRecord }>(`/customers/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  remove: (id: string) =>
    requestJson<{ message: string }>(`/customers/${id}`, {
      method: 'DELETE',
    }),
};

export const productApi = {
  list: (params: {
    search?: string;
    category?: string;
    status?: 'all' | 'active' | 'inactive';
    lowStockOnly?: boolean;
    sortBy?: 'name' | 'sku' | 'sellingPrice' | 'stockQty' | 'createdAt';
    sortDir?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  } = {}) =>
    requestJson<{
      products: ProductRecord[];
      categories: string[];
      pagination: PaginationMeta;
    }>(`/products${buildQuery(params)}`),

  detail: (id: string) => requestJson<{ product: ProductDetail }>(`/products/${id}`),

  create: (body: {
    sku: string;
    name: string;
    description?: string;
    category?: string;
    unit: string;
    sellingPrice: number;
    costPrice: number;
    initialStock: number;
    minStockLevel: number;
    isActive?: boolean;
    initialNotes?: string;
  }) =>
    requestJson<{ product: ProductRecord }>('/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (
    id: string,
    body: {
      sku: string;
      name: string;
      description?: string;
      category?: string;
      unit: string;
      sellingPrice: number;
      costPrice: number;
      minStockLevel: number;
      isActive?: boolean;
    }
  ) =>
    requestJson<{ product: ProductRecord }>(`/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateStatus: (id: string, isActive: boolean) =>
    requestJson<{ product: ProductRecord }>(`/products/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  remove: (id: string) =>
    requestJson<{ message: string }>(`/products/${id}`, {
      method: 'DELETE',
    }),
};

export const inventoryApi = {
  lowStockAlerts: () => requestJson<{ alerts: ProductRecord[] }>('/inventory/alerts/low-stock'),

  listMovements: (params: {
    productId?: string;
    movementType?: StockMovementType | '';
    page?: number;
    limit?: number;
  } = {}) =>
    requestJson<{ movements: StockMovementRecord[]; pagination: PaginationMeta }>(
      `/inventory/movements${buildQuery(params)}`
    ),

  recordMovement: (body: {
    productId: string;
    action: 'ADD' | 'REDUCE' | 'ADJUST';
    quantity: number;
    notes?: string;
  }) =>
    requestJson<{ product: ProductRecord; movement: StockMovementRecord }>('/inventory/movements', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateThreshold: (productId: string, minStockLevel: number) =>
    requestJson<{ product: ProductRecord }>(`/inventory/thresholds/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify({ minStockLevel }),
    }),
};

export const orderApi = {
  list: (params: {
    search?: string;
    customerId?: string;
    status?: OrderStatus | '';
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  } = {}) =>
    requestJson<{ orders: OrderSummary[]; pagination: PaginationMeta }>(
      `/orders${buildQuery(params)}`
    ),

  detail: (id: string) => requestJson<{ order: OrderDetail }>(`/orders/${id}`),

  create: (body: {
    customerId: string;
    items: Array<{ productId: string; quantity: number }>;
    discountAmount?: number;
    notes?: string;
    scheduledAt?: string;
    dueDate?: string;
  }) =>
    requestJson<{ order: OrderDetail }>('/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  cancel: (
    id: string,
    payload:
      | string
      | {
          reason: string;
          resolution?: 'CREDIT_TO_BALANCE' | 'REFUND_CUSTOMER';
          refundMethod?: PaymentMethod;
          refundReference?: string;
        }
  ) =>
    requestJson<{ order: OrderDetail }>(`/orders/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { reason: payload } : payload),
    }),
};

export const paymentApi = {
  list: (
    params: {
      customerId?: string;
      paymentMethod?: PaymentMethod | '';
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      limit?: number;
    } = {}
  ) =>
    requestJson<{ payments: PaymentSummaryRecord[]; pagination: PaginationMeta }>(
      `/payments${buildQuery(params)}`
    ),

  detail: (id: string) => requestJson<{ payment: PaymentDetailRecord }>(`/payments/${id}`),

  record: (body: {
    customerId: string;
    amount: number;
    paymentMethod: PaymentMethod;
    paymentReference?: string;
    notes?: string;
    paymentDate?: string;
    isAdvancePayment?: boolean;
    allocationMode?: 'MANUAL' | 'FIFO' | 'UNALLOCATED';
    allocations?: Array<{ orderId: string; amount: number }>;
    idempotencyKey?: string;
  }) =>
    requestJson<{ payment: PaymentDetailRecord }>('/payments', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  allocate: (id: string, allocations: Array<{ orderId: string; amount: number }>) =>
    requestJson<{ payment: PaymentDetailRecord }>(`/payments/${id}/allocate`, {
      method: 'POST',
      body: JSON.stringify({ allocations }),
    }),
};

export const ledgerApi = {
  list: (
    params: {
      customerId?: string;
      entryType?: LedgerEntryType | '';
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      limit?: number;
    } = {}
  ) =>
    requestJson<{ entries: LedgerEntryRecord[]; pagination: PaginationMeta }>(
      `/ledger${buildQuery(params)}`
    ),

  statement: (
    customerId: string,
    params: { dateFrom?: string; dateTo?: string; page?: number; limit?: number } = {}
  ) =>
    requestJson<CustomerStatementPayload & { pagination: PaginationMeta }>(
      `/ledger/customers/${customerId}/statement${buildQuery(params)}`
    ),

  createAdjustment: (
    customerId: string,
    body: {
      entryType: 'CREDIT_NOTE' | 'DEBIT_ADJUSTMENT' | 'REVERSAL';
      direction?: 'DEBIT' | 'CREDIT';
      amount: number;
      description: string;
      referenceNumber?: string;
      idempotencyKey?: string;
    }
  ) =>
    requestJson<{ entry: LedgerEntryRecord; customerSummary: CustomerOutstandingRow }>(
      `/ledger/customers/${customerId}/adjustments`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  reconcile: () =>
    requestJson<{ reconciliation: ReconciliationReportPayload }>('/ledger/reconciliation'),
};

export const analyticsApi = {
  overview: (
    params: { granularity?: 'daily' | 'weekly' | 'monthly'; dateFrom?: string; dateTo?: string } = {}
  ) =>
    requestJson<{ analytics: AnalyticsOverviewPayload }>(
      `/analytics/overview${buildQuery(params)}`
    ),
};

export const reportsApi = {
  sales: (
    params: { granularity?: 'daily' | 'weekly' | 'monthly'; dateFrom?: string; dateTo?: string } = {}
  ) =>
    requestJson<{
      report: {
        granularity: 'daily' | 'weekly' | 'monthly';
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
      };
    }>(`/reports/sales${buildQuery(params)}`),

  collections: (
    params: {
      paymentMethod?: PaymentMethod | '';
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      limit?: number;
    } = {}
  ) =>
    requestJson<{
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
    }>(`/reports/collections${buildQuery(params)}`),

  outstanding: (
    params: { search?: string; onlyWithBalance?: boolean; page?: number; limit?: number } = {}
  ) =>
    requestJson<{
      summary: {
        totalReceivables: number;
        totalOpenOrdersDue: number;
        totalUnallocatedCredit: number;
        totalAdvanceCredit: number;
        totalOverdue: number;
        customersWithDueCount: number;
        totalCustomers: number;
      };
      customers: CustomerOutstandingRow[];
      pagination: PaginationMeta;
    }>(`/reports/outstanding${buildQuery(params)}`),

  products: (params: { dateFrom?: string; dateTo?: string; page?: number; limit?: number } = {}) =>
    requestJson<{
      products: Array<{
        productId: string;
        sku: string;
        name: string;
        unit: string;
        orderCount: number;
        unitsSold: number;
        salesValue: number;
        estimatedCost: number;
        grossMargin: number;
      }>;
      pagination: PaginationMeta;
    }>(`/reports/products${buildQuery(params)}`),

  topCustomers: (
    params: { dateFrom?: string; dateTo?: string; page?: number; limit?: number } = {}
  ) =>
    requestJson<{
      customers: Array<{
        customerId: string;
        businessName: string;
        phone: string | null;
        orderCount: number;
        salesValue: number;
        allocatedCollected: number;
        rangeOrdersDue: number;
        currentOutstanding: number;
        unallocatedCredit: number;
      }>;
      pagination: PaginationMeta;
    }>(`/reports/top-customers${buildQuery(params)}`),

  reconciliation: () =>
    requestJson<{ reconciliation: ReconciliationReportPayload }>('/reports/reconciliation'),
};

export const deliveryApi = {
  listAll: (params: {
    status?: DeliveryStatus | '';
    assignedStaffId?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}) =>
    requestJson<{ deliveries: DeliveryRecord[]; pagination: PaginationMeta }>(
      `/deliveries${buildQuery(params)}`
    ),

  listMine: (params: { status?: DeliveryStatus | ''; page?: number; limit?: number } = {}) =>
    requestJson<{ deliveries: DeliveryRecord[]; pagination: PaginationMeta }>(
      `/deliveries/my${buildQuery(params)}`
    ),

  detail: (id: string) => requestJson<{ delivery: DeliveryRecord }>(`/deliveries/${id}`),

  assign: (
    id: string,
    body: { assignedStaffId: string; scheduledAt?: string; notes?: string }
  ) =>
    requestJson<{ delivery: DeliveryRecord }>(`/deliveries/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  reschedule: (
    id: string,
    body: { scheduledAt?: string; assignedStaffId?: string | null; notes?: string }
  ) =>
    requestJson<{ delivery: DeliveryRecord }>(`/deliveries/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateStatus: (id: string, body: { deliveryStatus: DeliveryStatus; notes?: string }) =>
    requestJson<{ delivery: DeliveryRecord }>(`/deliveries/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
};

export const auditApi = {
  list: (
    params: {
      action?: string;
      entityType?: string;
      userId?: string;
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      limit?: number;
    } = {}
  ) =>
    requestJson<{ auditLogs: AuditLogRecord[]; pagination: PaginationMeta }>(
      `/audit-logs${buildQuery(params)}`
    ),
};

export const healthApi = {
  check: () => requestJson<HealthData>('/health'),
};
