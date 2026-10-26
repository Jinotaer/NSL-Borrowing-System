// Chemical stock is stored as integer thousandths of the base unit (mL or g).
// Decimal numbers cannot represent 0.1 + 0.2 exactly, and a ledger that drifts
// by a thousandth every scan is worse than one that refuses a fourth decimal.
export const AMOUNT_SCALE = 1000;

export function toMilli(value: number): number {
  return Math.round(Number(value) * AMOUNT_SCALE);
}

export function fromMilli(value: number): number {
  return Math.round(Number(value)) / AMOUNT_SCALE;
}

export const UNIT_LABELS = { ML: 'mL', G: 'g' } as const;
