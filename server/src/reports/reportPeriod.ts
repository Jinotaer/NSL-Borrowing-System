import { SemesterService } from '../services/SemesterService';
import type { SemesterView } from '../services/SemesterService';
import { ValidationError } from '../errors/AppError';
import { dateOnlyValue, parseSemesterDate, semesterStatus } from '../utils/semester';

/**
 * Resolve the semester for an Excel export. A saved semester wins; an explicit
 * custom range is kept for direct API callers and old tests; otherwise use the
 * semester active today so a normal export cannot silently use a calendar year.
 */
export async function resolveReportSemester(params: {
  semesterId?: string;
  semesterStart?: string;
  semesterEnd?: string;
}): Promise<SemesterView | null> {
  if (params.semesterId) return SemesterService.getById(params.semesterId);

  if (params.semesterStart || params.semesterEnd) {
    if (!params.semesterStart || !params.semesterEnd) {
      throw new ValidationError('Provide both the semester start and end dates, or neither.');
    }
    const startDate = parseSemesterDate(params.semesterStart, 'start');
    const endDate = parseSemesterDate(params.semesterEnd, 'end');
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new ValidationError('Semester start and end must be valid dates');
    }
    if (endDate <= startDate) {
      throw new ValidationError('Semester end must be after the start');
    }
    return {
      semesterId: 'custom',
      term: '1ST',
      academicYear: '',
      label: 'Custom range',
      startDate,
      endDate,
      status: semesterStatus(startDate, endDate),
      createdBy: '',
    };
  }

  return SemesterService.current();
}

export function semesterStockParams(semester: SemesterView): { semesterId?: string; start?: string; end?: string } {
  if (semester.semesterId && semester.semesterId !== 'custom') {
    return { semesterId: semester.semesterId };
  }
  return {
    start: dateOnlyValue(semester.startDate),
    end: dateOnlyValue(semester.endDate),
  };
}
