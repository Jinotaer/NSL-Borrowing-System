// @vitest-environment node
import { describe, test, expect } from 'vitest';
import {
  canProcessReturn,
  isTransactionSettled,
  outstandingQuantity,
  outstandingUnits,
  remainingAfterReturn,
} from '../src/lib/borrowing';

const line = (quantity: number, returnedQuantity: number) => ({ quantity, returnedQuantity });

describe('return state helpers', () => {
  test('counts only what is still out', () => {
    expect(outstandingQuantity(line(1, 0))).toBe(1);
    expect(outstandingQuantity(line(1, 1))).toBe(0);
    expect(outstandingUnits({ items: [line(1, 0), line(1, 1)] })).toBe(1);
  });

  test('a completed or cancelled transaction is settled even with stale lines', () => {
    expect(isTransactionSettled({ status: 'COMPLETED', items: [line(1, 1)] })).toBe(true);
    expect(isTransactionSettled({ status: 'CANCELLED', items: [line(1, 0)] })).toBe(true);
    expect(isTransactionSettled({ status: 'ACTIVE', items: [line(1, 1)] })).toBe(true);
    expect(isTransactionSettled({ status: 'PARTIALLY_RETURNED', items: [line(1, 0)] })).toBe(false);
    expect(isTransactionSettled(undefined)).toBe(false);
  });

  test('the return flow is offered only while units are still out', () => {
    expect(canProcessReturn({ status: 'ACTIVE', items: [line(1, 0)] })).toBe(true);
    expect(canProcessReturn({ status: 'PARTIALLY_RETURNED', items: [line(1, 0)] })).toBe(true);
    expect(canProcessReturn({ status: 'COMPLETED', items: [line(1, 0)] })).toBe(false);
    expect(canProcessReturn({ status: 'CANCELLED', items: [line(1, 0)] })).toBe(false);
    expect(canProcessReturn({ status: 'ACTIVE', items: [line(1, 1)] })).toBe(false);
  });

  test('the success message subtracts the submitted return from the old snapshot', () => {
    const txn = { items: [line(1, 0), line(1, 0)] };
    expect(remainingAfterReturn(txn, 1)).toBe(1);
    expect(remainingAfterReturn(txn, 2)).toBe(0);
    expect(remainingAfterReturn(txn, 5)).toBe(0);
  });
});
