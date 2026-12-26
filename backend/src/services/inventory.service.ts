import type { PrismaClient, StockMovementType } from '@prisma/client';
import {
  getLowStockAlertProducts,
  listStockMovementsByTenant,
  recordManualStockMovement,
  updateMinStockThreshold,
} from '../repositories/inventory.repository.js';
import { NotFoundError } from '../utils/errors.js';
import type { StockMovementActionInput } from '../validators/inventory.validators.js';

export async function adjustInventoryStock(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: StockMovementActionInput
) {
  return recordManualStockMovement(prisma, tenantId, userId, input);
}

export async function listInventoryMovements(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    productId?: string;
    movementType?: StockMovementType;
    skip: number;
    limit: number;
  }
) {
  return listStockMovementsByTenant(prisma, tenantId, params);
}

export async function listLowStockAlerts(prisma: PrismaClient, tenantId: string) {
  return getLowStockAlertProducts(prisma, tenantId);
}

export async function setProductMinThreshold(
  prisma: PrismaClient,
  productId: string,
  tenantId: string,
  minStockLevel: number
) {
  const updated = await updateMinStockThreshold(prisma, productId, tenantId, minStockLevel);
  if (!updated) {
    throw new NotFoundError('Product not found in your workspace.', 'PRODUCT_NOT_FOUND');
  }
  return updated;
}
