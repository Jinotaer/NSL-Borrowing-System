import { SemesterStatus, SemesterTerm, SEMESTER_TERMS } from '../types/domain';

export const SEMESTER_TERM_LABELS: Record<SemesterTerm, string> = {
  '1ST': '1st Semester',
  '2ND': '2nd Semester',
  SUMMER: 'Summer',
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Academic years are written with a plain hyphen, e.g. 2025-2026. */
export function normalizeAcademicYear(value: string): string {
  return value.trim().replace(/[\u2010-\u2015]/g, '-');
}

export function isSemesterTerm(value: unknown): value is SemesterTerm {
  return typeof value === 'string' && (SEMESTER_TERMS as readonly string[]).includes(value);
}

export function isAcademicYear(value: string): boolean {
  return /^\d{4}-\d{4}$/.test(value);
}

export function semesterLabel(term: SemesterTerm, academicYear: string): string {
  return `${SEMESTER_TERM_LABELS[term]}, AY ${academicYear}`;
}

/**
 * A date-only value names a local calendar day, not a UTC instant. Parsing it
 * with `new Date('YYYY-MM-DD')` would treat it as UTC midnight, which can land on
 * the previous day in timezones behind UTC.
 */
export function parseSemesterDate(value: string | Date, edge: 'start' | 'end' = 'start'): Date {
  if (value instanceof Date) return new Date(value.getTime());
  if (DATE_ONLY.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = edge === 'end'
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
    // `new Date(2026, 1, 30)` silently rolls over to March. Reject that instead
    // of accepting a typo as a valid semester boundary.
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return new Date(NaN);
    }
    return date;
  }
  return new Date(value);
}

export function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 23, 59, 59, 999);
}

/** Local YYYY-MM-DD, used to seed an edit form from a stored date. */
export function dateOnlyValue(value: Date): string {
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** A semester is active through the end of its end date. */
export function semesterStatus(start: Date, end: Date, now = new Date()): SemesterStatus {
  if (now < start) return 'UPCOMING';
  if (now > end) return 'CLOSED';
  return 'ACTIVE';
}

export function formatSemesterDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function monthShortLabel(year: number, month: number): string {
  return `${new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' })} ${year}`;
}

export function monthFullLabel(year: number, month: number): string {
  return `${new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })} ${year}`;
}

export interface SemesterMonth {
  year: number;
  /** 1-12. */
  month: number;
  label: string;
  start: Date;
  end: Date;
  /** True when the semester starts or ends inside this calendar month. */
  partial: boolean;
  /** True when the month starts after `now`. */
  future: boolean;
}

/**
 * Calendar months touched by a semester, clipped to the exact semester range.
 * Future months are omitted for an active semester; a closed semester returns
 * every month.
 */
export function semesterMonths(
  start: Date,
  end: Date,
  options: { now?: Date; includeFuture?: boolean } = {},
): SemesterMonth[] {
  const now = options.now ?? new Date();
  const includeFuture = options.includeFuture ?? false;
  const firstMonth = new Date(start.getFullYear(), start.getMonth(), 1);
  const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1);
  const months: SemesterMonth[] = [];

  for (
    let cursor = firstMonth;
    cursor.getTime() <= lastMonth.getTime();
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  ) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth() + 1;
    const monthStart = new Date(year, month - 1, 1, 0, 0, 0, 0);
    const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
    const periodStart = new Date(Math.max(monthStart.getTime(), start.getTime()));
    const periodEnd = new Date(Math.min(monthEnd.getTime(), end.getTime()));
    if (periodStart > periodEnd) continue;

    const future = periodStart.getTime() > now.getTime();
    if (future && !includeFuture) continue;

    months.push({
      year,
      month,
      label: monthFullLabel(year, month),
      start: periodStart,
      end: periodEnd,
      partial:
        periodStart.getTime() !== monthStart.getTime() ||
        periodEnd.getTime() !== monthEnd.getTime(),
      future,
    });
  }

  return months;
}

/**
 * Clip a calendar month to the semester. Returns null when the month is wholly
 * outside the semester.
 */
export function clipMonthToSemester(
  year: number,
  month: number,
  start: Date,
  end: Date,
): { start: Date; end: Date; partial: boolean } | null {
  const monthStart = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
  const periodStart = new Date(Math.max(monthStart.getTime(), start.getTime()));
  const periodEnd = new Date(Math.min(monthEnd.getTime(), end.getTime()));
  if (periodStart > periodEnd) return null;
  return {
    start: periodStart,
    end: periodEnd,
    partial:
      periodStart.getTime() !== monthStart.getTime() ||
      periodEnd.getTime() !== monthEnd.getTime(),
  };
}
