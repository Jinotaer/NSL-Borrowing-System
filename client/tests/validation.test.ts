// @vitest-environment node
import { describe, test, expect } from 'vitest';
import { borrowerSchema, cartItemSchema } from '../src/schemas';
import { friendlyError } from '../src/constants';
import { toError } from '../src/services/api/client';

describe('borrower validation (UX mirror of backend)', () => {
  test('rejects missing ID number', () => {
    const r = borrowerSchema.safeParse({ borrowerType: 'STUDENT', fullName: 'Juan Dela Cruz', institutionalIdNumber: '', department: 'Science' });
    expect(r.success).toBe(false);
  });
  test('accepts faculty without course', () => {
    const r = borrowerSchema.safeParse({ borrowerType: 'FACULTY', fullName: 'Dr. Reyes', institutionalIdNumber: 'F-001', department: 'Physics' });
    expect(r.success).toBe(true);
  });
  test('rejects zero cart quantity', () => {
    expect(cartItemSchema.safeParse({ equipmentId: 'x', quantity: 0, conditionBefore: 'GOOD' }).success).toBe(false);
  });
});

describe('error mapping', () => {
  test('known backend code → staff sentence', () => {
    expect(friendlyError('EQUIPMENT_UNAVAILABLE')).toMatch(/unavailable/i);
  });
  test('network failure without response → LOCAL_API_UNREACHABLE', () => {
    const n = toError({ code: 'ERR_NETWORK', isAxiosError: true, response: undefined });
    expect(n.code).toBe('LOCAL_API_UNREACHABLE');
  });
});
