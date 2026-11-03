import { Router } from 'express';
import { AuthController } from '../controllers/AuthController';
import { BorrowingController } from '../controllers/BorrowingController';
import { EquipmentController } from '../controllers/EquipmentController';
import { ApparatusController, ApparatusCategoryController, InventoryItemsController } from '../controllers/ApparatusController';
import { ChemicalController } from '../controllers/ChemicalController';
import { InventoryImportController } from '../controllers/InventoryImportController';
import { BackupController } from '../controllers/BackupController';
import {
  UserController, InventoryController, ReportController, SemesterController,
  AuditController, SyncController, SettingsController,
} from '../controllers/MiscControllers';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import { validate } from '../middleware/validate.middleware';
import { loginLimiter, setupLimiter, registrationLimiter, passwordChangeLimiter } from '../middleware/rateLimit.middleware';
import { loginSchema, registerSchema, setupSchema, createUserSchema, resetUserPasswordSchema, updateUserSchema, updateOwnProfileSchema, changePasswordSchema, setUserActiveSchema } from '../validators/auth.validator';
import { createEquipmentSchema, createApparatusSchema, createApparatusCategorySchema, addUnitsSchema, verifyOpeningSchema, updateRegistryItemSchema, barcodeLookupSchema } from '../validators/equipment.validator';
import { createBorrowingSchema, createReturnSchema } from '../validators/borrowing.validator';
import {
  createChemicalSchema, updateChemicalSchema, receiveChemicalSchema, adjustChemicalSchema, useChemicalSchema,
} from '../validators/chemical.validator';
import { inventoryImportSchema } from '../validators/import.validator';
import { createSemesterSchema, updateSemesterSchema } from '../validators/semester.validator';
import { restoreBackupSchema } from '../validators/backup.validator';

export const router = Router();

// Public. Setup is the one-time bootstrap that creates the first ADMIN; it
// self-disables as soon as any user exists. Registration is refused while the
// database is still empty so a public request cannot steal the first account.
router.get('/auth/setup-status', AuthController.setupStatus);
router.post('/auth/setup', setupLimiter, validate(setupSchema), AuthController.setup);
router.post('/auth/login', loginLimiter, validate(loginSchema), AuthController.login);
router.post('/auth/register', registrationLimiter, validate(registerSchema), AuthController.register);

// Authenticated
router.use(authenticate);
router.post('/auth/logout', AuthController.logout);
router.get('/auth/me', AuthController.me);
router.post('/auth/change-password', passwordChangeLimiter, requireRole('STAFF', 'ADMIN'), validate(changePasswordSchema), AuthController.changePassword);
// Self-service profile. Declared before /users/:id so "me" is never an id.
router.put('/users/me', requireRole('STAFF', 'ADMIN'), validate(updateOwnProfileSchema), UserController.updateMe);

// Semester calendar (STAFF + ADMIN). Borrowing is refused until a semester
// covers today; only an ADMIN may delete one or edit it after it starts.
router.get('/semesters', requireRole('STAFF', 'ADMIN'), SemesterController.list);
router.get('/semesters/current', requireRole('STAFF', 'ADMIN'), SemesterController.current);
router.post('/semesters', requireRole('STAFF', 'ADMIN'), validate(createSemesterSchema), SemesterController.create);
router.put('/semesters/:semesterId', requireRole('STAFF', 'ADMIN'), validate(updateSemesterSchema), SemesterController.update);
router.delete('/semesters/:semesterId', requireRole('ADMIN'), SemesterController.remove);

// Borrowing & returns (STAFF + ADMIN)
router.post('/borrowings', requireRole('STAFF', 'ADMIN'), validate(createBorrowingSchema), BorrowingController.create);
router.get('/borrowings/active', requireRole('STAFF', 'ADMIN'), BorrowingController.active);
router.get('/borrowings/overdue', requireRole('STAFF', 'ADMIN'), BorrowingController.overdue);
router.get('/borrowings/returned', requireRole('STAFF', 'ADMIN'), BorrowingController.returned);
// Returns desk scans the unit barcode; the record supplies the TXN. Declared
// before the generic transaction route even though it has two path segments.
router.get('/borrowings/return-lookup/:code', requireRole('STAFF', 'ADMIN'), validate(barcodeLookupSchema), BorrowingController.lookupReturn);
// Static segment first: otherwise "batches" is captured as a transactionId.
router.get('/borrowings/batches/:batchId', requireRole('STAFF', 'ADMIN'), BorrowingController.getBatch);
router.get('/borrowings/:transactionId', requireRole('STAFF', 'ADMIN'), BorrowingController.getOne);
router.post('/borrowings/:transactionId/returns', requireRole('STAFF', 'ADMIN'), validate(createReturnSchema), BorrowingController.returnItems);

// Two peer registries, each a catalog of named batches. Equipment = instruments
// and machines (EQG-#### catalog, EQ-#### per item). Apparatus = containers and
// tools (APPG-#### catalog, <category>-#### per item, e.g. BA-0001). Neither is a child of the other.
router.get('/equipment', requireRole('STAFF', 'ADMIN'), EquipmentController.list);
router.get('/apparatus', requireRole('STAFF', 'ADMIN'), ApparatusController.list);

// Combined lendable-items view: both registries merged, filtered and paged.
router.get('/inventory/items', requireRole('STAFF', 'ADMIN'), InventoryItemsController.list);
// Correct one item, including moving it to the peer registry. A move mints a
// new catalog and unit code, so the old barcode stops resolving.
router.patch(
  '/inventory/items/:itemKind/:itemId/units/:unitId',
  requireRole('STAFF', 'ADMIN'),
  validate(updateRegistryItemSchema),
  InventoryItemsController.updateUnit,
);
// Barcode lookup resolves either prefix; the label PNG encodes the item's own code.
router.get('/inventory/barcode/:code', requireRole('STAFF', 'ADMIN'), validate(barcodeLookupSchema), InventoryItemsController.lookup);
router.get('/inventory/barcode/:code/label', requireRole('STAFF', 'ADMIN'), InventoryItemsController.label);
// Bulk registration from an Excel/CSV file. Preview never writes; commit runs
// the same row parser first, then calls the normal create services so codes,
// audit records, sync and apparatus verification behave exactly like the forms.
router.get('/inventory/import/template', requireRole('STAFF', 'ADMIN'), InventoryImportController.template);
router.post('/inventory/import/preview', requireRole('STAFF', 'ADMIN'), validate(inventoryImportSchema), InventoryImportController.preview);
router.post('/inventory/import/commit', requireRole('STAFF', 'ADMIN'), validate(inventoryImportSchema), InventoryImportController.commit);
router.get('/inventory/overview', requireRole('STAFF', 'ADMIN'), InventoryController.overview);
router.get('/inventory/:id/movements', requireRole('STAFF', 'ADMIN'), InventoryController.movements);

// Consumable chemicals. Stock is pooled per product (mL or g), usage is
// one-way, and every stock change is a CHT ledger entry. Registering,
// receiving, using and adjusting are routine STAFF work; archiving is ADMIN.
router.get('/chemicals', requireRole('STAFF', 'ADMIN'), ChemicalController.list);
router.post('/chemicals', requireRole('STAFF', 'ADMIN'), validate(createChemicalSchema), ChemicalController.create);
router.get('/chemicals/:chemicalId', requireRole('STAFF', 'ADMIN'), ChemicalController.getById);
router.patch('/chemicals/:chemicalId', requireRole('STAFF', 'ADMIN'), validate(updateChemicalSchema), ChemicalController.update);
router.patch('/chemicals/:chemicalId/archive', requireRole('ADMIN'), ChemicalController.archive);
router.patch('/chemicals/:chemicalId/restore', requireRole('ADMIN'), ChemicalController.restore);
router.post('/chemicals/:chemicalId/receive', requireRole('STAFF', 'ADMIN'), validate(receiveChemicalSchema), ChemicalController.receive);
router.post('/chemicals/:chemicalId/adjust', requireRole('STAFF', 'ADMIN'), validate(adjustChemicalSchema), ChemicalController.adjust);
router.post('/chemical-usages', requireRole('STAFF', 'ADMIN'), validate(useChemicalSchema), ChemicalController.use);
router.get('/chemical-usages', requireRole('STAFF', 'ADMIN'), ChemicalController.listUsages);

// Registering is routine front-desk work, so STAFF may create catalogs and add
// units to them in both registries. Archiving equipment is destructive and stays
// ADMIN-only. The equipment form registers one serialized item atomically with
// its catalog; correcting or moving an item is also STAFF work. Apparatus keeps
// the two-step catalog-then-count flow. Units are lendable immediately.
router.post('/equipment', requireRole('STAFF', 'ADMIN'), validate(createEquipmentSchema), EquipmentController.create);
router.post('/equipment/:id/units', requireRole('STAFF', 'ADMIN'), validate(addUnitsSchema), EquipmentController.addUnits);
router.get('/equipment/:id', requireRole('STAFF', 'ADMIN'), EquipmentController.getById);
router.patch('/equipment/:id/archive', requireRole('ADMIN'), EquipmentController.archive);
router.post('/apparatus', requireRole('STAFF', 'ADMIN'), validate(createApparatusSchema), ApparatusController.create);
router.post('/apparatus/:id/units', requireRole('STAFF', 'ADMIN'), validate(addUnitsSchema), ApparatusController.addUnits);
// Opening verification moves pending stock into available. It is deliberately
// separate from registration so the count is a real human confirmation.
router.post('/apparatus/:id/verify-opening', requireRole('STAFF', 'ADMIN'), validate(verifyOpeningSchema), ApparatusController.verifyOpening);
router.get('/apparatus/:id', requireRole('STAFF', 'ADMIN'), ApparatusController.getById);

// Apparatus categories are a controlled vocabulary. Everyone who registers
// apparatus can read the list; only an ADMIN can add or retire one.
router.get('/apparatus-categories', requireRole('STAFF', 'ADMIN'), ApparatusCategoryController.list);
router.post('/apparatus-categories', requireRole('ADMIN'), validate(createApparatusCategorySchema), ApparatusCategoryController.create);
router.patch('/apparatus-categories/:id/deactivate', requireRole('ADMIN'), ApparatusCategoryController.deactivate);

// Reports (role-scoped: staff see operational, admin see all incl. audit)
router.get('/reports/summary', requireRole('STAFF', 'ADMIN'), ReportController.summary);
router.get('/reports/inventory/pdf', requireRole('STAFF', 'ADMIN'), ReportController.inventoryPdf);
router.get('/reports/most-borrowed', requireRole('STAFF', 'ADMIN'), ReportController.mostBorrowed);
router.get('/reports/overdue', requireRole('STAFF', 'ADMIN'), ReportController.overdue);
router.get('/reports/monthly-items', requireRole('STAFF', 'ADMIN'), ReportController.monthlyItems);
router.get('/reports/monthly-items/excel', requireRole('STAFF', 'ADMIN'), ReportController.monthlyItemsExcel);
router.get('/reports/semester-items', requireRole('STAFF', 'ADMIN'), ReportController.semesterItems);
router.get('/reports/borrowing-history', requireRole('ADMIN'), ReportController.excel);

// Admin-only
router.post('/users', requireRole('ADMIN'), validate(createUserSchema), UserController.create);
router.get('/users', requireRole('ADMIN'), UserController.list);
router.put('/users/:id', requireRole('ADMIN'), validate(updateUserSchema), UserController.update);
// Offline labs have no email channel: an ADMIN sets the new password directly.
// The route lives on /users (not /auth) so it is protected by requireRole.
router.post('/users/:id/reset-password', requireRole('ADMIN'), validate(resetUserPasswordSchema), UserController.resetPassword);
router.patch('/users/:id/active', requireRole('ADMIN'), validate(setUserActiveSchema), UserController.setActive);
router.patch('/users/:id/approve', requireRole('ADMIN'), UserController.approve);
router.get('/audit', requireRole('ADMIN'), AuditController.list);
router.get('/settings', requireRole('ADMIN'), SettingsController.get);
router.put('/settings/:key', requireRole('ADMIN'), SettingsController.update);
// Status is read-only and useful to every operator. Starting a cycle and
// changing the cloud target are administrative actions.
router.get('/sync/status', requireRole('STAFF', 'ADMIN'), SyncController.status);
router.post('/sync/now', requireRole('ADMIN'), SyncController.now);
router.post('/sync/retry', requireRole('ADMIN'), SyncController.retry);
router.post('/sync/restore', requireRole('ADMIN'), SyncController.restore);
router.post('/sync/configure', requireRole('ADMIN'), SyncController.configure);

// Offline file backup. Local MongoDB only: neither route contacts or changes
// Atlas, sync cursors or sync settings. Restore replaces every operational
// collection in one transaction, so a failed restore leaves data untouched.
router.get('/backup/download', requireRole('ADMIN'), BackupController.download);
router.post('/backup/restore', requireRole('ADMIN'), validate(restoreBackupSchema), BackupController.restore);

// Health (authenticated lightness probe; unauthenticated /health at app level)
router.get('/health', (_req, res) => res.json({ success: true, data: { ok: true } }));
