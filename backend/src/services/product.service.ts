import type { PrismaClient } from '@prisma/client';
import {
  createProductWithInitialStock,
  deleteProductIfSafe,
  findProductDetailByIdAndTenant,
  listProductCategoriesByTenant,
  listProductsByTenant,
  setProductActiveStatus,
  updateProductMetadata,
  type ProductListParams,
} from '../repositories/product.repository.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import type { CreateProductInput, UpdateProductInput } from '../validators/product.validators.js';

export async function listProducts(
  prisma: PrismaClient,
  tenantId: string,
  params: ProductListParams
) {
  const [listData, categories] = await Promise.all([
    listProductsByTenant(prisma, tenantId, params),
    listProductCategoriesByTenant(prisma, tenantId),
  ]);
  return { ...listData, categories };
}

export async function getProductDetails(
  prisma: PrismaClient,
  productId: string,
  tenantId: string
) {
  const product = await findProductDetailByIdAndTenant(prisma, productId, tenantId);
  if (!product) {
    throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
  }
  return product;
}

export async function createProduct(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateProductInput
) {
  try {
    return await createProductWithInitialStock(prisma, tenantId, userId, input);
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === 'P2002') {
      throw new ConflictError(
        `SKU '${input.sku}' already exists in your catalog.`,
        'DUPLICATE_SKU'
      );
    }
    throw err;
  }
}

export async function updateProduct(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  input: UpdateProductInput
) {
  try {
    const updated = await updateProductMetadata(prisma, productId, tenantId, input);
    if (!updated) {
      throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
    }
    return updated;
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === 'P2002') {
      throw new ConflictError(
        `SKU '${input.sku}' already belongs to another product in your catalog.`,
        'DUPLICATE_SKU'
      );
    }
    throw err;
  }
}

export async function toggleProductStatus(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  isActive: boolean
) {
  const updated = await setProductActiveStatus(prisma, productId, tenantId, isActive);
  if (!updated) {
    throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
  }
  return updated;
}

export async function removeProduct(
  prisma: PrismaClient,
  productId: string,
  tenantId: string
) {
  const result = await deleteProductIfSafe(prisma, productId, tenantId);
  if (result.kind === 'NOT_FOUND') {
    throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
  }
  if (result.kind === 'HAS_ORDERS') {
    throw new ConflictError(
      'Cannot delete product referenced by historical order items. Deactivate/archive the product instead.',
      'PRODUCT_HAS_ORDERS'
    );
  }
}
