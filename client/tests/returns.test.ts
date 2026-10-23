// @vitest-environment node
import { describe, test, expect } from 'vitest';
import {
  batchStatusOf,
  batchStatusOfTransactions,
  canProcessReturn,
  isTransactionSettled,
  outstandingUnits,
} from '../src/lib/borrowing';
import type { BorrowingItem } from '../src/types';

const line = (quantity: number, returnedQuantity = 0): BorrowingItem => ({
  itemKind: 'APPARATUS',
  itemId: 'a1',
  unitId: 'g1',
  code: 'BA-0001',
  catalogCode: 'APPG-0001',
  name: 'Glass Beaker 250 ml',
  quantity,
  returnedQuantity,
  conditionBefore: 'GOOD',
});

describe('return state helpers', () => {
  test('only an active item transaction is returnable', () => {
    expect(canProcessReturn({ status: 'ACTIVE' })).toBe(true);
    expect(canProcessReturn({ status: 'COMPLETED' })).toBe(false);
    expect(canProcessReturn({ status: 'CANCELLED' })).toBe(false);
    expect(canProcessReturn(undefined)).toBe(false);
  });

  test('a completed or cancelled transaction is settled', () => {
    expect(isTransactionSettled({ status: 'COMPLETED' })).toBe(true);
    expect(isTransactionSettled({ status: 'CANCELLED' })).toBe(true);
    expect(isTransactionSettled({ status: 'ACTIVE' })).toBe(false);
    expect(isTransactionSettled(undefined)).toBe(false);
  });

  test('outstanding units subtract what was already returned', () => {
    expect(outstandingUnits({ status: 'ACTIVE', item: line(1) })).toBe(1);
    expect(outstandingUnits({ status: 'ACTIVE', item: line(5) })).toBe(5);
    expect(outstandingUnits({ status: 'ACTIVE', item: line(5, 2) })).toBe(3);
    expect(outstandingUnits({ status: 'ACTIVE', item: line(5, 5) })).toBe(0);
    expect(outstandingUnits({ status: 'COMPLETED', item: line(5, 5) })).toBe(0);
    expect(outstandingUnits(undefined)).toBe(0);
  });

  test('a batch rolls its item statuses into one label', () => {
    expect(batchStatusOf(['ACTIVE', 'ACTIVE'])).toBe('ACTIVE');
    expect(batchStatusOfTransactions([{ status: 'ACTIVE' }, { status: 'ACTIVE' }])).toBe('ACTIVE');
    expect(batchStatusOf(['COMPLETED', 'ACTIVE'])).toBe('PARTIALLY_RETURNED');
    expect(batchStatusOf(['COMPLETED', 'COMPLETED'])).toBe('COMPLETED');
    expect(batchStatusOf(['CANCELLED'])).toBe('CANCELLED');
    expect(batchStatusOf([])).toBe('CANCELLED');
  });
});
