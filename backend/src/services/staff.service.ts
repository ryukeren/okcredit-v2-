import type { PrismaClient } from '@prisma/client';
import { listUsersByTenant, setStaffActiveStatus } from '../repositories/user.repository.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';

export async function getTenantTeamMembers(prisma: PrismaClient, tenantId: string) {
  return listUsersByTenant(prisma, tenantId);
}

export async function updateStaffMemberStatus(
  prisma: PrismaClient,
  tenantId: string,
  actingOwnerId: string,
  targetStaffId: string,
  isActive: boolean
) {
  if (actingOwnerId === targetStaffId) {
    throw new BadRequestError('Owners cannot deactivate their own account.', 'CANNOT_SELF_DEACTIVATE');
  }

  const updated = await setStaffActiveStatus(prisma, targetStaffId, tenantId, isActive);
  if (!updated) {
    throw new NotFoundError('Staff member not found in your workspace.', 'STAFF_NOT_FOUND');
  }
  return updated;
}
