import type { PaymentMethod, PaymentStatus, OrderStatus } from './wholesale';

export type { PaymentMethod };

export type LedgerEntryType =
  | 'OPENING_BALANCE'
  | 'ORDER_DEBIT'
  | 'PAYMENT_CREDIT'
  | 'CREDIT_NOTE'
  | 'DEBIT_ADJUSTMENT'
  | 'REVERSAL';

export type AllocationStatus = 'ALLOCATED' | 'PARTIALLY_ALLOCATED' | 'UNALLOCATED' | 'REFUNDED';

export interface LedgerEntryRecord {
  id: string;
  tenantId: string;
  customerId: string;
  entryType: LedgerEntryType;
  debitAmount: number;
  creditAmount: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: string | null;
  referenceNumber: string | null;
  description: string;
  createdBy: { id: string; fullName: string; username: string };
  customer?: { id: string; businessName: string };
  createdAt: string;
}

export interface PaymentSummaryRecord {
  id: string;
  tenantId: string;
  customerId: string;
  paymentNumber: string;
  amount: number;
  allocatedAmount: number;
  refundedAmount: number;
  unallocatedAmount: number;
  allocationStatus: AllocationStatus;
  paymentMethod: PaymentMethod;
  paymentReference: string | null;
  isAdvancePayment: boolean;
  notes: string | null;
  paymentDate: string;
  createdAt: string;
  customer: { id: string; businessName: string; phone: string | null };
  recordedBy: { id: string; fullName: string; username: string };
}

export interface PaymentDetailRecord extends Omit<PaymentSummaryRecord, 'customer'> {
  idempotencyKey: string | null;
  customer: {
    id: string;
    businessName: string;
    contactPerson: string | null;
    phone: string | null;
    creditLimit: number;
  };
  allocations: Array<{
    id: string;
    entryType: 'ALLOCATION' | 'REVERSAL';
    allocatedAmount: number;
    reversedAllocationId: string | null;
    notes: string | null;
    createdAt: string;
    createdBy: { id: string; fullName: string; username: string };
    order: {
      id: string;
      orderNumber: string;
      status: OrderStatus;
      totalAmount: number;
      paidAmount: number;
      dueAmount: number;
      paymentStatus: PaymentStatus;
      createdAt: string;
    };
  }>;
  refunds: Array<{
    id: string;
    amount: number;
    refundMethod: PaymentMethod;
    refundReference: string | null;
    reason: string;
    createdAt: string;
    createdBy: { id: string; fullName: string; username: string };
    order: { id: string; orderNumber: string } | null;
  }>;
}

export interface CustomerOutstandingRow {
  id: string;
  businessName: string;
  contactPerson: string | null;
  phone: string | null;
  isActive: boolean;
  openingBalance: number;
  totalOrders: number;
  totalOrdersPaid: number;
  activeOrdersDue: number;
  grossPayments: number;
  totalRefunds: number;
  totalPayments: number;
  unallocatedCredit: number;
  netLedgerBalance: number;
  outstandingBalance: number;
  advanceCredit: number;
  overdueAmount: number;
  creditLimit: number;
  availableCredit: number;
}

export interface CustomerStatementPayload {
  customer: CustomerOutstandingRow & { email: string | null; address: string | null };
  periodSummary: {
    openingBalance: number;
    totalDebits: number;
    totalCredits: number;
    closingBalance: number;
  };
  transactions: LedgerEntryRecord[];
}

export interface AnalyticsOverviewPayload {
  kpis: {
    totalSalesValue: number;
    grossCollected: number;
    refundedAmount: number;
    amountCollected: number;
    outstandingReceivables: number;
    rangeOrdersDue: number;
    unallocatedCustomerCredit: number;
    advanceCreditBalance: number;
    overdueReceivables: number;
    numberOfOrders: number;
    numberOfPayments: number;
    averageOrderValue: number;
    collectionRate: number;
  };
  trends: Array<{
    bucketDate: string;
    label: string;
    salesValue: number;
    orderCount: number;
    collectedAmount: number;
    outstandingBalance: number;
  }>;
  paymentMethodDistribution: Array<{
    method: PaymentMethod;
    count: number;
    grossAmount: number;
    refundedAmount: number;
    netAmount: number;
  }>;
  orderPaymentBreakdown: Array<{
    paymentStatus: PaymentStatus;
    orderCount: number;
    totalValue: number;
    paidAmount: number;
    dueAmount: number;
  }>;
  topCustomers: Array<{
    customerId: string;
    businessName: string;
    orderCount: number;
    salesValue: number;
    allocatedCollected: number;
    dueAmount: number;
    currentOutstanding: number;
  }>;
  bestSellingProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    unit: string;
    unitsSold: number;
    salesValue: number;
    estimatedCost: number;
    grossMargin: number;
  }>;
}

export interface ReconciliationDiscrepancy {
  category: string;
  entityType: string;
  entityId: string;
  referenceNumber: string;
  expected: number;
  actual: number;
  difference: number;
  message: string;
}

export interface ReconciliationReportPayload {
  checkedAt: string;
  isHealthy: boolean;
  checkedCounts: {
    customers: number;
    orders: number;
    payments: number;
    allocations: number;
    refunds: number;
    ledgerEntries: number;
  };
  discrepancyCount: number;
  discrepancies: ReconciliationDiscrepancy[];
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: {
    id: string;
    username: string;
    fullName: string;
    role: 'OWNER' | 'STAFF';
  } | null;
}
