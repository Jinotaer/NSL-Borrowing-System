import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthLayout } from '../layouts/AuthLayout';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { ProtectedRoute, RoleRoute } from './guards';
import { LoginPage } from '../pages/auth/LoginPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { BorrowPage } from '../pages/borrowing/BorrowPage';
import { BorrowDetailPage } from '../pages/borrowing/BorrowDetailPage';
import { ReturnsPage } from '../pages/returns/ReturnsPage';
import { InventoryPage } from '../pages/inventory/InventoryPage';
import { EquipmentDetailPage } from '../pages/inventory/EquipmentDetailPage';
import { ReportsPage } from '../pages/reports/ReportsPage';
import { AuditPage } from '../pages/audit/AuditPage';
import { UsersPage } from '../pages/users/UsersPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { SyncPage } from '../pages/sync/SyncPage';

export const router = createBrowserRouter([
  { element: <AuthLayout />, children: [{ path: '/login', element: <LoginPage /> }] },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <DashboardLayout />,
        children: [
          { path: '/', element: <Navigate to="/dashboard" replace /> },
          { path: '/dashboard', element: <DashboardPage /> },
          { path: '/borrow', element: <BorrowPage /> },
          { path: '/borrow/:transactionId', element: <BorrowDetailPage /> },
          { path: '/returns', element: <ReturnsPage /> },
          { path: '/returns/:transactionId', element: <ReturnsPage /> },
          { path: '/inventory', element: <InventoryPage /> },
          { path: '/inventory/:equipmentId', element: <EquipmentDetailPage /> },
          { path: '/reports', element: <ReportsPage /> },
          { element: <RoleRoute roles={['ADMIN']} />, children: [
            { path: '/audit', element: <AuditPage /> },
            { path: '/sync', element: <SyncPage /> },
            { path: '/users', element: <UsersPage /> },
            { path: '/settings', element: <SettingsPage /> },
          ]},
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
]);
