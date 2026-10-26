// Only item/group codes are scannable: EQ-####, category-prefixed apparatus
// group codes (BA-0001, CA-0001), and the legacy APP-#### series. The server owns the same
// contract in server/src/utils/ids.ts, but the client needs to recognise a
// completed scan before the scanner's Enter/Tab terminator arrives.
const UNIT_CODE_RE = /^(APP|[A-Z]{2})-\d{4}$/;
const CHEMICAL_CODE_RE = /^CHM-\d{4}$/;

export const SCAN_DEDUPE_MS = 700;

export type ScanDeduper = (code: string, now?: number) => boolean;

export function normalizeScan(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isUnitCode(raw: string): boolean {
  return UNIT_CODE_RE.test(normalizeScan(raw));
}

/** Consumable chemical codes are scannable, but are not lendable items. */
export function isChemicalCode(raw: string): boolean {
  return CHEMICAL_CODE_RE.test(normalizeScan(raw));
}

/** Ignore the same code when the scanner also sends Enter/Tab after the data. */
export function createScanDeduper(windowMs = SCAN_DEDUPE_MS): ScanDeduper {
  let last: { code: string; at: number } | null = null;
  return (raw, now = Date.now()) => {
    const code = normalizeScan(raw);
    if (!code) return false;
    if (last && last.code === code && now - last.at < windowMs) return false;
    last = { code, at: now };
    return true;
  };
}
