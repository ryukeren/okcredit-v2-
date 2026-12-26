import type { Prisma, PrismaClient, StockMovementType } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../utils/errors.js';
import type { StockMovementActionInput } from '../validators/inventory.validators.js';
import { serializeProduct } from './product.repository.js';

interface LockedProductRow {
  id: string;
  stock_qty: number;
  min_stock_level: number;
  name: string;
  sku: string;
}

export async function recordManualStockMovement(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: StockMovementActionInput
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<LockedProductRow[]>`
      SELECT "id", "stock_qty", "min_stock_level", "name", "sku"
      FROM "products"
      WHERE "id" = ${input.productId}::uuid AND "tenant_id" = ${tenantId}::uuid
      FOR UPDATE
    `;

    const product = locked[0];
    if (!product) {
      throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
    }

    let delta: number;
    let movementType: StockMovementType;

    if (input.action === 'ADD') {
      delta = input.quantity;
      movementType = 'STOCK_ADDITION';
    } else if (input.action === 'REDUCE') {
      delta = -input.quantity;
      movementType = 'STOCK_REDUCTION';
    } else {
      delta = input.quantity;
      movementType = 'MANUAL_ADJUSTMENT';
    }

    const nextStock = product.stock_qty + delta;
    if (nextStock < 0) {
      throw new BadRequestError(
        `Insufficient stock for '${product.name}' (${product.sku}). Available: ${product.stock_qty}, requested reduction: ${Math.abs(delta)}.`,
        'NEGATIVE_STOCK_FORBIDDEN'
      );
    }

    const updatedProduct = await tx.product.update({
      where: { id: product.id },
      data: { stockQty: nextStock },
    });

    const movement = await tx.stockMovement.create({
      data: {
        tenantId,
        productId: product.id,
        movementType,
        quantity: delta,
        balanceAfter: nextStock,
        referenceType: 'INVENTORY_MANUAL',
        referenceId: null,
        notes: input.notes ?? null,
        createdBy: userId,
      },
      include: {
        product: { select: { id: true, sku: true, name: true, unit: true } },
        createdByUser: { select: { id: true, fullName: true, username: true } },
      },
    });

    return {
      product: serializeProduct(updatedProduct),
      movement: {
        id: movement.id,
        movementType: movement.movementType,
        quantity: movement.quantity,
        balanceAfter: movement.balanceAfter,
        referenceType: movement.referenceType,
        referenceId: movement.referenceId,
        notes: movement.notes,
        createdAt: movement.createdAt,
        product: movement.product,
        createdBy: movement.createdByUser,
      },
    };
  });
}

export async function listStockMovementsByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    productId?: string;
    movementType?: StockMovementType;
    skip: number;
    limit: number;
  }
) {
  const where: Prisma.StockMovementWhereInput = {
    tenantId,
    ...(params.productId ? { productId: params.productId } : {}),
    ...(params.movementType ? { movementType: params.movementType } : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: params.skip,
      take: params.limit,
      include: {
        product: { select: { id: true, sku: true, name: true, unit: true } },
        createdByUser: { select: { id: true, fullName: true, username: true } },
      },
    }),
  ]);

  return {
    total,
    movements: rows.map((m) => ({
      id: m.id,
      productId: m.productId,
      movementType: m.movementType,
      quantity: m.quantity,
      balanceAfter: m.balanceAfter,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      notes: m.notes,
      createdAt: m.createdAt,
      product: m.product,
      createdBy: m.createdByUser,
    })),
  };
}

export async function getLowStockAlertProducts(prisma: PrismaClient, tenantId: string) {
  const rows = await prisma.product.findMany({
    where: {
      tenantId,
      isActive: true,
      stockQty: { lt: prisma.product.fields.minStockLevel },
    },
    orderBy: [{ stockQty: 'asc' }, { name: 'asc' }],
  });

  return rows.map(serializeProduct);
}

export async function updateMinStockThreshold(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  minStockLevel: number
) {
  const existing = await prisma.product.findFirst({
    where: { id: productId, tenantId },
  });
  if (!existing) return null;

  const updated = await prisma.product.update({
    where: { id: existing.id },
    data: { minStockLevel },
  });

  return serializeProduct(updated);
}
