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
  position: z.string().optional(),
  confirmPassword: z.string().min(8, 'Confirm your password'),
}).refine((v) => v.password === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});
export type RegisterInput = z.infer<typeof registerSchema>;

// ADMIN-only reset from the Users page. Mirrors the server resetUserPasswordSchema
// body (newPassword); the confirmation box is client-only.
export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Minimum 8 characters').max(128),
  confirmPassword: z.string().min(8, 'Confirm the new password').max(128),
}).refine((v) => v.newPassword === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;

export const borrowerSchema = z.object({
  borrowerType: z.enum(['STUDENT', 'FACULTY']),
  studentId: z.string().min(2, 'ID number is required'),
  fullName: z.string().min(2, 'Full name is required'),
  course: z.string().optional(),
  yearLevel: z.string().optional(),
  college: z.string().min(2, 'College is required'),
  instructor: z.string().optional(),
  // Faculty have no course/year/instructor; their academic unit is a department.
  department: z.string().max(120, 'Maximum 120 characters').optional(),
}).superRefine((v, ctx) => {
  if (v.borrowerType === 'FACULTY' && !v.department?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['department'],
      message: 'Department is required',
    });
  }
});
export type BorrowerInput = z.infer<typeof borrowerSchema>;

// A cart line points at one equipment unit or one apparatus group. Equipment is
// always quantity 1; an apparatus group can carry several pieces in one line.
export const cartItemSchema = z.object({
  itemKind: z.enum(['EQUIPMENT', 'APPARATUS']),
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1).max(500),
  conditionBefore: z.enum(['GOOD', 'FAIR']),
  notes: z.string().max(500).optional(),
});

export const borrowingSchema = z.object({
  borrower: borrowerSchema,
  items: z.array(cartItemSchema).min(1, 'Add at least one item'),
  expectedReturnAt: z.string().min(1, 'Expected return date is required'),
});

// A return can hand back part of an apparatus group. Omitting quantity means
// "the rest"; equipment remains one piece at a time and is checked server-side.
export const returnItemSchema = z.object({
  quantity: z.number().int().min(1).max(500).optional(),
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
};

// Laboratory equipment: instruments and machines (EQG-#### → EQ-####).
// The Register Equipment form creates the catalog and its first item in one
// step, so the serial is part of this form schema — optional, but unique when
// supplied.
export const equipmentSchema = z.object({
  ...catalogFields,
  serialNumber: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  // Equipment categories are optional and share the apparatus vocabulary.
  categoryId: z.string().trim().max(100).optional(),
  otherCategory: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  supplier: z.string().trim().max(200, 'Maximum 200 characters').optional(),
  dateIn: z.string().trim().max(100, 'Maximum 100 characters').optional(),
}).superRefine((v, ctx) => {
  if (v.categoryId === 'OTHER' && !v.otherCategory?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['otherCategory'],
      message: 'Name the category you are adding',
    });
  }
});

// Correcting one physical item, including moving it to the peer registry. The
// requirements follow the selected destination: equipment accepts an optional
// serial (unique when supplied), apparatus needs a category. Both are hidden
// when the other registry is chosen.
export const editItemSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(150, 'Maximum 150 characters'),
  registry: z.enum(['EQUIPMENT', 'APPARATUS']),
  serialNumber: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  categoryId: z.string().trim().optional(),
  otherCategory: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  // Empty is allowed, and the field is hidden unless the target category is
  // OTHER. Validate it only in that branch so a stale value cannot block a
  // same-registry edit after switching back to an existing category.
  otherCategoryPrefix: z.string().trim().optional(),
  supplier: z.string().trim().max(200, 'Maximum 200 characters').optional(),
  dateIn: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  unitLabel: z.string().trim().max(50, 'Maximum 50 characters').optional(),
  disposable: z.boolean().optional(),
}).superRefine((v, ctx) => {
  if (v.registry === 'APPARATUS' && !v.categoryId?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['categoryId'],
      message: 'Choose a category',
    });
  }
  if (v.categoryId === 'OTHER' && !v.otherCategory?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['otherCategory'],
      message: 'Name the category you are adding',
    });
  }
  if (
    v.categoryId === 'OTHER' &&
    v.otherCategoryPrefix &&
    !/^[A-Za-z]{2}$/.test(v.otherCategoryPrefix)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['otherCategoryPrefix'],
      message: 'Use two letters',
    });
  }
});
export type EditItemInput = z.infer<typeof editItemSchema>;

// Laboratory apparatus: containers and tools (APPG-#### → category prefix, e.g.
// BA-0001). Registration captures the opening count because one group barcode
// covers the whole container; stock is pending until staff verify the count.
export const apparatusSchema = z.object({
  ...catalogFields,
  initialQuantity: z.number().int().min(1, 'Enter at least 1').max(500, 'Maximum 500 at a time'),
  condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
  disposable: z.boolean().default(false),
  supplier: z.string().trim().max(200, 'Maximum 200 characters').optional(),
  dateIn: z.string().trim().max(100, 'Maximum 100 characters').optional(),
  // categoryId is deliberately absent: the picker owns it, including the
  // "Other" sentinel that needs a companion text box. The server validates it.
});

/**
 * Adding stock to an existing catalog — "add 20 more beakers". Equipment uses
 * `serials` positionally (entry 0 belongs to the first item minted); apparatus
 * adds the count to its existing group and mints no new barcode.
 */
export const addUnitsSchema = z.object({
  count: z.number().int().min(1, 'Enter at least 1').max(500, 'Maximum 500 at a time'),
  condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
});
export type AddUnitsInput = z.infer<typeof addUnitsSchema>;

export const staffSchema = z.object({
  fullName: z.string().min(2),
  idNumber: z.string().min(2).max(32).regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Minimum 8 characters'),
  confirmPassword: z.string().min(8, 'Confirm your password'),
  role: z.enum(['ADMIN', 'STAFF']),
  position: z.string().optional(),
}).refine((v) => v.password === v.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

// Mirrors server updateUserSchema body. The ID number is the login identity and can be changed by an admin.
export const updateStaffSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(120).optional(),
  idNumber: z.string().trim().min(2, 'ID number is required').max(32, 'Maximum 32 characters')
    .regex(/^[a-z0-9-]+$/i, 'Letters, numbers, and dashes only').optional(),
  email: z.string().email('Enter a valid email address').max(128).optional(),
  role: z.enum(['ADMIN', 'STAFF']).optional(),
  position: z.string().optional(),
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

const semesterDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

// Mirrors server semester validator. Overlap permission/borrow-record checks
// need the server, so the dialog only enforces shape and ordering here.
export const semesterSchema = z
  .object({
    term: z.enum(['1ST', '2ND', 'SUMMER']),
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{4}$/, 'Academic year must look like 2025-2026'),
    startDate: semesterDate,
    endDate: semesterDate,
  })
  .refine((value) => value.endDate > value.startDate, {
    message: 'Semester end must be after the start',
    path: ['endDate'],
  });
export type SemesterInputForm = z.infer<typeof semesterSchema>;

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
