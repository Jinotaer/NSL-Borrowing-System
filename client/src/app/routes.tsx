import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthLayout } from '../layouts/AuthLayout';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { ProtectedRoute, RoleRoute } from './guards';
import { LoginPage } from '../pages/auth/LoginPage';
import { CreateAccountPage } from '../pages/auth/CreateAccountPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { BorrowPage } from '../pages/borrowing/BorrowPage';
import { BorrowDetailPage } from '../pages/borrowing/BorrowDetailPage';
import { BatchDetailPage } from '../pages/borrowing/BatchDetailPage';
import { ReturnsPage } from '../pages/returns/ReturnsPage';
import { InventoryPage } from '../pages/inventory/InventoryPage';
import { ReportsPage } from '../pages/reports/ReportsPage';
import { AuditPage } from '../pages/audit/AuditPage';
import { UsersPage } from '../pages/users/UsersPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { SyncPage } from '../pages/sync/SyncPage';

export const router = createBrowserRouter([
  { element: <AuthLayout />, children: [
    { path: '/login', element: <LoginPage /> },
    { path: '/register', element: <CreateAccountPage /> },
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
          // Single inventory view over both registries, with a registry filter.
          { path: '/inventory', element: <InventoryPage /> },
          { path: '/reports', element: <ReportsPage /> },
          // Personal settings are available to every signed-in role; the page
          // hides system configuration unless the user is an ADMIN.
          { path: '/settings', element: <SettingsPage /> },
          { element: <RoleRoute roles={['ADMIN']} />, children: [
            { path: '/audit', element: <AuditPage /> },
            { path: '/sync', element: <SyncPage /> },
            { path: '/users', element: <UsersPage /> },
          ]},
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
]);