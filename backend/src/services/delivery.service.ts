import type { DeliveryStatus, PrismaClient, UserRole } from '@prisma/client';
import {
  assignDeliveryStaffTransaction,
  findDeliveryByIdScoped,
  listDeliveriesByTenant,
  listDeliveriesForStaffMember,
  rescheduleFailedDeliveryTransaction,
  transitionDeliveryStatusTransaction,
} from '../repositories/delivery.repository.js';
import { NotFoundError } from '../utils/errors.js';
import type {
  AssignDeliveryInput,
  RescheduleDeliveryInput,
  UpdateDeliveryStatusInput,
} from '../validators/delivery.validators.js';

export async function listOwnerDeliveries(
  prisma: PrismaClient,
  tenantId: string,
  params: { status?: DeliveryStatus; assignedStaffId?: string; search?: string; skip: number; limit: number }
) {
  return listDeliveriesByTenant(prisma, tenantId, params);
}

export async function listMyAssignedDeliveries(
  prisma: PrismaClient,
  tenantId: string,
  staffUserId: string,
  params: { status?: DeliveryStatus; skip: number; limit: number }
) {
  return listDeliveriesForStaffMember(prisma, tenantId, staffUserId, params);
}

export async function getDeliveryDetails(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  actor: { userId: string; role: UserRole }
) {
  const delivery = await findDeliveryByIdScoped(prisma, deliveryId, tenantId, actor);
  if (!delivery) {
    throw new NotFoundError('Delivery not found in your workspace.', 'DELIVERY_NOT_FOUND');
  }
  return delivery;
}

export async function assignDeliveryStaff(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  input: AssignDeliveryInput
) {
  return assignDeliveryStaffTransaction(prisma, deliveryId, tenantId, input.assignedStaffId, {
    scheduledAt: input.scheduledAt,
    notes: input.notes,
  });
}

export async function rescheduleDelivery(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  input: RescheduleDeliveryInput
) {
  return rescheduleFailedDeliveryTransaction(prisma, deliveryId, tenantId, input);
}

export async function updateDeliveryStatus(
  prisma: PrismaClient,
  deliveryId: string,
  tenantId: string,
  actor: { userId: string; role: UserRole },
  input: UpdateDeliveryStatusInput
) {
  return transitionDeliveryStatusTransaction(
    prisma,
    deliveryId,
    tenantId,
    actor,
    input.deliveryStatus,
    input.notes
  );
}
