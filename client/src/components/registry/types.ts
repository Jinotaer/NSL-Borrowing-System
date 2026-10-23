// Shared bits for the two registries. Equipment = instruments/machines,
// Apparatus = containers/tools. They are peers, so most of the table markup and
// all of the status styling lives here once.
import { z } from 'zod';
import { equipmentSchema, apparatusSchema, addUnitsSchema } from '../../schemas';
import type { CatalogStatus, UnitStatus } from '../../types';

export type EqForm = z.infer<typeof equipmentSchema>;
export type ApparatusForm = z.infer<typeof apparatusSchema>;
export type AddUnitsForm = z.infer<typeof addUnitsSchema>;
export type SortField = 'name' | 'code';
export type SortOrder = 'asc' | 'desc';
export type StatusFilter = 'ACTIVE' | 'ARCHIVED';
export type KindFilter = 'ALL' | 'EQUIPMENT' | 'APPARATUS';

export type RegistryKind = 'EQUIPMENT' | 'APPARATUS';

export interface PrintTarget {
  code: string;
  name: string;
  serialNumber?: string;
}

export const REGISTRY_META: Record<RegistryKind, {
  label: string;
  plural: string;
  prefix: string;
  /** Fixed equipment stem; apparatus stems come from the selected category. */
  itemPrefix: string;
  definition: string;
  examples: string;
}> = {
  EQUIPMENT: {
    label: 'Equipment',
    plural: 'Equipment',
    prefix: 'EQG',
    itemPrefix: 'EQ',
    definition: 'Instruments and machines used to conduct experiments, take measurements or analyse samples.',
    examples: 'microscopes, centrifuges, micropipettes, analytical balances',
  },
  APPARATUS: {
    label: 'Apparatus',
    plural: 'Apparatus',
    prefix: 'APPG',
    itemPrefix: 'APP', // legacy; new apparatus codes use category.codePrefix
    definition: 'Containers, tools and devices used to hold, mix, heat, measure or transfer substances.',
    examples: 'beakers, test tubes, flasks, graduated cylinders',
  },
};

// A catalog has no status of its own — the server rolls its stock up into one of
// these. EMPTY means no stock; PENDING_VERIFICATION means the opening count has
// not been confirmed and the group cannot be borrowed yet.
export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'PENDING_VERIFICATION', label: 'Awaiting count check' },
  { value: 'BORROWED', label: 'Borrowed' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'LOST', label: 'Lost' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'EMPTY', label: 'No items yet' },
];

export const STATUS_STYLES: Record<string, { label: string; wrap: string; dot: string }> = {
  AVAILABLE: { label: 'Available', wrap: 'bg-emerald-50 text-emerald-700 border-emerald-200/60', dot: 'bg-emerald-500' },
  PENDING_VERIFICATION: { label: 'Awaiting count check', wrap: 'bg-amber-50 text-amber-900 border-amber-200/70', dot: 'bg-amber-500' },
  BORROWED: { label: 'Borrowed', wrap: 'bg-amber-50 text-amber-800 border-amber-200/60', dot: 'bg-amber-500' },
  MAINTENANCE: { label: 'Maintenance', wrap: 'bg-blue-50 text-blue-800 border-blue-200/60', dot: 'bg-blue-500' },
  DAMAGED: { label: 'Damaged', wrap: 'bg-red-50 text-red-700 border-red-200/60', dot: 'bg-red-500' },
  LOST: { label: 'Lost', wrap: 'bg-red-50 text-red-700 border-red-200/60', dot: 'bg-red-600' },
  RETIRED: { label: 'Retired', wrap: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-400' },
  EMPTY: { label: 'No items yet', wrap: 'bg-slate-100 text-slate-600 border-dashed border-slate-300', dot: 'bg-slate-300' },
};

/** True when the group has verified, available stock staff can lend out. */
export function isLendable(row: {
  availableQuantity?: number;
  openingVerified?: boolean;
}): boolean {
  return (row.availableQuantity ?? 0) > 0 && row.openingVerified !== false;
}

/** Compact availability readout for a row: "9 of 12 available". */
export function unitSummary(row: {
  totalQuantity?: number;
  availableQuantity?: number;
  status?: CatalogStatus;
}): string {
  const total = row.totalQuantity ?? 0;
  if (total === 0) return 'No items yet';
  if (row.status === 'PENDING_VERIFICATION') return `${total} awaiting verification`;
  return `${row.availableQuantity ?? 0} of ${total}`;
}

export const UNIT_STATUS_ORDER: UnitStatus[] = [
  'AVAILABLE', 'BORROWED', 'MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED',
];
