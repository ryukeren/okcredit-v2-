import type { PrismaClient } from '@prisma/client';
import {
  createCustomerRecord,
  deleteCustomerIfSafe,
  findCustomerDetailByIdAndTenant,
  listCustomersByTenant,
  setCustomerActiveStatus,
  updateCustomerRecord,
  type CustomerListParams,
} from '../repositories/customer.repository.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import type { CreateCustomerInput, UpdateCustomerInput } from '../validators/customer.validators.js';

export async function listCustomers(
  prisma: PrismaClient,
  tenantId: string,
  params: CustomerListParams
) {
  return listCustomersByTenant(prisma, tenantId, params);
}

export async function getCustomerDetails(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string
) {
  const customer = await findCustomerDetailByIdAndTenant(prisma, customerId, tenantId);
  if (!customer) {
    throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
  }
  return customer;
}

export async function createCustomer(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
  input: CreateCustomerInput
) {
  return createCustomerRecord(prisma, tenantId, userId, input);
}

export async function updateCustomer(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string,
  userId: string,
  input: UpdateCustomerInput
) {
  const updated = await updateCustomerRecord(prisma, customerId, tenantId, userId, input);
  if (!updated) {
    throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
  }
  return updated;
}

export async function toggleCustomerStatus(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string,
  isActive: boolean
) {
  const updated = await setCustomerActiveStatus(prisma, customerId, tenantId, isActive);
  if (!updated) {
    throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
  }
  return updated;
}

export async function removeCustomer(
  prisma: PrismaClient,
  customerId: string,
  tenantId: string
) {
  const result = await deleteCustomerIfSafe(prisma, customerId, tenantId);
  if (result.kind === 'NOT_FOUND') {
    throw new NotFoundError('Customer not found in your workspace.', 'CUSTOMER_NOT_FOUND');
  }
  if (result.kind === 'HAS_ORDERS') {
    throw new ConflictError(
      `Cannot delete customer with ${result.orderCount} historical order(s). Deactivate/archive the customer instead.`,
      'CUSTOMER_HAS_ORDERS'
    );
  }
  if (result.kind === 'HAS_FINANCIAL_HISTORY') {
    throw new ConflictError(
      'Cannot delete customer with immutable ledger or payment history. Deactivate/archive the customer instead.',
      'CUSTOMER_HAS_FINANCIAL_HISTORY'
    );
  }
}
