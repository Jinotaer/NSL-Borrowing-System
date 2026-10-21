import { z } from 'zod';

// UX-only validation; backend remains authoritative. Schemas mirror
// server/src/validators so messages match server rejections.
export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof loginSchema>;

// Public self-registration. The server accepts the same fields minus the
// confirmation box and always assigns the STAFF role.
export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120, 'Maximum 120 characters'),
  idNumber: z.string().trim().min(2, 'ID number is required').max(32, 'Maximum 32 characters')
    .regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Minimum 8 characters'),
  confirmPassword: z.string().min(8, 'Confirm your password'),
}).refine((v) => v.password === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});
export type RegisterInput = z.infer<typeof registerSchema>;

// Mirrors server forgotPasswordSchema / resetPasswordSchema (confirmPassword is client-only).
export const forgotPasswordSchema = z.object({
  email: z.string().email('Enter a valid email address'),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  password: z.string().min(8, 'Minimum 8 characters'),
  confirmPassword: z.string().min(8, 'Confirm your new password'),
}).refine((v) => v.password === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

// Split-flow schemas: code confirmation mirrors the server verifyResetCodeSchema,
// the new-password step is client-only (the server re-verifies the code on reset).
export const verifyCodeSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type VerifyCodeInput = z.infer<typeof verifyCodeSchema>;

export const newPasswordSchema = z.object({
  password: z.string().min(8, 'Minimum 8 characters'),
  confirmPassword: z.string().min(8, 'Confirm your new password'),
}).refine((v) => v.password === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});
export type NewPasswordInput = z.infer<typeof newPasswordSchema>;

export const borrowerSchema = z.object({
  borrowerType: z.enum(['STUDENT', 'FACULTY']),
  studentId: z.string().min(2, 'ID number is required'),
  fullName: z.string().min(2, 'Full name is required'),
  course: z.string().optional(),
  yearLevel: z.string().optional(),
  college: z.string().min(2, 'College is required'),
  instructor: z.string().optional(),
});
export type BorrowerInput = z.infer<typeof borrowerSchema>;

// A cart line is one physical unit: `itemId` is the catalog it belongs to and
// `unitId` the exact item scanned. quantity stays 1 — batches are created at
// registration time, not borrowed as a number.
export const cartItemSchema = z.object({
  itemKind: z.enum(['EQUIPMENT', 'APPARATUS']),
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1),
  conditionBefore: z.enum(['GOOD', 'FAIR']),
  notes: z.string().max(500).optional(),
});

export const borrowingSchema = z.object({
  borrower: borrowerSchema,
  items: z.array(cartItemSchema).min(1, 'Add at least one item'),
  expectedReturnAt: z.string().min(1, 'Expected return date is required'),
});

// A return names only what happened to the item: the transaction already
// identifies the single physical object being handed back.
export const returnItemSchema = z.object({
  conditionAfter: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']),
  note: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
});

// Registering a catalog: the NAME only. `code` is server-generated (EQG-#### /
// APPG-####). Serial number and condition belong
// to an individual item, so they live in addUnitsSchema below.
const catalogFields = {
  name: z.string().min(2, 'Name is required'),
  description: z.string().max(1000).optional(),
  notes: z.string().max(500).optional(),
};

// Laboratory equipment: instruments and machines (EQG-#### → EQ-####).
// The Register Equipment form creates the catalog and its first serialized item
// in one step, so the serial is part of this form schema.
export const equipmentSchema = z.object({
  ...catalogFields,
  serialNumber: z.string().trim().min(1, 'Serial number is required').max(100, 'Maximum 100 characters'),
});

// Correcting one physical item, including moving it to the peer registry. The
// requirements follow the selected destination: equipment needs a serial,
// apparatus needs a category. Both are hidden when the other registry is chosen.
export const editItemSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(150, 'Maximum 150 characters'),
  registry: z.enum(['EQUIPMENT', 'APPARATUS']),
  serialNumber: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  categoryId: z.string().trim().optional(),
  otherCategory: z.string().trim().max(100, 'Maximum 100 characters').optional(),
}).superRefine((v, ctx) => {
  if (v.registry === 'EQUIPMENT' && !v.serialNumber?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['serialNumber'],
      message: 'Serial number is required',
    });
  }
  if (v.registry === 'APPARATUS' && !v.categoryId?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['categoryId'],
      message: 'Choose a category',
    });
  }
  if (v.registry === 'APPARATUS' && v.categoryId === 'OTHER' && !v.otherCategory?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['otherCategory'],
      message: 'Name the category you are adding',
    });
  }
});
export type EditItemInput = z.infer<typeof editItemSchema>;

// Laboratory apparatus: containers and tools (APPG-#### → APP-####).
export const apparatusSchema = z.object({
  ...catalogFields,
  // categoryId is deliberately absent: the picker owns it, including the
  // "Other" sentinel that needs a companion text box. The server validates it.
});

/**
 * Adding stock to an existing catalog — "add 20 more micropipettes".
 * `serials` is positional: entry 0 belongs to the first item minted, and so on,
 * so one array carries a whole batch without a nested array of objects.
 */
export const addUnitsSchema = z.object({
  count: z.number().int().min(1, 'Enter at least 1').max(500, 'Maximum 500 at a time'),
  condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
  notes: z.string().max(500).optional(),
});
export type AddUnitsInput = z.infer<typeof addUnitsSchema>;

export const staffSchema = z.object({
  fullName: z.string().min(2),
  idNumber: z.string().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Minimum 8 characters'),
  role: z.enum(['ADMIN', 'STAFF']),
});

// Mirrors server updateUserSchema body. The ID number is the login identity and can be changed by an admin.
export const updateStaffSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(120).optional(),
  idNumber: z.string().trim().min(2, 'ID number is required').max(32, 'Maximum 32 characters')
    .regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only').optional(),
  email: z.string().email('Enter a valid email address').max(128).optional(),
  role: z.enum(['ADMIN', 'STAFF']).optional(),
});
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;

// Mirrors server updateOwnProfileSchema body. Role and active are absent by
// design: users can only edit their own name, staff ID and email here.
export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120, 'Maximum 120 characters'),
  idNumber: z.string().trim().min(2, 'ID number is required').max(32, 'Maximum 32 characters')
    .regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
  email: z.string().email('Enter a valid email address').max(128),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// Mirrors server changePasswordSchema; confirmation is client-only.
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(128),
  newPassword: z.string().min(8, 'Minimum 8 characters').max(128),
  confirmNewPassword: z.string().min(8, 'Confirm your new password').max(128),
}).refine((v) => v.newPassword === v.confirmNewPassword, {
  message: 'Passwords do not match',
  path: ['confirmNewPassword'],
}).refine((v) => v.currentPassword !== v.newPassword, {
  message: 'New password must be different from the current password',
  path: ['newPassword'],
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
