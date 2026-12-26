export type UserRole = 'OWNER' | 'STAFF';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface AuthUser {
  id: string;
  tenantId: string;
  username: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  role: UserRole;
  staffTitle: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface TenantInfo {
  id: string;
  businessName: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
}

export interface AuthSessionPayload {
  user: AuthUser;
  tenant: TenantInfo;
  csrfToken: string;
  expiresAt?: string;
}

export interface InvitationRecord {
  id: string;
  inviteeName: string;
  inviteeEmail: string | null;
  inviteePhone: string | null;
  staffTitle: string;
  role: UserRole;
  status: InvitationStatus;
  effectiveStatus: InvitationStatus;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  invitedBy: {
    id: string;
    fullName: string;
    username: string;
  };
  acceptedBy: {
    id: string;
    fullName: string;
    username: string;
    isActive: boolean;
  } | null;
}

export interface InvitationPreview {
  businessName: string;
  inviteeName: string;
  inviteeEmail: string | null;
  inviteePhone: string | null;
  staffTitle: string;
  expiresAt: string;
}

export interface HealthData {
  status: string;
  service: string;
  phase: string;
  database: string;
  timestamp: string;
}
