import { z } from 'zod';

const borrower = z.object({
  borrowerType: z.enum(['STUDENT', 'FACULTY']),
  studentId: z.string().min(2).max(40),
  fullName: z.string().min(2).max(120),
  course: z.string().max(120).optional(),
  yearLevel: z.string().max(40).optional(),
  college: z.string().min(2).max(120),
  instructor: z.string().max(120).optional(),
});

// A borrow line points at one physical unit from either registry. `itemId` is
// the catalog record and `unitId` the exact item; `quantity` stays fixed at 1
// because a line IS one object — batches are created at registration time.
const itemRef = {
  itemKind: z.enum(['EQUIPMENT', 'APPARATUS']),
  itemId: z.string().min(1),
  unitId: z.string().min(1),
};

export const createBorrowingSchema = z.object({
  body: z.object({
    borrower,
    items: z
      .array(
        z.object({
          ...itemRef,
          quantity: z.number().int().min(1).default(1),
          conditionBefore: z.enum(['GOOD', 'FAIR']).default('GOOD'), // cannot lend out DAMAGED
          notes: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(50),
    expectedReturnAt: z.string().datetime().refine((d) => new Date(d) > new Date(), {
      message: 'Expected return must be in the future',
    }),
    idSurrendered: z.boolean().default(false),
  }),
});

export const createReturnSchema = z.object({
  params: z.object({ transactionId: z.string().min(1) }),
  body: z.object({
    items: z
      .array(
        z.object({
          ...itemRef,
          quantity: z.number().int().min(1),
          conditionAfter: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
          note: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(50),
    idReturned: z.boolean().optional(),
    notes: z.string().max(1000).optional(),
  }),
});