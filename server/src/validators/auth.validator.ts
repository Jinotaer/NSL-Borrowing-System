import { z } from 'zod';
import { USER_POSITIONS } from '../types/domain';

const positionSchema = z.enum(USER_POSITIONS);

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
    position: positionSchema.optional(),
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
    position: positionSchema.optional(),
  }),
});

// First-run bootstrap uses the same public fields as registration. The service
// forces the ADMIN role, so a role in the body can never affect the result.
export const setupSchema = registerSchema;

export const updateUserSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    fullName: z.string().min(2).max(120).optional(),
    // Same format as createUserSchema; changing it changes the login identity.
    idNumber: z.string().trim().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only').optional(),
    email: z.string().email().optional(),
    role: z.enum(['ADMIN', 'STAFF']).optional(),
    position: positionSchema.optional(),
    active: z.boolean().optional(),
  }),
});

// ADMIN-only reset for another account. The target is identified by publicId;
// the acting admin never supplies the old password.
export const resetUserPasswordSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    newPassword: z.string().min(8, 'Minimum 8 characters').max(128),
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

// Enable/disable another account. A boolean, not a truthy string: the route
// decides an authorization state, so "no"/"0" must be refused rather than coerced.
export const setUserActiveSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ active: z.boolean() }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8, 'Minimum 8 characters').max(128),
  }),
});
