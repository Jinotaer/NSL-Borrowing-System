import { z } from 'zod';

const borrower = z.object({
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
// BorrowingTransaction; apparatus lines may carry a quantity. The batch-level
// expectedReturnAt is the single due date for every item.
const itemRef = {
  itemKind: z.enum(['EQUIPMENT', 'APPARATUS']),
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1).max(500).optional(),
};

export const createBorrowingSchema = z.object({
  body: z.object({
    borrower,
    items: z
      .array(
        z.object({
          ...itemRef,
          conditionBefore: z.enum(['GOOD', 'FAIR']).default('GOOD'), // cannot lend out DAMAGED
          notes: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(50),
    expectedReturnAt: z.string().datetime().refine((d) => new Date(d) > new Date(), {
      message: 'Expected return must be in the future',
    }),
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
