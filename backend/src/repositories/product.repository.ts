import { Prisma, type PrismaClient } from '@prisma/client';
import type { CreateProductInput, UpdateProductInput } from '../validators/product.validators.js';
import { decimalToNumber, toDecimal } from '../utils/pagination.js';

export interface ProductListParams {
  search?: string;
  category?: string;
  status?: 'all' | 'active' | 'inactive';
  lowStockOnly?: boolean;
  sortBy?: 'name' | 'sku' | 'sellingPrice' | 'stockQty' | 'createdAt';
  sortDir?: 'asc' | 'desc';
  skip: number;
  limit: number;
}

export function serializeProduct(row: {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  description: string | null;
  category: string | null;
  unit: string;
  sellingPrice: Prisma.Decimal;
  costPrice: Prisma.Decimal;
  stockQty: number;
  minStockLevel: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    tenantId: row.tenantId,
    sku: row.sku,
    name: row.name,
    description: row.description,
    category: row.category,
    unit: row.unit,
    sellingPrice: decimalToNumber(row.sellingPrice),
    costPrice: decimalToNumber(row.costPrice),
    stockQty: row.stockQty,
    minStockLevel: row.minStockLevel,
    isLowStock: row.stockQty < row.minStockLevel,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listProductsByTenant(
  prisma: PrismaClient,
  tenantId: string,
  params: ProductListParams
) {
  const where: Prisma.ProductWhereInput = {
    tenantId,
    ...(params.status === 'active'
      ? { isActive: true }
      : params.status === 'inactive'
        ? { isActive: false }
        : {}),
    ...(params.category && params.category !== 'ALL'
      ? { category: params.category }
      : {}),
    ...(params.lowStockOnly ? { stockQty: { lt: prisma.product.fields.minStockLevel } } : {}),
    ...(params.search
      ? {
          OR: [
            { sku: { contains: params.search, mode: 'insensitive' } },
            { name: { contains: params.search, mode: 'insensitive' } },
            { category: { contains: params.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const orderByField = params.sortBy ?? 'name';
  const orderDir = params.sortDir ?? 'asc';

  const [total, rows] = await prisma.$transaction([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy: { [orderByField]: orderDir },
      skip: params.skip,
      take: params.limit,
    }),
  ]);

  return {
    total,
    products: rows.map(serializeProduct),
  };
}

export async function listProductCategoriesByTenant(prisma: PrismaClient, tenantId: string) {
  const rows = await prisma.product.findMany({
    where: { tenantId, category: { not: null } },
    select: { category: true },
    distinct: ['category'],
    orderBy: { category: 'asc' },
  });

  return rows.map((r) => r.category).filter((c): c is string => Boolean(c));
}

export async function findProductDetailByIdAndTenant(
  prisma: PrismaClient,
  productId: string,
  tenantId: string
) {
  const product = await prisma.product.findFirst({
    where: { id: productId, tenantId },
    include: {
      stockMovements: {
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          createdByUser: {
            select: { id: true, fullName: true, username: true },
          },
        },
      },
      _count: { select: { orderItems: true } },
    },
  });

  if (!product) return null;

  return {
    ...serializeProduct(product),
    orderItemCount: product._count.orderItems,
    recentMovements: product.stockMovements.map((m) => ({
      id: m.id,
      movementType: m.movementType,
      quantity: m.quantity,
      balanceAfter: m.balanceAfter,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      notes: m.notes,
      createdAt: m.createdAt,
      createdBy: m.createdByUser,
    })),
  };
}

export async function createProductWithInitialStock(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateProductInput
) {
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        tenantId,
        sku: input.sku,
        name: input.name,
        description: input.description ?? null,
        category: input.category ?? null,
        unit: input.unit,
        sellingPrice: toDecimal(input.sellingPrice),
        costPrice: toDecimal(input.costPrice),
        stockQty: input.initialStock,
        minStockLevel: input.minStockLevel,
        isActive: input.isActive,
      },
    });

    if (input.initialStock > 0) {
      await tx.stockMovement.create({
        data: {
          tenantId,
          productId: product.id,
          movementType: 'INITIAL_STOCK',
          quantity: input.initialStock,
          balanceAfter: input.initialStock,
          referenceType: 'PRODUCT_INIT',
          referenceId: product.id,
          notes: input.initialNotes ?? 'Initial opening stock',
          createdBy: userId,
        },
      });
    }

    return serializeProduct(product);
  });
}

export async function updateProductMetadata(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  input: UpdateProductInput
) {
  const existing = await prisma.product.findFirst({
    where: { id: productId, tenantId },
  });
  if (!existing) return null;

  const updated = await prisma.product.update({
    where: { id: existing.id },
    data: {
      sku: input.sku,
      name: input.name,
      description: input.description ?? null,
      category: input.category ?? null,
      unit: input.unit,
      sellingPrice: toDecimal(input.sellingPrice),
      costPrice: toDecimal(input.costPrice),
      minStockLevel: input.minStockLevel,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  return serializeProduct(updated);
}

export async function setProductActiveStatus(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  isActive: boolean
) {
  const existing = await prisma.product.findFirst({
    where: { id: productId, tenantId },
  });
  if (!existing) return null;

  const updated = await prisma.product.update({
    where: { id: existing.id },
    data: { isActive },
  });

  return serializeProduct(updated);
}

export async function deleteProductIfSafe(
  prisma: PrismaClient,
  productId: string,
  tenantId: string
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.product.findFirst({
      where: { id: productId, tenantId },
      include: {
        _count: { select: { orderItems: true } },
      },
    });
    if (!existing) return { kind: 'NOT_FOUND' as const };
    if (existing._count.orderItems > 0) {
      return { kind: 'HAS_ORDERS' as const };
    }

    await tx.stockMovement.deleteMany({
      where: { tenantId, productId: existing.id },
    });
    await tx.product.delete({ where: { id: existing.id } });
    return { kind: 'DELETED' as const };
  });
}
