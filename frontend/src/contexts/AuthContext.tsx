import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi, invitationApi, setCsrfToken } from '../services/api';
import type { AuthSessionPayload, AuthUser, TenantInfo } from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  tenant: TenantInfo | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  registerOwner: (payload: Parameters<typeof authApi.registerOwner>[0]) => Promise<void>;
  acceptInvitation: (payload: Parameters<typeof invitationApi.accept>[0]) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = (session: AuthSessionPayload) => {
    setUser(session.user);
    setTenant(session.tenant);
    setCsrfToken(session.csrfToken);
  };

  const clearSession = () => {
    setUser(null);
    setTenant(null);
    setCsrfToken(null);
  };

  const refreshSession = useCallback(async () => {
    try {
      const session = await authApi.me();
      applySession(session);
    } catch {
      clearSession();
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = async (identifier: string, password: string) => {
    const session = await authApi.login({ identifier, password });
    applySession(session);
  };

  const registerOwner = async (payload: Parameters<typeof authApi.registerOwner>[0]) => {
    const session = await authApi.registerOwner(payload);
    applySession(session);
  };

  const acceptInvitation = async (payload: Parameters<typeof invitationApi.accept>[0]) => {
    const session = await invitationApi.accept(payload);
    applySession(session);
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } finally {
      clearSession();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        tenant,
        isLoading,
        isAuthenticated: Boolean(user && tenant),
        login,
        registerOwner,
        acceptInvitation,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
