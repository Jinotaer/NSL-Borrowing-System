// @vitest-environment node
import { describe, test, expect, beforeEach } from 'vitest';
import { useTransactionStore, cartKey } from '../src/stores/transactionStore';
import type { ItemKind } from '../src/types';

beforeEach(() => useTransactionStore.getState().clear());

// Equipment is one physical item per line. Apparatus is one group line whose
// quantity is the number of pieces being borrowed.
const item = (
  kind: ItemKind,
  id: string,
  unitId: string,
  code = 'EQ-0001',
  maxQuantity?: number,
) => ({
  key: cartKey(kind, id, unitId),
  itemKind: kind,
  itemId: id,
  unitId,
  code,
  name: kind === 'EQUIPMENT' ? 'Compound Microscope' : 'Glass Beaker 250 ml',
  quantity: 1,
  maxQuantity,
  conditionBefore: 'GOOD' as const,
});

// Chemicals are consumables: one line per chemical with an amount, never a
// returnable quantity.
const chemical = (id = 'c1', code = 'CHM-0001') => ({
  key: cartKey('CHEMICAL', id, id),
  itemKind: 'CHEMICAL' as const,
  chemicalId: id,
  code,
  name: 'Sodium Hydroxide',
  unit: 'G' as const,
  remainingAmount: 500,
  amount: '',
});

describe('borrowing cart guards', () => {
  test('adds a chemical line that starts with an empty amount', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(chemical()).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(1);
    expect(useTransactionStore.getState().items[0].itemKind).toBe('CHEMICAL');
  });

  test('blocks the same chemical twice and updates its amount in place', () => {
    const s = useTransactionStore.getState();
    s.addItem(chemical());
    expect(useTransactionStore.getState().addItem(chemical()).ok).toBe(false);
    const key = cartKey('CHEMICAL', 'c1', 'c1');
    expect(useTransactionStore.getState().setAmount(key, '12.5').ok).toBe(true);
    const [line] = useTransactionStore.getState().items;
    expect(line.itemKind === 'CHEMICAL' && line.amount).toBe('12.5');
    expect(useTransactionStore.getState().items).toHaveLength(1);
  });

  test('setQuantity refuses chemical lines', () => {
    const s = useTransactionStore.getState();
    s.addItem(chemical());
    const key = cartKey('CHEMICAL', 'c1', 'c1');
    expect(useTransactionStore.getState().setQuantity(key, 2).ok).toBe(false);
  });

  test('equipment and chemicals coexist in one checkout', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'e1', 'u1')).ok).toBe(true);
    expect(s.addItem(chemical()).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
  });

  test('blocks the same equipment unit twice', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'e1', 'u1')).ok).toBe(true);
    const dup = useTransactionStore.getState().addItem(item('EQUIPMENT', 'e1', 'u1'));
    expect(dup.ok).toBe(false);
    expect(useTransactionStore.getState().items).toHaveLength(1);
  });

  test('scanning the same apparatus group increments its quantity', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 5)).ok).toBe(true);
    expect(useTransactionStore.getState().addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 5)).ok).toBe(true);
    const [line] = useTransactionStore.getState().items;
    expect(line.quantity).toBe(2);
    expect(useTransactionStore.getState().items).toHaveLength(1);
  });

  test('apparatus quantity stops at the available balance', () => {
    const s = useTransactionStore.getState();
    s.addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 2));
    expect(useTransactionStore.getState().addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 2)).ok).toBe(true);
    const capped = useTransactionStore.getState().addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 2));
    expect(capped.ok).toBe(false);
    expect(useTransactionStore.getState().items[0].quantity).toBe(2);
  });

  test('setQuantity clamps apparatus lines to 1..available', () => {
    const s = useTransactionStore.getState();
    s.addItem(item('APPARATUS', 'a1', 'g1', 'BA-0001', 4));
    const key = cartKey('APPARATUS', 'a1', 'g1');
    expect(useTransactionStore.getState().setQuantity(key, 3).ok).toBe(true);
    expect(useTransactionStore.getState().items[0].quantity).toBe(3);
    useTransactionStore.getState().setQuantity(key, 99);
    expect(useTransactionStore.getState().items[0].quantity).toBe(4);
    useTransactionStore.getState().setQuantity(key, 0);
    expect(useTransactionStore.getState().items[0].quantity).toBe(1);
  });

  test('accepts distinct catalogs from the same registry', () => {
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'e1', 'u1')).ok).toBe(true);
    expect(s.addItem(item('EQUIPMENT', 'e2', 'u2')).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
  });

  test('equipment and apparatus coexist in one transaction', () => {
    // Both registries are lendable, so a borrow can mix a microscope with a
    // beaker group. The key is kind+id+unitId, so an equipment id that textually
    // collides with an apparatus id is still two distinct lines.
    const s = useTransactionStore.getState();
    expect(s.addItem(item('EQUIPMENT', 'same-id', 'u1', 'EQ-0001')).ok).toBe(true);
    expect(s.addItem(item('APPARATUS', 'same-id', 'g1', 'BA-0001')).ok).toBe(true);
    expect(useTransactionStore.getState().items).toHaveLength(2);
    expect(cartKey('EQUIPMENT', 'same-id', 'u1')).not.toBe(cartKey('APPARATUS', 'same-id', 'g1'));
  });

  test('a unit id never collides across catalogs in one registry', () => {
    expect(cartKey('EQUIPMENT', 'e1', 'u1')).not.toBe(cartKey('EQUIPMENT', 'e2', 'u1'));
  });

  test('remove + clear', () => {
    const s = useTransactionStore.getState();
    s.addItem(item('APPARATUS', 'a1', 'g7', 'APP-0007'));
    s.removeItem(cartKey('APPARATUS', 'a1', 'g7'));
    expect(useTransactionStore.getState().items).toHaveLength(0);
  });
});
