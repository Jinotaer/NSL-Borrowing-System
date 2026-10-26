import { z } from 'zod';

export const borrower = z.object({
  borrowerType: z.enum(['STUDENT', 'FACULTY']),
  studentId: z.string().min(2).max(40),
  fullName: z.string().min(2).max(120),
  course: z.string().max(120).optional(),
  yearLevel: z.string().max(40).optional(),
  college: z.string().min(2).max(120),
  instructor: z.string().max(120).optional(),
  department: z.string().max(120).optional(),
}).superRefine((v, ctx) => {
  if (v.borrowerType === 'FACULTY' && !v.department?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['department'],
      message: 'Department is required for faculty',
    });
  }
});

// A borrow line points at an equipment unit or an apparatus group. `itemId` is
// the catalog record and `unitId` the unit/group. One line becomes one
// BorrowingTransaction; apparatus lines may carry a quantity. Chemicals are
// consumables: they carry an amount and become one CHT usage receipt.
const lendableItem = z.object({
  itemKind: z.enum(['EQUIPMENT', 'APPARATUS']),
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1).max(500).optional(),
  conditionBefore: z.enum(['GOOD', 'FAIR']).default('GOOD'), // cannot lend out DAMAGED
  notes: z.string().max(500).optional(),
});

const chemicalItem = z.object({
  itemKind: z.literal('CHEMICAL'),
  chemicalId: z.string().min(1),
  amount: z
    .number()
    .positive('Enter an amount greater than zero')
    .max(1_000_000)
    .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, {
      message: 'Use at most 3 decimal places',
    }),
});

export const createBorrowingSchema = z.object({
  body: z
    .object({
      borrower,
      items: z.array(z.union([lendableItem, chemicalItem])).min(1).max(50),
      expectedReturnAt: z.string().datetime().optional(),
    })
    .superRefine((value, ctx) => {
      // Chemicals never come back, so a chemical-only checkout has no due date.
      const hasLendable = value.items.some((item) => item.itemKind !== 'CHEMICAL');
      if (!hasLendable) return;
      if (!value.expectedReturnAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['expectedReturnAt'],
          message: 'Expected return is required for equipment or apparatus',
        });
        return;
      }
      if (new Date(value.expectedReturnAt) <= new Date()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['expectedReturnAt'],
          message: 'Expected return must be in the future',
        });
      }
    }),
});

// One item transaction per request: return it, or refuse because it is settled.
export const createReturnSchema = z.object({
  params: z.object({ transactionId: z.string().min(1) }),
  body: z.object({
    quantity: z.number().int().min(1).max(500).optional(),
    conditionAfter: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
    note: z.string().max(500).optional(),
    notes: z.string().max(1000).optional(),
  }),
});
