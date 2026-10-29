import { z } from 'zod';

// Codes are never supplied by the client. A catalog gets EQG-#### / APPG-####;
// equipment units get EQ-#### and an apparatus group gets <category-prefix>-####.
// Equipment may also send `initialUnit` so the catalog and its first item (with
// an optional serial) commit together. Apparatus sends its opening count, which
// becomes that one group's quantity balance.
const catalogFields = {
  name: z.string().min(2).max(150),
  description: z.string().max(1000).optional(),
  notes: z.string().max(500).optional(),
};

export const createEquipmentSchema = z.object({
  body: z.object({
    ...catalogFields,
    categoryId: z.string().trim().optional(),
    otherCategory: z.string().max(100).optional(),
    otherCategoryPrefix: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use two letters').optional(),
    supplier: z.string().trim().max(200).optional(),
    dateIn: z.string().trim().max(100).optional(),
    // The Register Equipment form names the catalog and mints its first physical
    // item in one request, because equipment is registered individually. The
    // serial is optional; when supplied it must be unique. `initialUnit` itself is
    // optional so the two-step API can still name a catalog before stock arrives.
    initialUnit: z
      .object({
        serialNumber: z.string().trim().max(100).optional(),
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
    // Optional two-letter prefix for a newly created custom category. The
    // service derives one when it is omitted.
    otherCategoryPrefix: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use two letters').optional(),
    unitLabel: z.string().trim().max(50).optional(),
    supplier: z.string().trim().max(200).optional(),
    dateIn: z.string().trim().max(100).optional(),
    // The physical count at registration. It remains pending until staff verify
    // the opening count; the single group barcode is minted immediately.
    initialQuantity: z.number().int().min(1).max(500).optional(),
    condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).optional(),
    // No trackingMethod: apparatus is always QUANTITY. The service ignores any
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
    codePrefix: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use two letters').optional(),
  }),
});

// Staff adding stock to an existing catalog. Equipment accepts an optional serial
// per item; apparatus adds a count to its existing group and mints no new
// barcode, so `serials` is ignored. The array is positional — index 0 belongs to
// the first unit minted, and so on.
export const addUnitsSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    count: z.number().int().min(1).max(500),
    serials: z.array(z.string().max(100).optional()).optional(),
    condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).optional(),
    notes: z.string().max(500).optional(),
  }),
});

// Confirm the physical count entered at registration. It moves pending stock
// into available (or damaged/missing) and makes the group lendable.
export const verifyOpeningSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'MISSING']).optional(),
  }).optional(),
});

const registryKind = z.enum(['EQUIPMENT', 'APPARATUS']);

// Correcting an existing physical item, including moving it to the peer
// registry. An equipment serial is optional but must be unique when supplied; a
// category is required for an apparatus target unless the item is already
// apparatus (the service can then keep its current category). STAFF work at the
// route.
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
    otherCategoryPrefix: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use two letters').optional(),
    supplier: z.string().trim().max(200).optional(),
    dateIn: z.string().trim().max(100).optional(),
    unitLabel: z.string().trim().max(50).optional(),
  }).superRefine((body, ctx) => {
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
// item") rather than a bare format error. The two-letter alternative admits
// category-prefixed apparatus codes (BA-0001); APP is the legacy series and CHM
// the chemical series. Genuine garbage is still refused.
export const barcodeLookupSchema = z.object({
  params: z.object({
    code: z.string().regex(/^(APP|[A-Z]{2}|CHM|APPG|EQG)-\d{4}$/, 'Invalid barcode format'),
  }),
});
