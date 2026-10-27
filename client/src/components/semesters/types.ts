import type { SemesterStatus } from '../../types';

export type SemesterSortField = 'semester' | 'academicYear' | 'start' | 'end' | 'status';
export type SemesterSortOrder = 'asc' | 'desc';
export type SemesterScope = 'ALL' | SemesterStatus;

export const SEMESTER_PAGE_SIZES = [10, 25, 50, 100];

/** Dot colour per lifecycle state, shared by the filter tabs and the table pill. */
export const SEMESTER_STATUS_DOT: Record<SemesterStatus, string> = {
  ACTIVE: 'bg-emerald-500',
  UPCOMING: 'bg-amber-500',
  CLOSED: 'bg-slate-400',
};
