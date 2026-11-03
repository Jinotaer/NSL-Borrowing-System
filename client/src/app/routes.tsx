import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthLayout } from '../layouts/AuthLayout';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { SetupGate, ProtectedRoute, RoleRoute } from './guards';
import { LoginPage } from '../pages/auth/LoginPage';
import { CreateAccountPage } from '../pages/auth/CreateAccountPage';
import { SetupPage } from '../pages/auth/SetupPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { BorrowPage } from '../pages/borrowing/BorrowPage';
import { BorrowDetailPage } from '../pages/borrowing/BorrowDetailPage';
import { BatchDetailPage } from '../pages/borrowing/BatchDetailPage';
import { ReturnsPage } from '../pages/returns/ReturnsPage';
import { InventoryPage } from '../pages/inventory/InventoryPage';
import { ChemicalUsagePage } from '../pages/chemicals/ChemicalUsagePage';
import { ReportsPage } from '../pages/reports/ReportsPage';
import { SemestersPage } from '../pages/semesters/SemestersPage';
import { AuditPage } from '../pages/audit/AuditPage';
import { UsersPage } from '../pages/users/UsersPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { SyncPage } from '../pages/sync/SyncPage';
import { BackupPage } from '../pages/backup/BackupPage';

// A dev-only showcase for the interactive illustration. The dynamic import
// sits in a dead branch during production builds, so neither the page nor its
// raw SVG asset enters the shipped bundle.
function IllustrationFallback() {
  return (
    <main
      style={{
        display: 'grid',
        minHeight: '100vh',
        placeItems: 'center',
        background: '#F8F7F3',
        color: '#1E3157',
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
      }}
    >
      Loading illustration…
    </main>
  );
}

const previewRoutes = import.meta.env.DEV
  ? [
      {
        path: '/illustration',
        HydrateFallback: IllustrationFallback,
        lazy: async () => {
          const { HeroPreviewPage } = await import('../pages/illustration/HeroPreviewPage');
          return { Component: HeroPreviewPage };
        },
      },
    ]
  : [];

// SetupGate wraps every route: on a fresh database it funnels any URL to the
// one-time /setup screen, and after bootstrap it keeps /setup unreachable.
export const router = createBrowserRouter([
  ...previewRoutes,
  {
    element: <SetupGate />,
    children: [
      { element: <AuthLayout />, children: [
        { path: '/login', element: <LoginPage /> },
        { path: '/register', element: <CreateAccountPage /> },
        { path: '/setup', element: <SetupPage /> },
      ] },
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <DashboardLayout />,
            children: [
              { path: '/', element: <Navigate to="/dashboard" replace /> },
              { path: '/dashboard', element: <DashboardPage /> },
              { path: '/borrow', element: <BorrowPage /> },
              // Static segment first: "batches" must not be read as a transactionId.
              { path: '/borrow/batches/:batchId', element: <BatchDetailPage /> },
              { path: '/borrow/:transactionId', element: <BorrowDetailPage /> },
              { path: '/returns', element: <ReturnsPage /> },
              { path: '/returns/:transactionId', element: <ReturnsPage /> },
              // Consumables: one-way usage, no due date or return step.
              { path: '/chemical-usage', element: <ChemicalUsagePage /> },
              // Single inventory view over both registries, with a registry filter.
              { path: '/inventory', element: <InventoryPage /> },
              { path: '/semesters', element: <SemestersPage /> },
              { path: '/reports', element: <ReportsPage /> },
              // Personal settings are available to every signed-in role; the page
              // hides system configuration unless the user is an ADMIN.
              { path: '/settings', element: <SettingsPage /> },
              { element: <RoleRoute roles={['ADMIN']} />, children: [
                { path: '/audit', element: <AuditPage /> },
                { path: '/sync', element: <SyncPage /> },
                { path: '/backup', element: <BackupPage /> },
                { path: '/users', element: <UsersPage /> },
              ]},
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);
