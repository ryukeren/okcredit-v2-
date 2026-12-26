export type OrderStatus = 'PENDING' | 'PROCESSING' | 'DELIVERED' | 'CANCELLED';
export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
export type DeliveryStatus =
  | 'SCHEDULED'
  | 'DISPATCHED'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'FAILED'
  | 'CANCELLED';

export type StockMovementType =
  | 'INITIAL_STOCK'
  | 'STOCK_ADDITION'
  | 'STOCK_REDUCTION'
  | 'MANUAL_ADJUSTMENT'
  | 'ORDER_DEDUCTION'
  | 'ORDER_CANCEL_RESTORE';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CustomerRecord {
  id: string;
  tenantId: string;
  businessName: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  creditLimit: number;
  openingBalance: number;
  totalOrders?: number;
  totalPayments?: number;
  unallocatedCredit?: number;
  advanceCredit?: number;
  overdueAmount?: number;
  outstandingBalance: number;
  netLedgerBalance?: number;
  availableCredit: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDetail extends CustomerRecord {
  orders: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmount: number;
    paidAmount: number;
    dueAmount: number;
    paymentStatus: PaymentStatus;
    createdAt: string;
    delivery: {
      id: string;
      deliveryNumber: string;
      deliveryStatus: DeliveryStatus;
      scheduledAt: string | null;
      dispatchedAt: string | null;
      deliveredAt: string | null;
      failedAt: string | null;
      assignedStaff: { id: string; fullName: string; staffTitle: string | null } | null;
    } | null;
  }>;
  ledgerStructure: {
    phase: string;
    openingBalance: number;
    activeOrdersDue: number;
    unallocatedCredit?: number;
    advanceCredit?: number;
    outstandingBalance: number;
    ledgerEntriesCount?: number;
    note: string;
  };
}

export interface ProductRecord {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  description: string | null;
  category: string | null;
  unit: string;
  sellingPrice: number;
  costPrice: number;
  stockQty: number;
  minStockLevel: number;
  isLowStock: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovementRecord {
  id: string;
  productId?: string;
  movementType: StockMovementType;
  quantity: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: string | null;
  notes: string | null;
  createdAt: string;
  product?: { id: string; sku: string; name: string; unit: string };
  createdBy: { id: string; fullName: string; username: string };
}

export interface ProductDetail extends ProductRecord {
  orderItemCount: number;
  recentMovements: StockMovementRecord[];
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: PaymentStatus;
  dueDate?: string | null;
  itemCount: number;
  notes: string | null;
  cancellationReason: string | null;
  cancellationResolution?: string | null;
  cancelledAt: string | null;
  createdAt: string;
  customer: {
    id: string;
    businessName: string;
    contactPerson: string | null;
    phone: string | null;
    address: string | null;
  };
  delivery: {
    id: string;
    deliveryNumber: string;
    deliveryStatus: DeliveryStatus;
    scheduledAt: string | null;
    assignedStaff: { id: string; fullName: string } | null;
  } | null;
}

export interface OrderDetail {
  id: string;
  tenantId: string;
  customerId: string;
  orderNumber: string;
  status: OrderStatus;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: PaymentStatus;
  dueDate?: string | null;
  notes: string | null;
  cancellationReason: string | null;
  cancellationResolution?: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  customer: {
    id: string;
    businessName: string;
    contactPerson: string | null;
    phone: string | null;
    address: string | null;
  };
  createdBy: { id: string; fullName: string; username: string } | null;
  items: Array<{
    id: string;
    productId: string;
    productNameSnapshot: string;
    skuSnapshot: string;
    unitSnapshot: string;
    quantity: number;
    unitPrice: number;
    unitCostSnapshot: number;
    lineTotal: number;
  }>;
  delivery: {
    id: string;
    deliveryNumber: string;
    deliveryStatus: DeliveryStatus;
    assignedStaffId: string | null;
    scheduledAt: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    failedAt: string | null;
    notes: string | null;
    assignedStaff: {
      id: string;
      fullName: string;
      staffTitle: string | null;
      phone: string | null;
    } | null;
  } | null;
  paymentAllocations?: Array<{
    id: string;
    entryType: 'ALLOCATION' | 'REVERSAL';
    allocatedAmount: number;
    reversedAllocationId: string | null;
    notes: string | null;
    createdAt: string;
    payment: {
      id: string;
      paymentNumber: string;
      paymentMethod: PaymentMethod;
      amount: number;
      paymentDate: string;
    };
  }>;
  paymentRefunds?: Array<{
    id: string;
    amount: number;
    refundMethod: PaymentMethod;
    refundReference: string | null;
    reason: string;
    createdAt: string;
    payment: { id: string; paymentNumber: string };
  }>;
}

export interface DeliveryRecord {
  id: string;
  tenantId: string;
  orderId: string;
  deliveryNumber: string;
  assignedStaffId: string | null;
  deliveryStatus: DeliveryStatus;
  scheduledAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  assignedStaff: {
    id: string;
    fullName: string;
    staffTitle: string | null;
    phone: string | null;
  } | null;
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmount: number;
    dueAmount: number;
    paymentStatus: PaymentStatus;
    createdAt: string;
    customer: {
      id: string;
      businessName: string;
      contactPerson: string | null;
      phone: string | null;
      address: string | null;
      city: string | null;
      state: string | null;
      postalCode: string | null;
    };
    items: Array<{
      id: string;
      productNameSnapshot: string;
      skuSnapshot: string;
      unitSnapshot: string;
      quantity: number;
      lineTotal: number;
    }>;
  };
}
