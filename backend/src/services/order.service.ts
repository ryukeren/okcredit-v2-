import type { OrderStatus, PrismaClient } from '@prisma/client';
import {
  cancelOrderTransaction,
  createOrderTransaction,
  findOrderDetailByIdAndTenant,
  listOrdersByTenant,
} from '../repositories/order.repository.js';
import { NotFoundError } from '../utils/errors.js';
import type { CancelOrderInput, CreateOrderInput } from '../validators/order.validators.js';

export async function createOrder(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateOrderInput
) {
  return createOrderTransaction(prisma, tenantId, userId, input);
}

export async function listOrders(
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
  return listOrdersByTenant(prisma, tenantId, params);
}

export async function getOrderDetails(
  prisma: PrismaClient,
  orderId: string,
  tenantId: string
) {
  const order = await findOrderDetailByIdAndTenant(prisma, orderId, tenantId);
  if (!order) {
    throw new NotFoundError('Order not found in your workspace.', 'ORDER_NOT_FOUND');
  }
  return order;
}

export async function cancelOrder(
  prisma: PrismaClient,
  orderId: string,
  tenantId: string,
  userId: string,
  input: CancelOrderInput
) {
  return cancelOrderTransaction(prisma, orderId, tenantId, userId, input);
}
