import { z } from 'zod';

const dateOnly = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const semesterFields = {
  term: z.enum(['1ST', '2ND', 'SUMMER']),
  academicYear: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{4}$/, 'Academic year must look like 2025-2026'),
  startDate: dateOnly,
  endDate: dateOnly,
};

export const createSemesterSchema = z.object({
  body: z.object(semesterFields),
});

export const updateSemesterSchema = z.object({
  params: z.object({ semesterId: z.string().min(1) }),
  body: z.object(semesterFields).partial(),
});
