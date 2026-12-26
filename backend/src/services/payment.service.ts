import type { PaymentMethod, PrismaClient } from '@prisma/client';
import {
  allocateExistingPaymentTransaction,
  findPaymentDetailByIdAndTenant,
  listPaymentsByTenant,
  recordPaymentTransaction,
} from '../repositories/payment.repository.js';
import { NotFoundError } from '../utils/errors.js';
import type { AllocatePaymentInput, RecordPaymentInput } from '../validators/payment.validators.js';

export async function recordPayment(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: RecordPaymentInput
) {
  return recordPaymentTransaction(prisma, tenantId, userId, input);
}

export async function listPayments(
  prisma: PrismaClient,
  tenantId: string,
  params: {
    customerId?: string;
    paymentMethod?: PaymentMethod;
    search?: string;
    dateFrom?: Date;
    dateTo?: Date;
    skip: number;
    limit: number;
  }
) {
  return listPaymentsByTenant(prisma, tenantId, params);
}

export async function getPaymentDetails(
  prisma: PrismaClient,
  paymentId: string,
  tenantId: string
) {
  const payment = await findPaymentDetailByIdAndTenant(prisma, paymentId, tenantId);
  if (!payment) {
    throw new NotFoundError('Payment not found in your workspace.', 'PAYMENT_NOT_FOUND');
  }
  return payment;
}

export async function allocateExistingPayment(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  paymentId: string,
  input: AllocatePaymentInput
) {
  return allocateExistingPaymentTransaction(prisma, tenantId, userId, paymentId, input);
}
