// @vitest-environment node
import { describe, test, expect } from 'vitest';
import { statusCount, statusTitle } from '../src/components/registry/types';
import type { InventoryItem, QuantityBuckets } from '../src/types';

const quantities = (overrides: Partial<QuantityBuckets> = {}): QuantityBuckets => ({
  pending: 0,
  available: 8,
  borrowed: 2,
  damaged: 0,
  maintenance: 0,
  missing: 0,
  retired: 0,
  ...overrides,
});

const apparatus = (overrides: Partial<InventoryItem> = {}): InventoryItem => ({
  itemKind: 'APPARATUS',
  itemId: 'apparatus-1',
  unitId: 'group-1',
  code: 'CA-0001',
  catalogCode: 'APPG-0001',
  name: 'Beakers',
  status: 'BORROWED',
  condition: 'GOOD',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  quantity: 1,
  totalQuantity: 10,
  availableQuantity: 8,
  borrowedQuantity: 2,
  quantities: quantities(),
  ...overrides,
});

describe('registry status counts', () => {
  test('shows the borrowed count on an apparatus rollup', () => {
    const row = apparatus();

    expect(statusCount(row)).toBe(2);
    expect(statusTitle(row)).toBe('2 borrowed');
  });

  test('keeps equipment as a single physical item', () => {
    const row = apparatus({ itemKind: 'EQUIPMENT', borrowedQuantity: 1 });

    expect(statusCount(row)).toBeUndefined();
    expect(statusTitle(row)).toBeUndefined();
  });

  test('includes borrowed pieces in a damaged rollup tooltip', () => {
    const row = apparatus({
      status: 'DAMAGED',
      quantities: quantities({ available: 5, borrowed: 2, damaged: 1 }),
    });

    expect(statusCount(row)).toBe(1);
    expect(statusTitle(row)).toBe('1 damaged · 2 borrowed');
  });
});
