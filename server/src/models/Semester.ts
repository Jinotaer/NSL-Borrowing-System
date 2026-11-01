import { Document, Schema, model } from 'mongoose';
import { SemesterTerm } from '../types/domain';
import { syncMetadataPlugin } from '../sync/metadata';

// Semesters are backed up to Atlas one-way, never pulled back: each desktop
// defines its own academic calendar, and the cloud copy must not rewrite a
// device's semester while a borrow is open.
export interface SemesterDoc extends Document {
  semesterId: string;
  term: SemesterTerm;
  academicYear: string;
  label: string;
  startDate: Date;
  endDate: Date;
  createdBy: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<SemesterDoc>(
  {
    semesterId: { type: String, required: true, unique: true },
    term: { type: String, required: true, enum: ['1ST', '2ND', 'SUMMER'] },
    academicYear: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    createdBy: { type: String, required: true },
    updatedBy: String,
  },
  { timestamps: true },
);

// Overlap is checked by the service, but the index makes the normal lookup and
// the date-window scan cheap.
schema.index({ startDate: 1, endDate: 1 });
schema.index({ academicYear: 1, term: 1 });
schema.plugin(syncMetadataPlugin);

export const SemesterModel = model<SemesterDoc>('Semester', schema);
