import { SemesterDoc, SemesterModel } from '../models/Semester';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { Role, SemesterStatus, SemesterTerm } from '../types/domain';
import { newId } from '../utils/ids';
import {
  dateOnlyValue,
  isAcademicYear,
  isSemesterTerm,
  normalizeAcademicYear,
  parseSemesterDate,
  semesterLabel,
  semesterStatus,
} from '../utils/semester';
import { AuditService } from './AuditService';

export interface SemesterInput {
  term?: SemesterTerm;
  academicYear?: string;
  startDate?: string;
  endDate?: string;
}

export interface SemesterView {
  semesterId: string;
  term: SemesterTerm;
  academicYear: string;
  label: string;
  startDate: Date;
  endDate: Date;
  status: SemesterStatus;
  createdBy: string;
  updatedBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

function toView(doc: any): SemesterView {
  const startDate = new Date(doc.startDate);
  const endDate = new Date(doc.endDate);
  return {
    semesterId: doc.semesterId,
    term: doc.term,
    academicYear: doc.academicYear,
    label: doc.label,
    startDate,
    endDate,
    status: semesterStatus(startDate, endDate),
    createdBy: doc.createdBy,
    ...(doc.updatedBy ? { updatedBy: doc.updatedBy } : {}),
    ...(doc.createdAt ? { createdAt: new Date(doc.createdAt) } : {}),
    ...(doc.updatedAt ? { updatedAt: new Date(doc.updatedAt) } : {}),
  };
}

interface NormalizedSemester {
  term: SemesterTerm;
  academicYear: string;
  label: string;
  startDate: Date;
  endDate: Date;
}

function normalizeInput(input: SemesterInput, existing?: SemesterDoc): NormalizedSemester {
  // The validation middleware discards zod's transformed output, so normalize
  // again here rather than relying on `.trim()` having reached the service.
  const rawTerm = input.term ?? existing?.term;
  const term = typeof rawTerm === 'string' ? rawTerm.trim() : rawTerm;
  if (!isSemesterTerm(term)) {
    throw new ValidationError('Choose a semester term');
  }

  const academicYear = normalizeAcademicYear(input.academicYear ?? existing?.academicYear ?? '');
  if (!isAcademicYear(academicYear)) {
    throw new ValidationError('Academic year must look like 2025-2026');
  }

  const startValue = input.startDate ?? (existing ? dateOnlyValue(existing.startDate) : undefined);
  const endValue = input.endDate ?? (existing ? dateOnlyValue(existing.endDate) : undefined);
  if (!startValue || !endValue) {
    throw new ValidationError('Semester start and end dates are required');
  }

  const startDate = parseSemesterDate(String(startValue).trim(), 'start');
  const endDate = parseSemesterDate(String(endValue).trim(), 'end');
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new ValidationError('Semester start and end must be valid dates');
  }
  if (endDate <= startDate) {
    throw new ValidationError('Semester end must be after the start');
  }

  return {
    term,
    academicYear,
    label: semesterLabel(term, academicYear),
    startDate,
    endDate,
  };
}

async function ensureNoOverlap(startDate: Date, endDate: Date, excludeSemesterId?: string) {
  const query: Record<string, unknown> = {
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  };
  if (excludeSemesterId) query.semesterId = { $ne: excludeSemesterId };
  const conflict = await SemesterModel.findOne(query).lean();
  if (conflict) {
    throw new ConflictError(
      ErrorCodes.SEMESTER_OVERLAP,
      `These dates overlap ${conflict.label}. Semesters cannot overlap.`,
    );
  }
}

/** False when changing the dates would strand borrowing records outside them. */
async function rangeCoversExistingBorrows(
  oldStart: Date,
  oldEnd: Date,
  newStart: Date,
  newEnd: Date,
): Promise<boolean> {
  const [range] = await BorrowingTransactionModel.aggregate<{
    min: Date;
    max: Date;
  }>([
    { $match: { borrowedAt: { $gte: oldStart, $lte: oldEnd } } },
    { $group: { _id: null, min: { $min: '$borrowedAt' }, max: { $max: '$borrowedAt' } } },
  ]);
  if (!range) return true;
  return new Date(range.min) >= newStart && new Date(range.max) <= newEnd;
}

async function hasBorrowsInRange(startDate: Date, endDate: Date): Promise<boolean> {
  const row = await BorrowingTransactionModel.exists({
    borrowedAt: { $gte: startDate, $lte: endDate },
  });
  return Boolean(row);
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const SemesterService = {
  async list(): Promise<SemesterView[]> {
    const rows = await SemesterModel.find().sort({ startDate: -1 }).lean();
    return (rows as any[]).map(toView);
  },

  async currentAt(now = new Date()): Promise<SemesterView | null> {
    const row = await SemesterModel.findOne({
      startDate: { $lte: now },
      endDate: { $gte: now },
    })
      .sort({ startDate: -1 })
      .lean();
    return row ? toView(row) : null;
  },

  async current(): Promise<SemesterView | null> {
    return this.currentAt(new Date());
  },

  async getById(semesterId: string): Promise<SemesterView> {
    const row = await SemesterModel.findOne({ semesterId }).lean();
    if (!row) throw new NotFoundError(ErrorCodes.SEMESTER_NOT_FOUND, 'Semester not found');
    return toView(row);
  },

  /**
   * Borrowing is only allowed while a semester covers today. The gate runs
   * before a Mongo session opens so a refused borrow cannot consume BRW/TXN
   * counter values.
   */
  async requireActiveAt(now = new Date()): Promise<SemesterView> {
    const active = await this.currentAt(now);
    if (!active) {
      throw new ConflictError(
        ErrorCodes.SEMESTER_REQUIRED,
        'No active semester covers today. Create a semester before recording a borrowing.',
      );
    }
    return active;
  },

  async create(
    input: SemesterInput,
    actorId: string,
    actorRole: Role,
  ): Promise<SemesterView> {
    const normalized = normalizeInput(input);
    const now = new Date();

    // Staff may open the calendar by creating the first active term, or add any
    // future term. Backfilling a term that already started or ended is an
    // administrative correction because it changes the gate retroactively.
    if (actorRole !== 'ADMIN' && normalized.startDate <= now) {
      const hasSemester = await SemesterModel.exists({});
      if (hasSemester || normalized.endDate < now) {
        throw new ForbiddenError(
          'Only an ADMIN can add a semester that has already started. Staff may create the first active term or an upcoming term.',
        );
      }
    }

    await ensureNoOverlap(normalized.startDate, normalized.endDate);

    const doc = await SemesterModel.create({
      semesterId: newId(),
      ...normalized,
      createdBy: actorId,
    });

    await AuditService.record({
      actorId,
      action: 'SEMESTER_CREATE',
      entityType: 'semester',
      entityId: doc.semesterId,
      newValues: normalized,
    });

    return toView(doc);
  },

  async update(
    semesterId: string,
    input: SemesterInput,
    actorId: string,
    actorRole: Role,
  ): Promise<SemesterView> {
    const existing = await SemesterModel.findOne({ semesterId });
    if (!existing) throw new NotFoundError(ErrorCodes.SEMESTER_NOT_FOUND, 'Semester not found');

    if (actorRole !== 'ADMIN') {
      if (existing.startDate <= new Date()) {
        throw new ForbiddenError('Only an ADMIN can edit a semester after it has started.');
      }
      // An upcoming term with records already attached is an edge case (an ADMIN
      // moved its dates), but staff must not be able to rewrite that history.
      if (await hasBorrowsInRange(existing.startDate, existing.endDate)) {
        throw new ForbiddenError('Only an ADMIN can edit a semester that has borrowing records.');
      }
    }

    const normalized = normalizeInput(input, existing);

    // Staff may edit an upcoming term, but moving its start into the past would
    // silently turn it into an active term (and open borrowing) without an
    // administrator's approval.
    if (actorRole !== 'ADMIN' && normalized.startDate <= new Date()) {
      throw new ForbiddenError(
        'Only an ADMIN can move a semester start into the past or edit an active semester.',
      );
    }

    await ensureNoOverlap(normalized.startDate, normalized.endDate, semesterId);

    const datesChanged =
      !sameDay(existing.startDate, normalized.startDate) ||
      !sameDay(existing.endDate, normalized.endDate);
    if (
      datesChanged &&
      !(await rangeCoversExistingBorrows(
        existing.startDate,
        existing.endDate,
        normalized.startDate,
        normalized.endDate,
      ))
    ) {
      throw new ConflictError(
        ErrorCodes.SEMESTER_HAS_BORROWS,
        'Borrowing records already fall inside this semester. The new dates must cover every record.',
      );
    }

    const oldValues = {
      term: existing.term,
      academicYear: existing.academicYear,
      startDate: existing.startDate,
      endDate: existing.endDate,
    };
    existing.set({ ...normalized, updatedBy: actorId });
    await existing.save();

    await AuditService.record({
      actorId,
      action: 'SEMESTER_UPDATE',
      entityType: 'semester',
      entityId: semesterId,
      oldValues,
      newValues: normalized,
    });

    return toView(existing);
  },

  async remove(semesterId: string, actorId: string): Promise<{ semesterId: string }> {
    const existing = await SemesterModel.findOne({ semesterId });
    if (!existing) throw new NotFoundError(ErrorCodes.SEMESTER_NOT_FOUND, 'Semester not found');

    const hasBorrows = await hasBorrowsInRange(existing.startDate, existing.endDate);
    if (hasBorrows) {
      throw new ConflictError(
        ErrorCodes.SEMESTER_HAS_BORROWS,
        'This semester has borrowing records and cannot be deleted.',
      );
    }

    await existing.deleteOne();
    await AuditService.record({
      actorId,
      action: 'SEMESTER_DELETE',
      entityType: 'semester',
      entityId: semesterId,
      oldValues: {
        term: existing.term,
        academicYear: existing.academicYear,
        startDate: existing.startDate,
        endDate: existing.endDate,
      },
    });
    return { semesterId };
  },
};
