import {
  apparatusStatusLabel,
  chemicalQuantityText,
  equipmentStatusLabel,
  formatAmount,
  formatInspectionDate,
  pluralizeLabel,
} from '../src/reports/inventoryPdf';

describe('BukSU inventory PDF helpers', () => {
  test('formatAmount trims trailing zeros', () => {
    expect(formatAmount(15)).toBe('15');
    expect(formatAmount(2.5)).toBe('2.5');
    expect(formatAmount(0.125)).toBe('0.125');
  });

  test('pluralizeLabel handles presets and custom labels', () => {
    expect(pluralizeLabel('bottle', 1)).toBe('bottle');
    expect(pluralizeLabel('bottle', 2)).toBe('bottles');
    expect(pluralizeLabel('box', 3)).toBe('boxes');
    expect(pluralizeLabel('set', 2)).toBe('sets');
    expect(pluralizeLabel('pack', 2)).toBe('packs');
  });

  test('chemicalQuantityText prefers whole packages', () => {
    expect(
      chemicalQuantityText({
        unit: 'ML',
        remainingMilli: 1_000_000,
        packageSizeMilli: 500_000,
        packageLabel: 'Bottle',
      }),
    ).toBe('2 Bottles');

    expect(
      chemicalQuantityText({
        unit: 'G',
        remainingMilli: 250_000,
        packageSizeMilli: 500_000,
        packageLabel: 'Pack',
      }),
    ).toBe('250 g');
  });

  test('status labels match the official form wording', () => {
    expect(apparatusStatusLabel('AVAILABLE')).toBe('Serviceable');
    expect(apparatusStatusLabel('MAINTENANCE')).toBe('For repair');
    expect(apparatusStatusLabel('DAMAGED')).toBe('Damaged');
    expect(apparatusStatusLabel('EMPTY')).toBe('Not available');

    expect(equipmentStatusLabel(['AVAILABLE'])).toBe('Serviceable');
    expect(equipmentStatusLabel(['AVAILABLE', 'DAMAGED'])).toBe('Damaged');
    expect(equipmentStatusLabel([])).toBe('Not available');
  });

  test('formatInspectionDate prints the long date and ISO filename date', () => {
    expect(formatInspectionDate('2025-12-26')).toEqual({
      display: 'December 26, 2025',
      iso: '2025-12-26',
    });
  });
});
