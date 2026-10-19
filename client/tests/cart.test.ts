// @vitest-environment node
import { describe, test, expect, beforeEach } from 'vitest';
import { useTransactionStore, cartKey } from '../src/stores/transactionStore';
import type { ItemKind } from '../src/types';

beforeEach(() => useTransactionStore.getState().clear());

// One unit = one physical item. `unitId` is what makes two identical beakers
// from the same batch distinct borrow lines.
const item = (kind: ItemKind, id: string, unitId: string, code = 'EQ-0001') => ({
  key: cartKey(kind, id, unitId),
  itemKind: kind,
  itemId: id,
  unitId,
  code,
  name: kind === 'EQUIPMENT' ? 'Compound Microscope' : 'Glass Beaker 250 ml',
  quantity: 1 as const,
  conditionBefore: 'GOOD' as const,
});

describe('borrowing cart guards', () => {
  test('blocks the same physical unit twice', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'e1', 'u1')).ok).toBe(true);
    const dup = useTransactionStore.getState().addItem(item('EQUIPMENT', 'e1', 'u1'));
    expect(dup.ok).toBe(false);
    expect(useTransactionStore.getState().items).toHaveLength(1);
  });

  test('accepts two units of the same catalog', () => {
    // Two identical beakers from one batch are two distinct objects, so both
    // can go out on the same transaction.
    const s = useTransactionStore.getState();
    expect(s.addItem(item('APPARATUS', 'a1', 'u1')).ok).toBe(true);
    expect(useTransactionStore.getState().addItem(item('APPARATUS', 'a1', 'u2')).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
  });

  test('accepts distinct catalogs from the same registry', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'e1', 'u1')).ok).toBe(true);
    expect(s.addItem(item('EQUIPMENT', 'e2', 'u2')).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
  });

  test('equipment and apparatus coexist in one transaction', () => {
    // Both registries are lendable, so a borrow can mix a microscope with a
    // beaker. The key is kind+id+unitId, so an equipment id that textually
    // collides with an apparatus id is still two distinct lines.
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'same-id', 'u1', 'EQ-0001')).ok).toBe(true);
    expect(s.addItem(item('APPARATUS', 'same-id', 'u1', 'APP-0001')).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
    expect(cartKey('EQUIPMENT', 'same-id', 'u1')).not.toBe(cartKey('APPARATUS', 'same-id', 'u1'));
  });

  test('a unit id never collides across catalogs in one registry', () => {
    expect(cartKey('EQUIPMENT', 'e1', 'u1')).not.toBe(cartKey('EQUIPMENT', 'e2', 'u1'));
  });

  test('remove + clear', () => {
    const s = useTransactionStore.getState();
    s.addItem(item('APPARATUS', 'a1', 'u7', 'APP-0007'));
    s.removeItem(cartKey('APPARATUS', 'a1', 'u7'));
    expect(useTransactionStore.getState().items).toHaveLength(0);
  });
});
