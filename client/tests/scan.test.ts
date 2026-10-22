// @vitest-environment node
import { describe, test, expect } from 'vitest';
import { createScanDeduper, isUnitCode, normalizeScan } from '../src/lib/scan';

describe('barcode scan helpers', () => {
  test('accepts complete unit codes from both registries', () => {
    expect(isUnitCode('EQ-0001')).toBe(true);
    expect(isUnitCode('BA-0001')).toBe(true);
    expect(isUnitCode('CA-0042')).toBe(true);
    expect(isUnitCode('APP-9999')).toBe(true);
    expect(isUnitCode(' eq-0001 ')).toBe(true);
  });

  test('rejects catalog, borrowing, partial and malformed codes', () => {
    expect(isUnitCode('EQG-0001')).toBe(false);
    expect(isUnitCode('APPG-0001')).toBe(false);
    expect(isUnitCode('TXN-00001')).toBe(false);
    expect(isUnitCode('BRW-00001')).toBe(false);
    expect(isUnitCode('EQ-001')).toBe(false);
    expect(isUnitCode('EQ-00001')).toBe(false);
    expect(isUnitCode('EQ0001')).toBe(false);
    expect(isUnitCode('')).toBe(false);
  });

  test('normalizes scanner whitespace and case', () => {
    expect(normalizeScan(' ba-0042\r\n')).toBe('BA-0042');
  });

  test('ignores the terminator copy of the same scan', () => {
    const dedupe = createScanDeduper(500);
    expect(dedupe('EQ-0001', 1000)).toBe(true);
    expect(dedupe(' eq-0001 ', 1200)).toBe(false);
  });

  test('allows a different code immediately', () => {
    const dedupe = createScanDeduper(500);
    expect(dedupe('EQ-0001', 1000)).toBe(true);
    expect(dedupe('BA-0001', 1000)).toBe(true);
  });

  test('allows the same code again after the window', () => {
    const dedupe = createScanDeduper(500);
    expect(dedupe('EQ-0001', 1000)).toBe(true);
    expect(dedupe('EQ-0001', 1500)).toBe(true);
    expect(dedupe('EQ-0001', 1600)).toBe(false);
  });

  test('ignores empty scans', () => {
    const dedupe = createScanDeduper(500);
    expect(dedupe('   ', 1000)).toBe(false);
  });
});
