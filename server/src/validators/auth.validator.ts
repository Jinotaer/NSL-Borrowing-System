import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Enter a valid email address').max(128).optional(),
    // Institutional ID, e.g. EMP-00123. Email and ID are interchangeable
    // identifiers; the UI sends email only.
    idNumber: z.string().trim().min(1).max(32).optional(),
    password: z.string().min(1).max(128),
  }).superRefine((v, ctx) => {
    if (!v.email && !v.idNumber) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter your email address or ID number', path: ['email'] });
    }
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(120),
    idNumber: z.string().trim().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
    email: z.string().email('Enter a valid email address').max(128),
    password: z.string().min(8).max(128),
    role: z.enum(['ADMIN', 'STAFF']),
  }),
});

// Public self-registration: deliberately has no role field. The service always
// creates STAFF so the registration endpoint can never mint an admin.
export const registerSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120),
    idNumber: z.string().trim().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
    email: z.string().email('Enter a valid email address').max(128),
    password: z.string().min(8).max(128),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Enter a valid email address').max(128),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Enter a valid email address').max(128),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
    password: z.string().min(8, 'Minimum 8 characters').max(128),
  }),
});

export const verifyResetCodeSchema = z.object({
  body: z.object({
    email: z.string().email('Enter a valid email address').max(128),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  }),
});
export const updateUserSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    fullName: z.string().min(2).max(120).optional(),
    // Same format as createUserSchema; changing it changes the login identity.
    idNumber: z.string().trim().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only').optional(),
    email: z.string().email().optional(),
    role: z.enum(['ADMIN', 'STAFF']).optional(),
    active: z.boolean().optional(),
  }),
});

// Self-service profile update. Role and active are deliberately absent: those
// remain ADMIN-only controls.
export const updateOwnProfileSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    idNumber: z.string().trim().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only').optional(),
    email: z.string().email('Enter a valid email address').max(128).optional(),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8, 'Minimum 8 characters').max(128),
  }),
});
