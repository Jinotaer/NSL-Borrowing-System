import { z } from 'zod';

// Codes are never supplied by the client. A catalog gets EQG-#### / APPG-#### and
// each of its units gets EQ-#### / APP-####, all minted server-side.
// The catalog fields hold the name. Equipment may also send `initialUnit` so the
// catalog and its first serialized item commit together; condition otherwise
// belongs to a unit (see addUnits).
const catalogFields = {
  name: z.string().min(2).max(150),
  description: z.string().max(1000).optional(),
  notes: z.string().max(500).optional(),
};

export const createEquipmentSchema = z.object({
  body: z.object({
    ...catalogFields,
    // The Register Equipment form names the catalog and mints its first physical
    // item in one request, because equipment is registered individually and each
    // item carries a serial. Optional so the two-step API still supports naming a
    // catalog before any stock arrives.
    initialUnit: z
      .object({
        serialNumber: z.string().trim().min(1, 'Serial number is required').max(100),
        condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).optional(),
      })
      .optional(),
  }),
});

export const createApparatusSchema = z.object({
  body: z.object({
    ...catalogFields,
    // A categoryId, never a name. The service resolves it against
    // ApparatusCategory and stores the name alongside, so a typo or a retired
    // category is refused instead of silently creating a new one.
    // 'OTHER' is the escape hatch and must carry the typed name with it.
    categoryId: z.string().min(1),
    otherCategory: z.string().max(100).optional(),
    // No trackingMethod: apparatus is always INDIVIDUAL. The service ignores any
    // value that still arrives on the raw body.
  }).refine((b) => b.categoryId !== 'OTHER' || Boolean(b.otherCategory?.trim()), {
    message: 'Name the category you are adding',
    path: ['otherCategory'],
  }),
});

// Apparatus categories are a controlled vocabulary. Only an ADMIN may add one.
export const createApparatusCategorySchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100),
    description: z.string().max(300).optional(),
  }),
});

// Staff adding stock to an existing catalog. Equipment requires one serial per
// item; apparatus ignores `serials`. The array is positional — index 0 belongs to
// the first unit minted, and so on — so one field carries a batch without a
// nested array of objects.
export const addUnitsSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    count: z.number().int().min(1).max(500),
    serials: z.array(z.string().max(100).optional()).optional(),
    condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).optional(),
    notes: z.string().max(500).optional(),
  }),
});

const registryKind = z.enum(['EQUIPMENT', 'APPARATUS']);

// Correcting an existing physical item, including moving it to the peer
// registry. A serial is always required for an equipment target; a category is
// required for an apparatus target unless the item is already apparatus (the
// service can then keep its current category). STAFF work at the route.
export const updateRegistryItemSchema = z.object({
  params: z.object({
    itemKind: registryKind,
    itemId: z.string().min(1),
    unitId: z.string().min(1),
  }),
  body: z.object({
    name: z.string().trim().min(2).max(150),
    targetKind: registryKind,
    serialNumber: z.string().trim().max(100).optional(),
    categoryId: z.string().trim().max(100).optional(),
    otherCategory: z.string().trim().max(100).optional(),
  }).superRefine((body, ctx) => {
    if (body.targetKind === 'EQUIPMENT' && !body.serialNumber?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['serialNumber'],
        message: 'Serial number is required for equipment',
      });
    }
    if (
      body.targetKind === 'APPARATUS' &&
      body.categoryId === 'OTHER' &&
      !body.otherCategory?.trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['otherCategory'],
        message: 'Name the category you are adding',
      });
    }
  }),
});

// Unit codes only in practice — catalog codes pass this regex on purpose so
// BarcodeService can reject them with an explanation ("that is a batch, scan the
// item") rather than a bare format error. Genuine garbage is still refused.
export const barcodeLookupSchema = z.object({
  params: z.object({
    code: z.string().regex(/^(EQ|APP|EQG|APPG)-\d{4}$/, 'Invalid barcode format'),
  }),
});
