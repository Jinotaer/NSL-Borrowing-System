// @vitest-environment node
import { describe, test, expect } from 'vitest';
import {
  dateOnly,
  defaultAcademicYear,
  defaultTerm,
  isDateInSemester,
  parseMonthValue,
  semesterMonthOptions,
  semesterRangeLabel,
  semesterTermLabel,
} from '../src/lib/semester';

// Local constructors matter here: the helpers are deliberately timezone-safe,
// and a fixed UTC instant would shift the calendar day in UTC+8.
const aug12 = new Date(2026, 7, 12);
const dec12 = new Date(2026, 11, 12);

describe('semester date helpers', () => {
  test('formats a date without shifting the local calendar day', () => {
    expect(dateOnly(new Date(2026, 7, 12, 23, 30))).toBe('2026-08-12');
    expect(dateOnly('not a date')).toBe('');
  });

  test('defaults a new academic year at the August boundary', () => {
    expect(defaultAcademicYear(new Date(2026, 7, 1))).toBe('2026-2027');
    expect(defaultAcademicYear(new Date(2026, 6, 31))).toBe('2025-2026');
  });

  test('defaults the term from the month', () => {
    expect(defaultTerm(new Date(2026, 7, 12))).toBe('1ST');
    expect(defaultTerm(new Date(2026, 0, 12))).toBe('2ND');
    expect(defaultTerm(new Date(2026, 5, 12))).toBe('SUMMER');
  });

  test('builds a readable term and range label', () => {
    expect(semesterTermLabel('1ST', '2026-2027')).toBe('1st Semester, AY 2026-2027');
    expect(semesterRangeLabel({ startDate: aug12, endDate: dec12 })).toContain('2026');
  });

  test('checks that a timestamp is inside the semester window', () => {
    const semester = { startDate: aug12, endDate: dec12 };
    expect(isDateInSemester(new Date(2026, 9, 23), semester)).toBe(true);
    expect(isDateInSemester(new Date(2026, 7, 11), semester)).toBe(false);
    expect(isDateInSemester(new Date(2026, 11, 13), semester)).toBe(false);
  });
});

describe('semester month options', () => {
  test('offers only months that have started, and flags clipped bookends', () => {
    const options = semesterMonthOptions(
      { startDate: aug12, endDate: dec12 },
      { now: new Date(2026, 9, 23) },
    );

    expect(options.map((option) => option.value)).toEqual([
      '2026-08', '2026-09', '2026-10',
    ]);
    expect(options[0]).toMatchObject({
      year: 2026,
      month: 8,
      label: 'August 2026',
      shortLabel: 'Aug 2026',
      partial: true,
      future: false,
    });
    expect(options[1]).toMatchObject({ month: 9, partial: false, future: false });
    expect(options[2]).toMatchObject({ month: 10, partial: false, future: false });
  });

  test('can include future months for a whole-semester export', () => {
    const options = semesterMonthOptions(
      { startDate: aug12, endDate: dec12 },
      { now: new Date(2026, 9, 23), includeFuture: true },
    );

    expect(options.map((option) => option.value)).toEqual([
      '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ]);
    expect(options[4]).toMatchObject({ month: 12, partial: true, future: true });
  });

  test('returns no options for an invalid range', () => {
    expect(
      semesterMonthOptions({ startDate: 'not a date', endDate: dec12 }),
    ).toEqual([]);
  });

  test('parses stable YYYY-MM select values', () => {
    expect(parseMonthValue('2026-08')).toEqual({ year: 2026, month: 8 });
    expect(parseMonthValue('2026-13')).toBeNull();
    expect(parseMonthValue('August 2026')).toBeNull();
  });
});
