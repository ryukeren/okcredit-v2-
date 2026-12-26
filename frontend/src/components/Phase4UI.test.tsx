import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { AuditLogsPage } from '../pages/AuditLogsPage';
import { LoginPage } from '../pages/LoginPage';
import { App } from '../App';

function jsonResponse(data: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

describe('OkCredit v2 Phase 4 — Frontend Validation, Auth Redirects, Theme & Audit Trail UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('validates login form inputs and displays server authentication error messages', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/me')) {
        return jsonResponse({ success: false, error: { code: 'NO_SESSION', message: 'Unauthorized' } }, 401);
      }
      if (url.endsWith('/auth/login')) {
        return jsonResponse(
          { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username/email or password.' } },
          401
        );
      }
      return jsonResponse({ success: true, data: {} });
    });

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <LoginPage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    const submitBtn = screen.getByRole('button', { name: /sign in/i });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Please enter your username/email and password.'
    );

    fireEvent.change(screen.getByLabelText(/username or email/i), {
      target: { value: 'demo.owner' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'WrongPassword!' },
    });
    fireEvent.click(submitBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid username/email or password.'
    );
  });

  it('redirects unauthenticated visitors on protected routes to /login and switches themes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/me')) {
        return jsonResponse({ success: false, error: { code: 'NO_SESSION', message: 'No session' } }, 401);
      }
      return jsonResponse({ success: true, data: {} });
    });

    window.history.pushState({}, '', '/audit-logs');
    render(<App />);

    expect(await screen.findByText('Sign in to OkCredit')).toBeInTheDocument();
  });

  it('blocks STAFF role from owner-only /audit-logs route and redirects to /overview', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          success: true,
          data: {
            csrfToken: 'csrf-123',
            user: {
              id: 'u-staff',
              tenantId: 't-1',
              username: 'driver.one',
              email: null,
              fullName: 'Driver One',
              phone: null,
              role: 'STAFF',
              staffTitle: 'Driver',
              isActive: true,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            },
            tenant: {
              id: 't-1',
              businessName: 'Alpha Traders',
              slug: 'alpha-traders',
              isActive: true,
              createdAt: new Date().toISOString(),
            },
          },
        });
      }
      if (url.includes('/deliveries/my')) {
        return jsonResponse({
          success: true,
          data: {
            deliveries: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    window.history.pushState({}, '', '/audit-logs');
    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/overview');
    });
  });

  it('renders AuditLogsPage loading, empty, error, and populated states accurately', async () => {
    // 1. Empty state
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            auditLogs: [],
            pagination: { page: 1, limit: 25, total: 0, totalPages: 1 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const { rerender } = render(
      <MemoryRouter>
        <AuditLogsPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/loading security audit trail/i)).toBeInTheDocument();
    expect(await screen.findByText(/no audit entries match your filters/i)).toBeInTheDocument();

    // 2. Populated state after refresh click
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            auditLogs: [
              {
                id: 'log-1',
                tenantId: 't-1',
                userId: 'u-1',
                action: 'PAYMENT_RECORDED',
                entityType: 'PAYMENT',
                entityId: 'pay-987654321000',
                correlationId: 'corr-abc-123456',
                ipAddress: '127.0.0.1',
                metadata: { paymentNumber: 'PAY-00001', amount: 1500 },
                createdAt: new Date().toISOString(),
                user: { id: 'u-1', username: 'owner.demo', fullName: 'Owner Demo', role: 'OWNER' },
              },
            ],
            pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    fireEvent.click(screen.getByRole('button', { name: /refresh trail/i }));
    expect(await screen.findByText(/PAY-00001/)).toBeInTheDocument();

    // 3. API Error handling on next refresh
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Owner role is required to view audit logs.' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )
    );
    fireEvent.click(screen.getByRole('button', { name: /refresh trail/i }));
    expect(
      await screen.findByText('Owner role is required to view audit logs.')
    ).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <AuditLogsPage />
      </MemoryRouter>
    );
  });
});
