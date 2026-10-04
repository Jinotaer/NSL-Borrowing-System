import { z } from 'zod';

const borrower = z.object({
  borrowerType: z.enum(['STUDENT', 'FACULTY']),
  fullName: z.string().min(2).max(120),
  institutionalIdNumber: z.string().min(2).max(40),
  courseOrProgram: z.string().max(120).optional(),
  department: z.string().min(2).max(120),
  contactInfo: z.string().max(200).optional(),
});

const borrowItem = z.object({
  equipmentId: z.string().min(1),
  unitId: z.string().min(1), // individual QR-tracked units only
  quantity: z.number().int().min(1).default(1),
  conditionBefore: z.enum(['GOOD', 'FAIR']).default('GOOD'), // cannot lend out DAMAGED
  notes: z.string().max(500).optional(),
});

export const createBorrowingSchema = z.object({
  body: z.object({
    borrower,
    items: z.array(borrowItem).min(1).max(50),
    expectedReturnAt: z.string().datetime().refine((d) => new Date(d) > new Date(), {
      message: 'Expected return must be in the future',
    }),
    idSurrendered: z.boolean().default(false),
  }),
});

const returnItem = z.object({
  equipmentId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.number().int().min(1),
  conditionAfter: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).default('GOOD'),
  note: z.string().max(500).optional(),
});

export const createReturnSchema = z.object({
  params: z.object({ transactionId: z.string().min(1) }),
  body: z.object({
    items: z.array(returnItem).min(1).max(50),
    idReturned: z.boolean().optional(),
    notes: z.string().max(1000).optional(),
  }),
});
