import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Enter a valid email address').max(128).optional(),
    // Legacy clients still send username — accepted as a fallback identifier.
    username: z.string().min(3).max(64).optional(),
    password: z.string().min(1).max(128),
  }).superRefine((v, ctx) => {
    if (!v.email && !v.username) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter your email address', path: ['email'] });
    }
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(120),
    username: z.string().min(3).max(64).regex(/^[a-z0-9._-]+$/i),
    email: z.string().email('Enter a valid email address').max(128),
    password: z.string().min(8).max(128),
    role: z.enum(['ADMIN', 'STAFF']),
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
    email: z.string().email().optional(),
    role: z.enum(['ADMIN', 'STAFF']).optional(),
    active: z.boolean().optional(),
  }),
});
