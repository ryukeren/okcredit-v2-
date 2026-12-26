import type { UserRole } from '@prisma/client';

export interface AuthenticatedContext {
  userId: string;
  tenantId: string;
  role: UserRole;
  sessionId: string;
  csrfToken: string;
  user: {
    id: string;
    username: string;
    email: string | null;
    fullName: string;
    phone: string | null;
    role: UserRole;
    staffTitle: string | null;
    isActive: boolean;
    lastLoginAt: Date | null;
    createdAt: Date;
  };
  tenant: {
    id: string;
    businessName: string;
    slug: string;
    isActive: boolean;
    createdAt: Date;
  };
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
      tenantId?: string;
      correlationId?: string;
    }
  }
}
