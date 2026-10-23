import type { Semester, SemesterStatus, SemesterTerm } from '../types';

export const SEMESTER_TERMS: SemesterTerm[] = ['1ST', '2ND', 'SUMMER'];

export const SEMESTER_TERM_LABELS: Record<SemesterTerm, string> = {
  '1ST': '1st Semester',
  '2ND': '2nd Semester',
  SUMMER: 'Summer',
};

export const SEMESTER_STATUS_META: Record<
  SemesterStatus,
  { label: string; className: string }
> = {
  ACTIVE: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  UPCOMING: { label: 'Upcoming', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  CLOSED: { label: 'Closed', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Local YYYY-MM-DD; `toISOString()` would shift the day in UTC-negative zones. */
export function dateOnly(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function todayDateOnly(): string {
  return dateOnly(new Date());
}

/** Default academic year for a new record: Aug-Jul boundary. */
export function defaultAcademicYear(now = new Date()): string {
  const year = now.getFullYear();
  return now.getMonth() >= 7 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

export function defaultTerm(now = new Date()): SemesterTerm {
  const month = now.getMonth(); // 0-11
  if (month >= 7) return '1ST';
  if (month <= 4) return '2ND';
  return 'SUMMER';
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

export function semesterRangeLabel(semester: Pick<Semester, 'startDate' | 'endDate'>): string {
  return `${formatSemesterDate(semester.startDate)} – ${formatSemesterDate(semester.endDate)}`;
}

export function semesterTermLabel(term: SemesterTerm, academicYear: string): string {
  return `${SEMESTER_TERM_LABELS[term]}, AY ${academicYear}`;
}

export function isDateInSemester(value: Date | string, semester: Pick<Semester, 'startDate' | 'endDate'>): boolean {
  const date = value instanceof Date ? value : new Date(value);
  const start = new Date(semester.startDate);
  const end = new Date(semester.endDate);
  return date >= start && date <= end;
}

export interface SemesterMonthOption {
  year: number;
  /** 1-12. */
  month: number;
  /** Stable select value: YYYY-MM. */
  value: string;
  label: string;
  shortLabel: string;
  /** True when the semester begins or ends inside this month. */
  partial: boolean;
  /** True when the month begins after today. */
  future: boolean;
}

/**
 * Months touched by the semester, clipped to its start/end dates. Future months
 * are hidden by default because an active semester has no data for them yet.
 */
export function semesterMonthOptions(
  semester: Pick<Semester, 'startDate' | 'endDate'>,
  options: { includeFuture?: boolean; now?: Date } = {},
): SemesterMonthOption[] {
  const now = options.now ?? new Date();
  const includeFuture = options.includeFuture ?? false;
  const start = new Date(semester.startDate);
  const end = new Date(semester.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const firstMonth = new Date(start.getFullYear(), start.getMonth(), 1);
  const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1);
  const result: SemesterMonthOption[] = [];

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

    result.push({
      year,
      month,
      value: `${year}-${String(month).padStart(2, '0')}`,
      label: `${MONTH_FULL[month - 1]} ${year}`,
      shortLabel: `${MONTH_SHORT[month - 1]} ${year}`,
      partial:
        periodStart.getTime() !== monthStart.getTime() ||
        periodEnd.getTime() !== monthEnd.getTime(),
      future,
    });
  }

  return result;
}

/** Convert the stable YYYY-MM select value back into its parts. */
export function parseMonthValue(value: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}
