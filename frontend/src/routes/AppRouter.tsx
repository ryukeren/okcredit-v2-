import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AppShell } from '../layouts/AppShell';
import { AcceptInvitePage } from '../pages/AcceptInvitePage';
import { AuditLogsPage } from '../pages/AuditLogsPage';
import { CustomerLedgerPage } from '../pages/CustomerLedgerPage';
import { CustomersPage } from '../pages/CustomersPage';
import { CustomerStatementPage } from '../pages/CustomerStatementPage';
import { DeliveriesPage } from '../pages/DeliveriesPage';
import { InventoryPage } from '../pages/InventoryPage';
import { LoginPage } from '../pages/LoginPage';
import { OrdersPage } from '../pages/OrdersPage';
import { OutstandingBalancesPage } from '../pages/OutstandingBalancesPage';
import { OverviewPage } from '../pages/OverviewPage';
import { PaymentDetailsPage } from '../pages/PaymentDetailsPage';
import { PaymentsPage } from '../pages/PaymentsPage';
import { ProductsPage } from '../pages/ProductsPage';
import { RecordPaymentPage } from '../pages/RecordPaymentPage';
import { RegisterOwnerPage } from '../pages/RegisterOwnerPage';
import { ReportsPage } from '../pages/ReportsPage';
import { SettingsPage } from '../pages/SettingsPage';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center">
      <div className="saas-card px-6 py-4 text-sm text-ink-secondary">
        Verifying workspace session...
      </div>
    </div>
  );
}

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <AppShell>{children}</AppShell>;
}

function OwnerOnlyLayout({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role !== 'OWNER') return <Navigate to="/overview" replace />;
  return <AppShell>{children}</AppShell>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (isAuthenticated) return <Navigate to="/overview" replace />;
  return <>{children}</>;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <LoginPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnlyRoute>
              <RegisterOwnerPage />
            </PublicOnlyRoute>
          }
        />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />

        <Route
          path="/overview"
          element={
            <ProtectedLayout>
              <OverviewPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/customers"
          element={
            <OwnerOnlyLayout>
              <CustomersPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/products"
          element={
            <OwnerOnlyLayout>
              <ProductsPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/inventory"
          element={
            <OwnerOnlyLayout>
              <InventoryPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/orders"
          element={
            <OwnerOnlyLayout>
              <OrdersPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/deliveries"
          element={
            <ProtectedLayout>
              <DeliveriesPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/payments"
          element={
            <OwnerOnlyLayout>
              <PaymentsPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/payments/new"
          element={
            <OwnerOnlyLayout>
              <RecordPaymentPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/payments/:id"
          element={
            <OwnerOnlyLayout>
              <PaymentDetailsPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/ledger"
          element={
            <OwnerOnlyLayout>
              <CustomerLedgerPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/customers/:customerId/ledger"
          element={
            <OwnerOnlyLayout>
              <CustomerLedgerPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/customers/:customerId/statement"
          element={
            <OwnerOnlyLayout>
              <CustomerStatementPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/outstanding"
          element={
            <OwnerOnlyLayout>
              <OutstandingBalancesPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/reports"
          element={
            <OwnerOnlyLayout>
              <ReportsPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <OwnerOnlyLayout>
              <AuditLogsPage />
            </OwnerOnlyLayout>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedLayout>
              <SettingsPage />
            </ProtectedLayout>
          }
        />

        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
