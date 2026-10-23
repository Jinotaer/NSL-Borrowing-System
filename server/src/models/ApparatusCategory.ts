import { Schema, model, Document } from 'mongoose';
import { syncMetadataPlugin, SyncMetaFields } from '../sync/metadata';

// The controlled list of apparatus categories. Apparatus stores a `categoryId`
// that must resolve to a live row here — free text is refused, so "Glassware" and
// "glassware" cannot become two different categories. Equipment has no category
// at all and never points at this collection.
//
// Rows are never deleted once apparatus reference them. `active: false` retires
// a category from the picker while keeping history intact.
export interface ApparatusCategoryDoc extends Document, SyncMetaFields {
  categoryId: string; // UUID, referenced by apparatus.categoryId
  name: string; // unique, e.g. "Chemistry"
  /**
   * Two-letter prefix used to mint apparatus barcodes (Chemistry -> CA-0001).
   * Unique and uppercase; there is no edit route, and moving an item between
   * categories never rewrites an existing code. The category row is the
   * authority, not the display name.
   */
  codePrefix: string;
  description?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const apparatusCategorySchema = new Schema<ApparatusCategoryDoc>(
  {
    categoryId: { type: String, required: true, unique: true },
    // Case-insensitive collation: "Glassware" and "glassware" are one category,
    // and the unique index below refuses the second spelling at the database
    // rather than relying on the service to notice.
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      collation: { locale: 'en', strength: 2 },
    },
    // Two uppercase letters; the service normalizes and validates before write.
    // Partial unique lets a pre-prefix database load until the boot backfill has
    // filled every row, without letting two prefixed rows share a code.
    codePrefix: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 2,
    },
    description: { type: String, trim: true, maxlength: 300 },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

apparatusCategorySchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
apparatusCategorySchema.index(
  { codePrefix: 1 },
  { unique: true, partialFilterExpression: { codePrefix: { $type: 'string' } } },
);
apparatusCategorySchema.index({ active: 1, name: 1 });
apparatusCategorySchema.plugin(syncMetadataPlugin);

export const ApparatusCategoryModel =
  model<ApparatusCategoryDoc>('ApparatusCategory', apparatusCategorySchema);

// The discipline list the laboratory starts with. Apparatus is also describable
// by function (Glassware, Measuring Apparatus, Laboratory Tools), but that is a
// second axis: a beaker is both glassware and chemistry stock. Flattening the two
// into one list would make the category meaningless, so this seeds disciplines
// only.
//
// There is deliberately no seeded catch-all: "Other" is not a discipline, and a
// category that means "anything" makes the vocabulary meaningless. Staff who
// need a new discipline use the "Other…" box in the picker, which resolves the
// typed name into a real row with real id.
export const DEFAULT_CATEGORY_NAMES: { name: string; codePrefix: string; description: string }[] = [
  { name: 'Chemistry', codePrefix: 'CA', description: 'Reagents, titrations, general wet chemistry.' },
  { name: 'Biology', codePrefix: 'BA', description: 'Specimen handling, cultures, life-science work.' },
  { name: 'Physics', codePrefix: 'PA', description: 'Measurement, optics, mechanics and electronics.' },
  { name: 'General Laboratory', codePrefix: 'GL', description: 'Shared stock not tied to one discipline.' },
];

/**
 * Catch-all the seed used to create before the picker dropped it. Retired on
 * boot instead of deleted: apparatus already filed under it keeps a resolvable
 * category, while new registrations can no longer choose it.
 */
export const LEGACY_OTHER_CATEGORY = { name: 'Other', codePrefix: 'OT' } as const;

/**
 * Sentinel the client sends when staff pick "Other". It is never persisted as a
 * categoryId: the service replaces it with the id of the resolved or created row.
 */
export const OTHER_CATEGORY_SENTINEL = 'OTHER';