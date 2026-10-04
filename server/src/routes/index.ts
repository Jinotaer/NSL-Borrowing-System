import { Router } from 'express';
import { AuthController } from '../controllers/AuthController';
import { BorrowingController } from '../controllers/BorrowingController';
import { EquipmentController } from '../controllers/EquipmentController';
import { QRController } from '../controllers/QRController';
import {
  UserController, InventoryController, ReportController,
  AuditController, SyncController, SettingsController, BackupController,
} from '../controllers/MiscControllers';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import { validate } from '../middleware/validate.middleware';
import { loginLimiter, passwordResetLimiter } from '../middleware/rateLimit.middleware';
import { loginSchema, createUserSchema, forgotPasswordSchema, resetPasswordSchema, verifyResetCodeSchema, updateUserSchema } from '../validators/auth.validator';
import { createEquipmentSchema, qrLookupSchema } from '../validators/equipment.validator';
import { createBorrowingSchema, createReturnSchema } from '../validators/borrowing.validator';

export const router = Router();

// Public
router.post('/auth/login', loginLimiter, validate(loginSchema), AuthController.login);
router.post('/auth/forgot-password', passwordResetLimiter, validate(forgotPasswordSchema), AuthController.forgotPassword);
router.post('/auth/verify-reset-code', passwordResetLimiter, validate(verifyResetCodeSchema), AuthController.verifyResetCode);
router.post('/auth/reset-password', passwordResetLimiter, validate(resetPasswordSchema), AuthController.resetPassword);

// Authenticated
router.use(authenticate);
router.post('/auth/logout', AuthController.logout);
router.get('/auth/me', AuthController.me);

// Borrowing & returns (STAFF + ADMIN)
router.post('/borrowings', requireRole('STAFF', 'ADMIN'), validate(createBorrowingSchema), BorrowingController.create);
router.get('/borrowings/active', requireRole('STAFF', 'ADMIN'), BorrowingController.active);
router.get('/borrowings/overdue', requireRole('STAFF', 'ADMIN'), BorrowingController.overdue);
router.get('/borrowings/:transactionId', requireRole('STAFF', 'ADMIN'), BorrowingController.getOne);
router.post('/borrowings/:transactionId/returns', requireRole('STAFF', 'ADMIN'), validate(createReturnSchema), BorrowingController.returnItems);

// Inventory reads (STAFF + ADMIN)
router.get('/equipment', requireRole('STAFF', 'ADMIN'), EquipmentController.list);
router.get('/equipment/:id/units', requireRole('STAFF', 'ADMIN'), EquipmentController.unitsOf);
router.get('/equipment/units/qr/:qrCode', requireRole('STAFF', 'ADMIN'), validate(qrLookupSchema), QRController.lookup);
router.get('/qr/:qrCode/label', requireRole('STAFF', 'ADMIN'), QRController.label);
router.get('/inventory/overview', requireRole('STAFF', 'ADMIN'), InventoryController.overview);
router.get('/inventory/:id/movements', requireRole('STAFF', 'ADMIN'), InventoryController.movements);

// Equipment management (ADMIN only)
router.post('/equipment', requireRole('ADMIN'), validate(createEquipmentSchema), EquipmentController.create);
router.patch('/equipment/:id/archive', requireRole('ADMIN'), EquipmentController.archive);
router.post('/equipment/:id/units', requireRole('ADMIN'), EquipmentController.addUnit);

// Reports (role-scoped: staff see operational, admin see all incl. audit)
router.get('/reports/summary', requireRole('STAFF', 'ADMIN'), ReportController.summary);
router.get('/reports/most-borrowed', requireRole('STAFF', 'ADMIN'), ReportController.mostBorrowed);
router.get('/reports/overdue', requireRole('STAFF', 'ADMIN'), ReportController.overdue);
router.get('/reports/borrowing-history', requireRole('ADMIN'), ReportController.excel);

// Admin-only
router.post('/users', requireRole('ADMIN'), validate(createUserSchema), UserController.create);
router.get('/users', requireRole('ADMIN'), UserController.list);
router.put('/users/:id', requireRole('ADMIN'), validate(updateUserSchema), UserController.update);
router.patch('/users/:id/active', requireRole('ADMIN'), UserController.setActive);
router.get('/audit', requireRole('ADMIN'), AuditController.list);
router.get('/settings', requireRole('ADMIN'), SettingsController.get);
router.put('/settings/:key', requireRole('ADMIN'), SettingsController.update);
router.get('/sync/status', requireRole('ADMIN'), SyncController.status);
router.post('/sync/retry', requireRole('ADMIN'), SyncController.retry);
router.post('/sync/tick', requireRole('ADMIN'), SyncController.tick);
router.post('/backups', requireRole('ADMIN'), BackupController.run);
router.get('/backups', requireRole('ADMIN'), BackupController.list);

// Health (authenticated lightness probe; unauthenticated /health at app level)
router.get('/health', (_req, res) => res.json({ success: true, data: { ok: true } }));
