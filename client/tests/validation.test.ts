// @vitest-environment node
import { describe, test, expect } from 'vitest';
import { borrowerSchema, cartItemSchema, updateStaffSchema, equipmentSchema, editItemSchema, returnItemSchema, apparatusSchema, addUnitsSchema } from '../src/schemas';
import { friendlyError } from '../src/constants';
import { toError } from '../src/services/api/client';

describe('borrower validation (UX mirror of backend)', () => {
  test('rejects missing ID number', () => {
    const r = borrowerSchema.safeParse({ borrowerType: 'STUDENT', fullName: 'Juan Dela Cruz', studentId: '', college: 'College of Arts and Sciences' });
    expect(r.success).toBe(false);
  });
  test('rejects a borrower with no college', () => {
    const r = borrowerSchema.safeParse({ borrowerType: 'STUDENT', fullName: 'Juan Dela Cruz', studentId: '2026-0142', college: '' });
    expect(r.success).toBe(false);
  });
  test('accepts faculty with a department and no course', () => {
    const r = borrowerSchema.safeParse({
      borrowerType: 'FACULTY', fullName: 'Dr. Reyes', studentId: 'F-001',
      college: 'College of Arts and Science', department: 'Department of Physics',
    });
    expect(r.success).toBe(true);
  });
  test('requires a department for faculty', () => {
    const r = borrowerSchema.safeParse({
      borrowerType: 'FACULTY', fullName: 'Dr. Reyes', studentId: 'F-001',
      college: 'College of Arts and Science',
    });
    expect(r.success).toBe(false);
  });
  test('does not require a department for students', () => {
    const r = borrowerSchema.safeParse({
      borrowerType: 'STUDENT', fullName: 'Juan Dela Cruz', studentId: '2026-0142',
      college: 'College of Business',
    });
    expect(r.success).toBe(true);
  });
  test('rejects a cart line with no unit', () => {
    expect(cartItemSchema.safeParse({
      itemKind: 'EQUIPMENT', itemId: 'x', unitId: '', quantity: 1, conditionBefore: 'GOOD',
    }).success).toBe(false);
  });
  test('accepts a counted apparatus line', () => {
    expect(cartItemSchema.safeParse({
      itemKind: 'APPARATUS', itemId: 'a1', unitId: 'g1', quantity: 12, conditionBefore: 'GOOD',
    }).success).toBe(true);
    expect(cartItemSchema.safeParse({
      itemKind: 'APPARATUS', itemId: 'a1', unitId: 'g1', quantity: 0, conditionBefore: 'GOOD',
    }).success).toBe(false);
  });
  test('a return body names the condition and can carry a partial quantity', () => {
    expect(returnItemSchema.safeParse({ conditionAfter: 'GOOD' }).success).toBe(true);
    expect(returnItemSchema.safeParse({ conditionAfter: 'GOOD', quantity: 3 }).success).toBe(true);
    expect(returnItemSchema.safeParse({ conditionAfter: 'GOOD', quantity: 0 }).success).toBe(false);
    expect(returnItemSchema.safeParse({ conditionAfter: 'SHREDDED' }).success).toBe(false);
  });
});

describe('staff ID edit validation', () => {
  test('accepts a well-formed ID number', () => {
    expect(updateStaffSchema.safeParse({ idNumber: 'emp-00123' }).success).toBe(true);
  });
  test('rejects an ID number with spaces or symbols', () => {
    expect(updateStaffSchema.safeParse({ idNumber: 'bad id!' }).success).toBe(false);
  });
  test('rejects a blank ID number', () => {
    expect(updateStaffSchema.safeParse({ idNumber: '' }).success).toBe(false);
  });
});

describe('equipment registration validation', () => {
  test('accepts equipment with or without a serial number', () => {
    expect(equipmentSchema.safeParse({ name: 'Microscope' }).success).toBe(true);
    expect(equipmentSchema.safeParse({ name: 'Microscope', serialNumber: '' }).success).toBe(true);
  });
  test('accepts a serialized equipment item', () => {
    expect(equipmentSchema.safeParse({ name: 'Microscope', serialNumber: 'SN-001' }).success).toBe(true);
  });
});

describe('apparatus group validation', () => {
  test('requires an opening count from 1 to 500', () => {
    expect(apparatusSchema.safeParse({ name: 'Beaker', initialQuantity: 0 }).success).toBe(false);
    expect(apparatusSchema.safeParse({ name: 'Beaker', initialQuantity: 501 }).success).toBe(false);
    expect(apparatusSchema.safeParse({ name: 'Beaker', initialQuantity: 30 }).success).toBe(true);
  });
  test('adds a counted batch with a condition', () => {
    expect(addUnitsSchema.safeParse({ count: 10, condition: 'FAIR' }).success).toBe(true);
    expect(addUnitsSchema.safeParse({ count: 0 }).success).toBe(false);
    expect(addUnitsSchema.safeParse({ count: 1, condition: 'SHREDDED' }).success).toBe(false);
  });
});

describe('registry item edit validation', () => {
  test('requires a name but not a serial for an equipment target', () => {
    expect(editItemSchema.safeParse({
      name: '', registry: 'EQUIPMENT', serialNumber: '',
    }).success).toBe(false);
    expect(editItemSchema.safeParse({
      name: 'Microscope', registry: 'EQUIPMENT', serialNumber: '',
    }).success).toBe(true);
    expect(editItemSchema.safeParse({
      name: 'Microscope', registry: 'EQUIPMENT',
    }).success).toBe(true);
  });
  test('accepts a corrected equipment name and serial', () => {
    expect(editItemSchema.safeParse({
      name: 'Microscope', registry: 'EQUIPMENT', serialNumber: 'SN-002',
    }).success).toBe(true);
  });
  test('requires a category for an apparatus target', () => {
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: '',
    }).success).toBe(false);
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'cat-glassware',
    }).success).toBe(true);
  });
  test('requires a name when Other is chosen', () => {
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'OTHER', otherCategory: '',
    }).success).toBe(false);
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'OTHER', otherCategory: 'Glassware',
    }).success).toBe(true);
  });
  test('allows a blank custom prefix but rejects a one-letter prefix', () => {
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'cat-glassware', otherCategoryPrefix: '',
    }).success).toBe(true);
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'cat-glassware', otherCategoryPrefix: 'G',
    }).success).toBe(true); // hidden stale value is not sent
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'OTHER', otherCategory: 'Glassware', otherCategoryPrefix: 'G',
    }).success).toBe(false);
    expect(editItemSchema.safeParse({
      name: 'Beaker', registry: 'APPARATUS', categoryId: 'OTHER', otherCategory: 'Glassware', otherCategoryPrefix: 'GW',
    }).success).toBe(true);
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
