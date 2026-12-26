import { Prisma, type OrderStatus, type PrismaClient } from '@prisma/client';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';
import type { CancelOrderInput, CreateOrderInput } from '../validators/order.validators.js';
import { appendLedgerEntryTx, computeCurrentLedgerBalanceTx } from './ledger.repository.js';

interface LockedCustomerRow {
  id: string;
  business_name: string;
  credit_limit: Prisma.Decimal;
  opening_balance: Prisma.Decimal;
  is_active: boolean;
}

interface LockedProductRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  selling_price: Prisma.Decimal;
  cost_price: Prisma.Decimal;
  stock_qty: number;
  is_active: boolean;
}

interface LockedOrderRow {
  id: string;
  customer_id: string;
  status: OrderStatus;
  order_number: string;
  total_amount: Prisma.Decimal;
  paid_amount: Prisma.Decimal;
  due_amount: Prisma.Decimal;
}

export async function createOrderTransaction(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateOrderInput
) {
  // Merge duplicate product lines safely before locking
  const qtyByProduct = new Map<string, number>();
  for (const item of input.items) {
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
  }
  const sortedProductIds = Array.from(qtyByProduct.keys()).sort();

  return prisma.$transaction(async (tx) => {
    // 1. Lock customer row inside this tenant
    const lockedCustomers = await tx.$queryRaw<LockedCustomerRow[]>`
      SELECT "id", "business_name", "credit_limit", "opening_balance", "is_active"
      FROM "customers"
      WHERE "id" = ${input.customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const customer = lockedCustomers[0];
    if (!customer) {
      throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
    }
    if (!customer.is_active) {
      throw new BadRequestError(
        `Customer '${customer.business_name}' is inactive and cannot place new orders.`,
        'CUSTOMER_INACTIVE'
      );
    }

    // 2. Lock all requested products in deterministic sorted UUID order to prevent deadlocks & overselling
    const lockedProducts = await tx.$queryRaw<LockedProductRow[]>`
      SELECT "id", "sku", "name", "unit", "selling_price", "cost_price", "stock_qty", "is_active"
      FROM "products"
      WHERE "tenant_id" = ${tenantId}::uuid
        AND "id" = ANY(${sortedProductIds}::uuid[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;

    const productMap = new Map(lockedProducts.map((p) => [p.id, p]));
    if (productMap.size !== sortedProductIds.length) {
      throw new NotFoundError(
        'One or more selected products do not exist in your workspace.',
        'PRODUCT_NOT_FOUND'
      );
    }

    let subtotal = toDecimal(0);
    const preparedLines: Array<{
      product: LockedProductRow;
      quantity: number;
      unitPrice: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
    }> = [];

    for (const productId of sortedProductIds) {
      const product = productMap.get(productId)!;
      const quantity = qtyByProduct.get(productId)!;

      if (!product.is_active) {
        throw new BadRequestError(
          `Product '${product.name}' (${product.sku}) is inactive and cannot be ordered.`,
          'PRODUCT_INACTIVE'
        );
      }

      if (product.stock_qty < quantity) {
        throw new BadRequestError(
          `Insufficient stock for '${product.name}' (${product.sku}). Available: ${product.stock_qty} ${product.unit}, requested: ${quantity}.`,
          'INSUFFICIENT_STOCK'
        );
      }

      const unitPrice = toDecimal(product.selling_price);
      const unitCost = toDecimal(product.cost_price);
      const lineTotal = unitPrice.mul(quantity);
      subtotal = subtotal.plus(lineTotal);

      preparedLines.push({ product, quantity, unitPrice, unitCost, lineTotal });
    }

    // 3. Server-side totals calculation (never trust frontend amounts)
    const discountAmount = toDecimal(input.discountAmount ?? 0);
    if (discountAmount.gt(subtotal)) {
      throw new BadRequestError(
        'Discount amount cannot exceed order subtotal.',
        'INVALID_DISCOUNT'
      );
    }

    const totalAmount = subtotal.minus(discountAmount);
    const paidAmount = toDecimal(0); // Phase 2 orders always initialize unpaid (no fake payments)
    const dueAmount = totalAmount;

    // 4. Reconciled customer ledger credit limit check (serialized under customer FOR UPDATE lock)
    const currentLedgerBalance = await computeCurrentLedgerBalanceTx(tx, tenantId, customer.id);
    const resultingBalance = currentLedgerBalance.plus(dueAmount);
    const creditLimit = toDecimal(customer.credit_limit);

    if (dueAmount.gt(0)) {
      if (creditLimit.lte(0) && resultingBalance.gt(0)) {
        throw new BadRequestError(
          `Credit limit for '${customer.business_name}' is ₹0.00. Set a positive credit limit or collect advance payment first.`,
          'CREDIT_LIMIT_NOT_SET'
        );
      }
      if (resultingBalance.gt(creditLimit)) {
        throw new BadRequestError(
          `Order total ₹${totalAmount.toFixed(2)} pushes customer balance to ₹${resultingBalance.toFixed(2)}, exceeding credit limit ₹${creditLimit.toFixed(2)}.`,
          'CREDIT_LIMIT_EXCEEDED'
        );
      }
    }

    // 5. Generate sequential tenant-scoped order & delivery numbers atomically
    const seqRows = await tx.$queryRaw<Array<{ order_seq: number; delivery_seq: number }>>`
      UPDATE "tenants"
      SET "next_order_seq" = "next_order_seq" + 1,
          "next_delivery_seq" = "next_delivery_seq" + 1
      WHERE "id" = ${tenantId}::uuid
      RETURNING ("next_order_seq" - 1) AS "order_seq", ("next_delivery_seq" - 1) AS "delivery_seq"
    `;
    const orderNumber = `ORD-${String(seqRows[0].order_seq).padStart(5, '0')}`;
    const deliveryNumber = `DEL-${String(seqRows[0].delivery_seq).padStart(5, '0')}`;

    // 6. Create Order + OrderItems
    const order = await tx.order.create({
      data: {
        tenantId,
        customerId: customer.id,
        orderNumber,
        status: 'PENDING',
        subtotalAmount: subtotal,
        discountAmount,
        totalAmount,
        paidAmount,
        dueAmount,
        paymentStatus: 'UNPAID',
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        notes: input.notes ?? null,
        createdBy: userId,
        items: {
          create: preparedLines.map((line) => ({
            tenantId,
            productId: line.product.id,
            productNameSnapshot: line.product.name,
            skuSnapshot: line.product.sku,
            unitSnapshot: line.product.unit,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            unitCostSnapshot: line.unitCost,
            lineTotal: line.lineTotal,
          })),
        },
      },
      include: {
        items: true,
        customer: {
          select: { id: true, businessName: true, contactPerson: true, phone: true, address: true },
        },
      },
    });

    // 6b. Append immutable ORDER_DEBIT ledger entry (uses same customer FOR UPDATE lock)
    if (totalAmount.gt(0)) {
      await appendLedgerEntryTx(tx, {
        tenantId,
        customerId: customer.id,
        entryType: 'ORDER_DEBIT',
        debitAmount: totalAmount,
        creditAmount: 0,
        referenceType: 'ORDER',
        referenceId: order.id,
        referenceNumber: orderNumber,
        idempotencyKey: `order_debit:${order.id}`,
        description: `Wholesale invoice ${orderNumber} (${preparedLines.length} item${preparedLines.length === 1 ? '' : 's'})`,
        createdBy: userId,
      });
    }

    // 7. Deduct product stock and record immutable stock movements
    for (const line of preparedLines) {
      const nextStock = line.product.stock_qty - line.quantity;
      await tx.product.update({
        where: { id: line.product.id },
        data: { stockQty: nextStock },
      });

      await tx.stockMovement.create({
        data: {
          tenantId,
          productId: line.product.id,
          movementType: 'ORDER_DEDUCTION',
          quantity: -line.quantity,
          balanceAfter: nextStock,
          referenceType: 'ORDER',
          referenceId: order.id,
          notes: `Stock deducted for order ${orderNumber}`,
          createdBy: userId,
        },
      });
    }

    // 8. Create initial SCHEDULED Delivery record
    const delivery = await tx.delivery.create({
      data: {
        tenantId,
        orderId: order.id,
        deliveryNumber,
        deliveryStatus: 'SCHEDULED',
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : new Date(),
      },
    });

    return serializeOrderDetail({ ...order, delivery });
  }, { maxWait: 10000, timeout: 15000 });
}

export async function cancelOrderTransaction(
  prisma: PrismaClient,
  orderId: string,
  tenantId: string,
  userId: string,
  input: CancelOrderInput
) {
  const preLookup = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    select: { id: true, customerId: true },
  });
  if (!preLookup) {
    throw new NotFoundError('Order not found in your workspace.', 'ORDER_NOT_FOUND');
  }

  return prisma.$transaction(async (tx) => {
    // Canonical lock order: customers -> orders -> deliveries -> products
    await tx.$queryRaw`
      SELECT "id"
      FROM "customers"
      WHERE "id" = ${preLookup.customerId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;

    const lockedOrders = await tx.$queryRaw<LockedOrderRow[]>`
      SELECT "id", "customer_id", "status", "order_number", "total_amount", "paid_amount", "due_amount"
      FROM "orders"
      WHERE "id" = ${orderId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const lockedOrder = lockedOrders[0];
    if (!lockedOrder) {
      throw new NotFoundError('Order not found in your workspace.', 'ORDER_NOT_FOUND');
    }

    if (lockedOrder.status === 'CANCELLED') {
      throw new ConflictError('Order has already been cancelled.', 'ORDER_ALREADY_CANCELLED');
    }

    if (lockedOrder.status === 'DELIVERED') {
      throw new BadRequestError('Delivered orders cannot be cancelled.', 'ORDER_ALREADY_DELIVERED');
    }

    const lockedDeliveries = await tx.$queryRaw<
      Array<{ id: string; delivery_status: string; notes: string | null }>
    >`
      SELECT "id", "delivery_status", "notes"
      FROM "deliveries"
      WHERE "order_id" = ${lockedOrder.id}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;
    const delivery = lockedDeliveries[0] ?? null;

    if (
      delivery &&
      (delivery.delivery_status === 'DISPATCHED' ||
        delivery.delivery_status === 'IN_TRANSIT' ||
        delivery.delivery_status === 'DELIVERED')
    ) {
      throw new BadRequestError(
        `Cannot cancel order while delivery status is ${delivery.delivery_status}.`,
        'DELIVERY_ALREADY_IN_PROGRESS'
      );
    }

    // Extra duplicate stock restoration & ledger reversal protection
    const [priorRestore, priorLedgerReversal] = await Promise.all([
      tx.stockMovement.findFirst({
        where: {
          tenantId,
          referenceId: lockedOrder.id,
          movementType: 'ORDER_CANCEL_RESTORE',
        },
      }),
      tx.customerLedgerEntry.findFirst({
        where: {
          tenantId,
          referenceType: 'ORDER_CANCELLATION',
          referenceId: lockedOrder.id,
        },
      }),
    ]);

    if (priorRestore) {
      throw new ConflictError(
        'Stock for this order has already been restored.',
        'DUPLICATE_STOCK_RESTORE'
      );
    }
    if (priorLedgerReversal) {
      throw new ConflictError(
        'Financial reversal for this cancelled order has already been recorded.',
        'DUPLICATE_REVERSAL'
      );
    }

    const totalAmount = toDecimal(lockedOrder.total_amount);
    const paidAmount = toDecimal(lockedOrder.paid_amount);
    let cancellationResolution = 'NONE';

    if (paidAmount.gt(0)) {
      if (!input.resolution) {
        throw new ConflictError(
          `Order ${lockedOrder.order_number} has ₹${paidAmount.toFixed(2)} recorded payment(s). Choose CREDIT_TO_BALANCE or REFUND_CUSTOMER to proceed.`,
          'PAID_ORDER_REQUIRES_REVERSAL'
        );
      }
      if (input.resolution === 'REFUND_CUSTOMER' && !input.refundMethod) {
        throw new BadRequestError(
          'Select a refund method when issuing a refund on order cancellation.',
          'REFUND_METHOD_REQUIRED'
        );
      }
      cancellationResolution = input.resolution;

      const activeAllocations = await tx.paymentAllocation.findMany({
        where: {
          tenantId,
          orderId: lockedOrder.id,
          entryType: 'ALLOCATION',
          reversedBy: { is: null },
        },
        orderBy: { createdAt: 'asc' },
      });

      const refundByPayment = new Map<string, Prisma.Decimal>();
      for (const alloc of activeAllocations) {
        const amt = toDecimal(alloc.allocatedAmount);
        await tx.paymentAllocation.create({
          data: {
            tenantId,
            paymentId: alloc.paymentId,
            orderId: lockedOrder.id,
            entryType: 'REVERSAL',
            allocatedAmount: amt,
            reversedAllocationId: alloc.id,
            notes: `Allocation reversed on cancellation of ${lockedOrder.order_number}: ${input.reason}`,
            createdBy: userId,
          },
        });
        refundByPayment.set(
          alloc.paymentId,
          (refundByPayment.get(alloc.paymentId) ?? toDecimal(0)).plus(amt)
        );
      }

      if (totalAmount.gt(0)) {
        await appendLedgerEntryTx(tx, {
          tenantId,
          customerId: lockedOrder.customer_id,
          entryType: 'CREDIT_NOTE',
          debitAmount: 0,
          creditAmount: totalAmount,
          referenceType: 'ORDER_CANCELLATION',
          referenceId: lockedOrder.id,
          referenceNumber: lockedOrder.order_number,
          idempotencyKey: `order_cancel_reversal:${lockedOrder.id}`,
          description: `Credit note for cancelled paid order ${lockedOrder.order_number}: ${input.reason}`,
          createdBy: userId,
        });
      }

      if (input.resolution === 'REFUND_CUSTOMER') {
        for (const [paymentId, refundAmt] of refundByPayment.entries()) {
          if (refundAmt.lte(0)) continue;
          const refundRow = await tx.paymentRefund.create({
            data: {
              tenantId,
              customerId: lockedOrder.customer_id,
              orderId: lockedOrder.id,
              paymentId,
              amount: refundAmt,
              refundMethod: input.refundMethod!,
              refundReference: input.refundReference ?? null,
              reason: input.reason,
              idempotencyKey: `refund_order_cancel:${lockedOrder.id}:${paymentId}`,
              createdBy: userId,
            },
          });

          await appendLedgerEntryTx(tx, {
            tenantId,
            customerId: lockedOrder.customer_id,
            entryType: 'REVERSAL',
            debitAmount: refundAmt,
            creditAmount: 0,
            referenceType: 'PAYMENT_REFUND',
            referenceId: refundRow.id,
            referenceNumber: lockedOrder.order_number,
            idempotencyKey: `refund_debit:${refundRow.id}`,
            description: `Refund (${input.refundMethod}) issued for cancelled order ${lockedOrder.order_number}${input.refundReference ? ` (Ref: ${input.refundReference})` : ''}`,
            createdBy: userId,
          });
        }
      }
    } else if (totalAmount.gt(0)) {
      await appendLedgerEntryTx(tx, {
        tenantId,
        customerId: lockedOrder.customer_id,
        entryType: 'REVERSAL',
        debitAmount: 0,
        creditAmount: totalAmount,
        referenceType: 'ORDER_CANCELLATION',
        referenceId: lockedOrder.id,
        referenceNumber: lockedOrder.order_number,
        idempotencyKey: `order_cancel_reversal:${lockedOrder.id}`,
        description: `Order cancellation reversal for ${lockedOrder.order_number}: ${input.reason}`,
        createdBy: userId,
      });
    }

    const orderItems = await tx.orderItem.findMany({
      where: { orderId: lockedOrder.id, tenantId },
    });

    const productIds = Array.from(new Set(orderItems.map((i) => i.productId))).sort();
    if (productIds.length > 0) {
      const lockedProducts = await tx.$queryRaw<Array<{ id: string; stock_qty: number }>>`
        SELECT "id", "stock_qty"
        FROM "products"
        WHERE "tenant_id" = ${tenantId}::uuid
          AND "id" = ANY(${productIds}::uuid[])
        ORDER BY "id" ASC
        FOR UPDATE
      `;
      const stockMap = new Map(lockedProducts.map((p) => [p.id, p.stock_qty]));

      for (const item of orderItems) {
        const curQty = stockMap.get(item.productId) ?? 0;
        const nextQty = curQty + item.quantity;
        stockMap.set(item.productId, nextQty);

        await tx.product.update({
          where: { id: item.productId },
          data: { stockQty: nextQty },
        });

        await tx.stockMovement.create({
          data: {
            tenantId,
            productId: item.productId,
            movementType: 'ORDER_CANCEL_RESTORE',
            quantity: item.quantity,
            balanceAfter: nextQty,
            referenceType: 'ORDER_CANCELLATION',
            referenceId: lockedOrder.id,
            notes: `Stock restored on cancellation of ${lockedOrder.order_number}: ${input.reason}`,
            createdBy: userId,
          },
        });
      }
    }

    if (delivery) {
      await tx.delivery.update({
        where: { id: delivery.id },
        data: {
          deliveryStatus: 'CANCELLED',
          notes: delivery.notes
            ? `${delivery.notes} | Order cancelled: ${input.reason}`
            : `Order cancelled: ${input.reason}`,
        },
      });
    }

    const cancelled = await tx.order.update({
      where: { id: lockedOrder.id },
      data: {
        status: 'CANCELLED',
        paidAmount: 0,
        dueAmount: totalAmount,
        paymentStatus: 'UNPAID',
        cancellationReason: input.reason,
        cancellationResolution,
        cancelledAt: new Date(),
        cancelledBy: userId,
      },
      include: {
        items: true,
        customer: {
          select: { id: true, businessName: true, contactPerson: true, phone: true, address: true },
        },
        delivery: {
          include: {
            assignedStaff: { select: { id: true, fullName: true, staffTitle: true, phone: true } },
          },
        },
        paymentAllocations: {
          orderBy: { createdAt: 'asc' },
          include: {
            payment: {
              select: { id: true, paymentNumber: true, paymentMethod: true, amount: true, paymentDate: true },
            },
          },
        },
        paymentRefunds: {
          orderBy: { createdAt: 'asc' },
          include: {
            payment: { select: { id: true, paymentNumber: true } },
          },
        },
      },
    });

    return serializeOrderDetail(cancelled);
  }, { maxWait: 10000, timeout: 15000 });
}

export async function listOrdersByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    search?: string;
    customerId?: string;
    status?: OrderStatus;
    dateFrom?: Date;
    dateTo?: Date;
    skip: number;
    limit: number;
  }
) {
  const where: Prisma.OrderWhereInput = {
    tenantId,
    ...(params.customerId ? { customerId: params.customerId } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.dateFrom || params.dateTo
      ? {
          createdAt: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        }
      : {}),
    ...(params.search
      ? {
          OR: [
            { orderNumber: { contains: params.search, mode: 'insensitive' } },
            { customer: { businessName: { contains: params.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: params.skip,
      take: params.limit,
      include: {
        customer: {
          select: { id: true, businessName: true, contactPerson: true, phone: true, address: true },
        },
        delivery: {
          select: {
            id: true,
            deliveryNumber: true,
            deliveryStatus: true,
            scheduledAt: true,
            assignedStaff: { select: { id: true, fullName: true } },
          },
        },
        _count: { select: { items: true } },
      },
    }),
  ]);

  return {
    total,
    orders: rows.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      subtotalAmount: decimalToNumber(o.subtotalAmount),
      discountAmount: decimalToNumber(o.discountAmount),
      totalAmount: decimalToNumber(o.totalAmount),
      paidAmount: decimalToNumber(o.paidAmount),
      dueAmount: decimalToNumber(o.dueAmount),
      paymentStatus: o.paymentStatus,
      dueDate: o.dueDate,
      itemCount: o._count.items,
      notes: o.notes,
      cancellationReason: o.cancellationReason,
      cancellationResolution: o.cancellationResolution,
      cancelledAt: o.cancelledAt,
      createdAt: o.createdAt,
      customer: o.customer,
      delivery: o.delivery,
    })),
  };
}

export async function findOrderDetailByIdAndTenant(
  prisma: PrismaClient,
  orderId: string,
  tenantId: string
) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: {
      items: { orderBy: { productNameSnapshot: 'asc' } },
      customer: {
        select: { id: true, businessName: true, contactPerson: true, phone: true, address: true },
      },
      delivery: {
        include: {
          assignedStaff: { select: { id: true, fullName: true, staffTitle: true, phone: true } },
        },
      },
      createdByUser: { select: { id: true, fullName: true, username: true } },
      paymentAllocations: {
        orderBy: { createdAt: 'asc' },
        include: {
          payment: {
            select: {
              id: true,
              paymentNumber: true,
              paymentMethod: true,
              amount: true,
              paymentDate: true,
            },
          },
        },
      },
      paymentRefunds: {
        orderBy: { createdAt: 'asc' },
        include: {
          payment: { select: { id: true, paymentNumber: true } },
        },
      },
    },
  });

  if (!order) return null;
  return serializeOrderDetail(order);
}

function serializeOrderDetail(order: {
  id: string;
  tenantId: string;
  customerId: string;
  orderNumber: string;
  status: OrderStatus;
  subtotalAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  dueAmount: Prisma.Decimal;
  paymentStatus: string;
  dueDate: Date | null;
  notes: string | null;
  cancellationReason: string | null;
  cancellationResolution: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customer: {
    id: string;
    businessName: string;
    contactPerson: string | null;
    phone: string | null;
    address: string | null;
  };
  items: Array<{
    id: string;
    productId: string;
    productNameSnapshot: string;
    skuSnapshot: string;
    unitSnapshot: string;
    quantity: number;
    unitPrice: Prisma.Decimal;
    unitCostSnapshot: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }>;
  delivery?: {
    id: string;
    deliveryNumber: string;
    deliveryStatus: string;
    assignedStaffId: string | null;
    scheduledAt: Date | null;
    dispatchedAt: Date | null;
    deliveredAt: Date | null;
    failedAt: Date | null;
    notes: string | null;
    assignedStaff?: { id: string; fullName: string; staffTitle: string | null; phone: string | null } | null;
  } | null;
  createdByUser?: { id: string; fullName: string; username: string } | null;
  paymentAllocations?: Array<{
    id: string;
    entryType: string;
    allocatedAmount: Prisma.Decimal;
    reversedAllocationId: string | null;
    notes: string | null;
    createdAt: Date;
    payment: {
      id: string;
      paymentNumber: string;
      paymentMethod: string;
      amount: Prisma.Decimal;
      paymentDate: Date;
    };
  }>;
  paymentRefunds?: Array<{
    id: string;
    amount: Prisma.Decimal;
    refundMethod: string;
    refundReference: string | null;
    reason: string;
    createdAt: Date;
    payment: { id: string; paymentNumber: string };
  }>;
}) {
  return {
    id: order.id,
    tenantId: order.tenantId,
    customerId: order.customerId,
    orderNumber: order.orderNumber,
    status: order.status,
    subtotalAmount: decimalToNumber(order.subtotalAmount),
    discountAmount: decimalToNumber(order.discountAmount),
    totalAmount: decimalToNumber(order.totalAmount),
    paidAmount: decimalToNumber(order.paidAmount),
    dueAmount: decimalToNumber(order.dueAmount),
    paymentStatus: order.paymentStatus,
    dueDate: order.dueDate,
    notes: order.notes,
    cancellationReason: order.cancellationReason,
    cancellationResolution: order.cancellationResolution,
    cancelledAt: order.cancelledAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    customer: order.customer,
    createdBy: order.createdByUser ?? null,
    items: order.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productNameSnapshot: i.productNameSnapshot,
      skuSnapshot: i.skuSnapshot,
      unitSnapshot: i.unitSnapshot,
      quantity: i.quantity,
      unitPrice: decimalToNumber(i.unitPrice),
      unitCostSnapshot: decimalToNumber(i.unitCostSnapshot),
      lineTotal: decimalToNumber(i.lineTotal),
    })),
    delivery: order.delivery ?? null,
    paymentAllocations: (order.paymentAllocations ?? []).map((a) => ({
      id: a.id,
      entryType: a.entryType,
      allocatedAmount: decimalToNumber(a.allocatedAmount),
      reversedAllocationId: a.reversedAllocationId,
      notes: a.notes,
      createdAt: a.createdAt,
      payment: {
        id: a.payment.id,
        paymentNumber: a.payment.paymentNumber,
        paymentMethod: a.payment.paymentMethod,
        amount: decimalToNumber(a.payment.amount),
        paymentDate: a.payment.paymentDate,
      },
    })),
    paymentRefunds: (order.paymentRefunds ?? []).map((r) => ({
      id: r.id,
      amount: decimalToNumber(r.amount),
      refundMethod: r.refundMethod,
      refundReference: r.refundReference,
      reason: r.reason,
      createdAt: r.createdAt,
      payment: r.payment,
    })),
  };
}
