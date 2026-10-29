import { z } from 'zod';
import { borrower as borrowerSchema } from './borrowing.validator';

// Amounts are entered in mL or g and stored as thousandths. A fourth decimal
// would be silently rounded by the ledger, so refuse it at the edge instead.
const amount = z
  .number()
  .positive('Enter an amount greater than zero')
  .max(1_000_000)
  .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, {
    message: 'Use at most 3 decimal places',
  });

const chemicalFields = {
  name: z.string().trim().min(2).max(150),
  specification: z.string().trim().max(200).optional(),
  packageLabel: z.string().trim().min(1).max(40),
  packageSize: amount,
  casNumber: z.string().trim().max(100).optional(),
  supplier: z.string().trim().max(200).optional(),
  dateIn: z.string().trim().max(100).optional(),
  expirationDate: z.string().trim().max(100).optional(),
  location: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
};

export const createChemicalSchema = z.object({
  body: z.object({
    ...chemicalFields,
    form: z.enum(['LIQUID', 'POWDER']),
    packageCount: z.number().int().min(1).max(1000),
  }),
});

export const updateChemicalSchema = z.object({
  params: z.object({ chemicalId: z.string().min(1) }),
  body: z.object({
    name: chemicalFields.name.optional(),
    specification: chemicalFields.specification,
    packageLabel: chemicalFields.packageLabel.optional(),
    packageSize: amount.optional(),
    casNumber: chemicalFields.casNumber,
    supplier: chemicalFields.supplier,
    dateIn: chemicalFields.dateIn,
    expirationDate: chemicalFields.expirationDate,
    location: chemicalFields.location,
    notes: chemicalFields.notes,
  }),
});

export const receiveChemicalSchema = z.object({
  params: z.object({ chemicalId: z.string().min(1) }),
  body: z.object({
    packageCount: z.number().int().min(1).max(1000),
    // Restocking a differently sized package updates the package size too.
    packageSize: amount.optional(),
    notes: z.string().trim().max(500).optional(),
  }),
});

export const adjustChemicalSchema = z.object({
  params: z.object({ chemicalId: z.string().min(1) }),
  body: z.object({
    direction: z.enum(['IN', 'OUT']),
    amount,
    reason: z.string().trim().min(2).max(300),
    notes: z.string().trim().max(500).optional(),
  }),
});

export const useChemicalSchema = z.object({
  body: z.object({
    borrower: borrowerSchema,
    purpose: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(1000).optional(),
    items: z
      .array(
        z.object({
          chemicalId: z.string().min(1),
          amount,
        }),
      )
      .min(1)
      .max(50)
      .refine(
        (items) => new Set(items.map((item) => item.chemicalId)).size === items.length,
        { message: 'Each chemical may appear only once per receipt' },
      ),
  }),
});
