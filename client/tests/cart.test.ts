// @vitest-environment node
import { describe, test, expect, beforeEach } from 'vitest';
import { useTransactionStore } from '../src/stores/transactionStore';

beforeEach(() => useTransactionStore.getState().clear());

describe('borrowing cart guards', () => {
  test('blocks duplicate individual unit', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem({ key: 'u1', equipmentId: 'e1', equipmentName: 'Microscope', unitId: 'u1', quantity: 1, conditionBefore: 'GOOD' }).ok).toBe(true);
    const dup = useTransactionStore.getState().addItem({ key: 'u1', equipmentId: 'e1', equipmentName: 'Microscope', unitId: 'u1', quantity: 1, conditionBefore: 'GOOD' });
    expect(dup.ok).toBe(false);
    expect(useTransactionStore.getState().items).toHaveLength(1);
  });
  test('accepts distinct units of the same equipment', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem({ key: 'u1', equipmentId: 'e1', equipmentName: 'Microscope', unitId: 'u1', quantity: 1, conditionBefore: 'GOOD' }).ok).toBe(true);
    expect(s.addItem({ key: 'u2', equipmentId: 'e1', equipmentName: 'Microscope', unitId: 'u2', quantity: 1, conditionBefore: 'GOOD' }).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
  });
  test('remove + clear', () => {
    const s = useTransactionStore.getState();
    s.addItem({ key: 'u1', equipmentId: 'e1', equipmentName: 'Microscope', unitId: 'u1', quantity: 1, conditionBefore: 'GOOD' });
    s.removeItem('u1');
    expect(useTransactionStore.getState().items).toHaveLength(0);
  });
});
