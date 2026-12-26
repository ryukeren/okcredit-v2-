import { DeliveryStatus, type OrderStatus, type Prisma, type PrismaClient, type UserRole } from '@prisma/client';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { decimalToNumber } from '../utils/pagination.js';

const OWNER_ALLOWED_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  SCHEDULED: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['IN_TRANSIT', 'DELIVERED', 'FAILED'],
  IN_TRANSIT: ['DELIVERED', 'FAILED'],
  FAILED: ['SCHEDULED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

const STAFF_ALLOWED_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  SCHEDULED: ['DISPATCHED'],
  DISPATCHED: ['IN_TRANSIT', 'DELIVERED', 'FAILED'],
  IN_TRANSIT: ['DELIVERED', 'FAILED'],
  FAILED: [],
  DELIVERED: [],
  CANCELLED: [],
};

function serializeDelivery(d: {
  id: string;
  tenantId: string;
  orderId: string;
  deliveryNumber: string;
  assignedStaffId: string | null;
  deliveryStatus: DeliveryStatus;
  scheduledAt: Date | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  assignedStaff: { id: string; fullName: string; staffTitle: string | null; phone: string | null } | null;
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmount: Prisma.Decimal;
    dueAmount: Prisma.Decimal;
    paymentStatus: string;
    createdAt: Date;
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
      lineTotal: Prisma.Decimal;
    }>;
  };
}) {
  return {
    id: d.id,
    tenantId: d.tenantId,
    orderId: d.orderId,
    deliveryNumber: d.deliveryNumber,
    assignedStaffId: d.assignedStaffId,
    deliveryStatus: d.deliveryStatus,
    scheduledAt: d.scheduledAt,
    dispatchedAt: d.dispatchedAt,
    deliveredAt: d.deliveredAt,
    failedAt: d.failedAt,
    notes: d.notes,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    assignedStaff: d.assignedStaff,
    order: {
      id: d.order.id,
      orderNumber: d.order.orderNumber,
      status: d.order.status,
      totalAmount: decimalToNumber(d.order.totalAmount),
      dueAmount: decimalToNumber(d.order.dueAmount),
      paymentStatus: d.order.paymentStatus,
      createdAt: d.order.createdAt,
      customer: d.order.customer,
      items: d.order.items.map((item) => ({
        id: item.id,
        productNameSnapshot: item.productNameSnapshot,
        skuSnapshot: item.skuSnapshot,
        unitSnapshot: item.unitSnapshot,
        quantity: item.quantity,
        lineTotal: decimalToNumber(item.lineTotal),
      })),
    },
  };
}

const deliveryInclude = {
  assignedStaff: {
    select: { id: true, fullName: true, staffTitle: true, phone: true },
  },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      totalAmount: true,
      dueAmount: true,
      paymentStatus: true,
      createdAt: true,
      customer: {
        select: {
          id: true,
          businessName: true,
          contactPerson: true,
          phone: true,
          address: true,
          city: true,
          state: true,
          postalCode: true,
        },
      },
      items: {
        select: {
          id: true,
          productNameSnapshot: true,
          skuSnapshot: true,
          unitSnapshot: true,
          quantity: true,
          lineTotal: true,
        },
      },
    },
  },
} as const;

export async function listDeliveriesByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    status?: DeliveryStatus;
    assignedStaffId?: string;
    search?: string;
    skip: number;
    limit: number;
  }
) {
  const where: Prisma.DeliveryWhereInput = {
    tenantId,
    ...(params.status ? { deliveryStatus: params.status } : {}),
    ...(params.assignedStaffId ? { assignedStaffId: params.assignedStaffId } : {}),
    ...(params.search
      ? {
          OR: [
            { deliveryNumber: { contains: params.search, mode: 'insensitive' } },
            { order: { orderNumber: { contains: params.search, mode: 'insensitive' } } },
            { order: { customer: { businessName: { contains: params.search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.delivery.count({ where }),
    prisma.delivery.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: params.skip,
      take: params.limit,
      include: deliveryInclude,
    }),
  ]);

  return {
    total,
    deliveries: rows.map(serializeDelivery),
  };
}

export async function listDeliveriesForStaffMember(
  prisma: PrismaClient,
  tenantId: string,
  staffUserId: string,
  params: { status?: DeliveryStatus; skip: number; limit: number }
) {
  return listDeliveriesByTenant(prisma, tenantId, {
    assignedStaffId: staffUserId,
    status: params.status,
    skip: params.skip,
    limit: params.limit,
  });
}

export async function findDeliveryByIdScoped(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  actor: { userId: string; role: UserRole }
) {
  const delivery = await prisma.delivery.findFirst({
    where: { id: deliveryId, tenantId },
    include: deliveryInclude,
  });
  if (!delivery) return null;

  if (actor.role === 'STAFF' && delivery.assignedStaffId !== actor.userId) {
    throw new ForbiddenError(
      'You can only view deliveries assigned to your account.',
      'DELIVERY_ACCESS_DENIED'
    );
  }

  return serializeDelivery(delivery);
}

async function assertValidTenantStaff(
  tx: Prisma.TransactionClient,
  staffUserId: string,
  tenantId: string
) {
  const staff = await tx.user.findFirst({
    where: { id: staffUserId, tenantId },
    select: { id: true, role: true, isActive: true, fullName: true },
  });

  if (!staff) {
    throw new BadRequestError(
      'Assigned staff member does not belong to this workspace.',
      'INVALID_STAFF_TENANT'
    );
  }
  if (!staff.isActive) {
    throw new BadRequestError(
      `Staff member '${staff.fullName}' is inactive and cannot be assigned deliveries.`,
      'STAFF_INACTIVE'
    );
  }
  if (staff.role !== 'STAFF') {
    throw new BadRequestError(
      'Only active STAFF accounts can be assigned as delivery drivers.',
      'INVALID_STAFF_ROLE'
    );
  }
  return staff;
}

export async function assignDeliveryStaffTransaction(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  assignedStaffId: string,
  options: { scheduledAt?: string; notes?: string }
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ id: string; delivery_status: DeliveryStatus; assigned_staff_id: string | null; order_id: string; order_status: OrderStatus }>
    >`
      SELECT d."id", d."delivery_status", d."assigned_staff_id", d."order_id", o."status" AS "order_status"
      FROM "deliveries" d
      INNER JOIN "orders" o ON o."id" = d."order_id"
      WHERE d."id" = ${deliveryId}::uuid AND d."tenant_id" = ${tenantId}::uuid
      FOR UPDATE OF o, d
    `;
    const row = locked[0];
    if (!row) {
      throw new NotFoundError('Delivery not found in your workspace.', 'DELIVERY_NOT_FOUND');
    }

    if (row.order_status === 'CANCELLED' || row.delivery_status === 'CANCELLED') {
      throw new BadRequestError(
        'Cancelled deliveries cannot be assigned or dispatched.',
        'DELIVERY_CANCELLED'
      );
    }

    if (row.delivery_status === 'DELIVERED') {
      throw new BadRequestError(
        'Completed deliveries cannot be reassigned.',
        'DELIVERY_ALREADY_DELIVERED'
      );
    }

    await assertValidTenantStaff(tx, assignedStaffId, tenantId);

    const updated = await tx.delivery.update({
      where: { id: row.id },
      data: {
        assignedStaffId,
        ...(options.scheduledAt ? { scheduledAt: new Date(options.scheduledAt) } : {}),
        ...(options.notes !== undefined ? { notes: options.notes } : {}),
      },
      include: deliveryInclude,
    });

    return serializeDelivery(updated);
  });
}

export async function rescheduleFailedDeliveryTransaction(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  options: { scheduledAt?: string; assignedStaffId?: string | null; notes?: string }
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ id: string; delivery_status: DeliveryStatus; assigned_staff_id: string | null; order_id: string; order_status: OrderStatus }>
    >`
      SELECT d."id", d."delivery_status", d."assigned_staff_id", d."order_id", o."status" AS "order_status"
      FROM "deliveries" d
      INNER JOIN "orders" o ON o."id" = d."order_id"
      WHERE d."id" = ${deliveryId}::uuid AND d."tenant_id" = ${tenantId}::uuid
      FOR UPDATE OF o, d
    `;
    const row = locked[0];
    if (!row) {
      throw new NotFoundError('Delivery not found in your workspace.', 'DELIVERY_NOT_FOUND');
    }

    if (row.delivery_status !== 'FAILED') {
      throw new BadRequestError(
        `Only FAILED deliveries can be rescheduled. Current status: ${row.delivery_status}.`,
        'INVALID_RESCHEDULE_STATE'
      );
    }

    if (row.order_status === 'CANCELLED') {
      throw new BadRequestError('Cancelled orders cannot be rescheduled.', 'ORDER_CANCELLED');
    }

    let nextStaffId = row.assigned_staff_id;
    if (options.assignedStaffId !== undefined) {
      if (options.assignedStaffId === null) {
        nextStaffId = null;
      } else {
        await assertValidTenantStaff(tx, options.assignedStaffId, tenantId);
        nextStaffId = options.assignedStaffId;
      }
    }

    await tx.order.update({
      where: { id: row.order_id },
      data: { status: 'PENDING' },
    });

    const updated = await tx.delivery.update({
      where: { id: row.id },
      data: {
        deliveryStatus: 'SCHEDULED',
        assignedStaffId: nextStaffId,
        scheduledAt: options.scheduledAt ? new Date(options.scheduledAt) : new Date(),
        dispatchedAt: null,
        failedAt: null,
        ...(options.notes !== undefined ? { notes: options.notes } : {}),
      },
      include: deliveryInclude,
    });

    return serializeDelivery(updated);
  });
}

export async function transitionDeliveryStatusTransaction(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  actor: { userId: string; role: UserRole },
  targetStatus: DeliveryStatus,
  notes?: string
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ id: string; delivery_status: DeliveryStatus; assigned_staff_id: string | null; order_id: string; order_status: OrderStatus }>
    >`
      SELECT d."id", d."delivery_status", d."assigned_staff_id", d."order_id", o."status" AS "order_status"
      FROM "deliveries" d
      INNER JOIN "orders" o ON o."id" = d."order_id"
      WHERE d."id" = ${deliveryId}::uuid AND d."tenant_id" = ${tenantId}::uuid
      FOR UPDATE OF o, d
    `;
    const row = locked[0];

    if (!row) {
      throw new NotFoundError('Delivery not found in your workspace.', 'DELIVERY_NOT_FOUND');
    }

    if (actor.role === 'STAFF' && row.assigned_staff_id !== actor.userId) {
      throw new ForbiddenError(
        'You can only update deliveries assigned to your account.',
        'DELIVERY_ACCESS_DENIED'
      );
    }

    if (row.order_status === 'CANCELLED' && targetStatus !== 'CANCELLED') {
      throw new BadRequestError(
        'Cancelled orders cannot be dispatched or updated.',
        'ORDER_CANCELLED'
      );
    }

    const allowedMap = actor.role === 'OWNER' ? OWNER_ALLOWED_TRANSITIONS : STAFF_ALLOWED_TRANSITIONS;
    const allowedTargets = allowedMap[row.delivery_status] ?? [];

    if (!allowedTargets.includes(targetStatus)) {
      throw new BadRequestError(
        `Transition from ${row.delivery_status} to ${targetStatus} is not permitted for role ${actor.role}.`,
        'INVALID_DELIVERY_TRANSITION'
      );
    }

    if (targetStatus === 'DISPATCHED' && !row.assigned_staff_id) {
      throw new BadRequestError(
        'Assign an active staff member before dispatching this delivery.',
        'STAFF_REQUIRED_FOR_DISPATCH'
      );
    }

    const now = new Date();
    const deliveryData: Prisma.DeliveryUpdateInput = {
      deliveryStatus: targetStatus,
      ...(notes !== undefined ? { notes } : {}),
      ...(targetStatus === 'DISPATCHED' ? { dispatchedAt: now } : {}),
      ...(targetStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
      ...(targetStatus === 'FAILED' ? { failedAt: now } : {}),
    };

    // Sync operational order status cleanly (never alters financial fields)
    if (targetStatus === 'DISPATCHED' || targetStatus === 'IN_TRANSIT') {
      await tx.order.update({
        where: { id: row.order_id },
        data: { status: 'PROCESSING' },
      });
    } else if (targetStatus === 'DELIVERED') {
      await tx.order.update({
        where: { id: row.order_id },
        data: { status: 'DELIVERED' },
      });
    }

    const updated = await tx.delivery.update({
      where: { id: row.id },
      data: deliveryData,
      include: deliveryInclude,
    });

    return serializeDelivery(updated);
  });
}
