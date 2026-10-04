import { z } from 'zod';

const condition = z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']);

export const createEquipmentSchema = z.object({
  body: z.object({
    code: z.string().min(2).max(32),
    name: z.string().min(2).max(150),
    description: z.string().max(1000).optional(),
    category: z.string().min(2).max(80),
    trackingType: z.literal('INDIVIDUAL'),
    serialNumbers: z.array(z.string()).optional(), // INDIVIDUAL pre-registration
  }),
});

export const updateEquipmentSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    name: z.string().min(2).max(150).optional(),
    description: z.string().max(1000).optional(),
    category: z.string().min(2).max(80).optional(),
  }),
});

export const createUnitSchema = z.object({
  body: z.object({
    equipmentId: z.string().min(1),
    serialNumber: z.string().max(100).optional(),
    condition: condition.optional(),
    notes: z.string().max(500).optional(),
  }),
});

export const qrLookupSchema = z.object({
  params: z.object({ qrCode: z.string().regex(/^LT-UNIT-[A-HJ-NP-Z2-9]{6}$/, 'Invalid QR format') }),
});
