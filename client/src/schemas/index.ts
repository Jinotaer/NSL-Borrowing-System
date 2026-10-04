import { z } from 'zod';

// UX-only validation; backend remains authoritative. Schemas mirror
// server/src/validators so messages match server rejections.
export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof loginSchema>;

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
  fullName: z.string().min(2, 'Full name is required'),
  institutionalIdNumber: z.string().min(2, 'ID number is required'),
  courseOrProgram: z.string().optional(),
  department: z.string().min(2, 'Department is required'),
  contactInfo: z.string().optional(),
});
export type BorrowerInput = z.infer<typeof borrowerSchema>;

export const cartItemSchema = z.object({
  equipmentId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1),
  conditionBefore: z.enum(['GOOD', 'FAIR']),
  notes: z.string().max(500).optional(),
});

export const borrowingSchema = z.object({
  borrower: borrowerSchema,
  items: z.array(cartItemSchema).min(1, 'Add at least one item'),
  expectedReturnAt: z.string().min(1, 'Expected return date is required'),
  idSurrendered: z.boolean(),
});

export const returnItemSchema = z.object({
  equipmentId: z.string().min(1),
  unitId: z.string().optional(),
  quantity: z.number().int().min(0),
  conditionAfter: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']),
  note: z.string().optional(),
});

export const equipmentSchema = z.object({
  code: z.string().min(2, 'Code is required'),
  name: z.string().min(2, 'Name is required'),
  category: z.string().min(2, 'Category is required'),
  trackingType: z.literal('INDIVIDUAL'),
});

export const staffSchema = z.object({
  fullName: z.string().min(2),
  username: z.string().min(3).regex(/^[a-z0-9._-]+$/i, 'Letters, numbers, . _ - only'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Minimum 8 characters'),
  role: z.enum(['ADMIN', 'STAFF']),
});

// Mirrors server updateUserSchema body. Username is immutable (login identity).
export const updateStaffSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(120).optional(),
  email: z.string().email('Enter a valid email address').max(128).optional(),
  role: z.enum(['ADMIN', 'STAFF']).optional(),
});
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
