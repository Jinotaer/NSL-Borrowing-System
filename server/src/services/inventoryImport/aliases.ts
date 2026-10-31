import type { Condition } from '../../types/domain';
import type { ChemicalForm, Field, InventoryImportKind } from './types';

export const FIELD_LABELS: Record<Field, string> = {
  name: 'Name',
  category: 'Category',
  supplier: 'Supplier',
  dateIn: 'Date In',
  description: 'Description',
  condition: 'Condition',
  serialNumber: 'Serial Number',
  quantity: 'Quantity',
  unitLabel: 'Unit Label',
  form: 'Form',
  packageLabel: 'Package Label',
  packageSize: 'Package Size',
  sizeUnit: 'Unit',
  packageCount: 'Package Count',
  casNumber: 'CAS No.',
  expirationDate: 'Expiration Date',
  location: 'Location',
  specification: 'Specification',
};

const NAME_ALIASES = [
  'name', 'item', 'itemname', 'equipment', 'equipmentname', 'apparatus',
  'apparatusname', 'chemical', 'chemicalname', 'particulars',
];
const COMMON_ALIASES: Partial<Record<Field, string[]>> = {
  name: NAME_ALIASES,
  supplier: ['supplier', 'vendor', 'source', 'obtainedfrom', 'purchasedfrom', 'store', 'shop'],
  dateIn: [
    'datein', 'date', 'datereceived', 'receiveddate', 'acquisitiondate', 'acquired',
    'dateacquired', 'purchasedate', 'datedelivered', 'deliverydate',
  ],
  description: ['description', 'desc', 'details'],
};

export const ALIASES: Record<InventoryImportKind, Partial<Record<Field, string[]>>> = {
  EQUIPMENT: {
    ...COMMON_ALIASES,
    category: ['category', 'equipmentcategory', 'type', 'group', 'classification'],
    serialNumber: [
      'serial', 'serialnumber', 'serialno', 'sn', 'itemno', 'itemnumber',
      'unitcode', 'propertyno', 'propertynumber',
    ],
    quantity: ['quantity', 'qty', 'count', 'units', 'pieces', 'numberofunits'],
    condition: ['condition', 'itemcondition'],
  },
  APPARATUS: {
    ...COMMON_ALIASES,
    category: ['category', 'apparatuscategory', 'type', 'group', 'classification'],
    quantity: ['quantity', 'qty', 'count', 'openingcount', 'openingquantity', 'pieces', 'numberofpieces', 'units'],
    unitLabel: ['unit', 'unitlabel', 'uom', 'unitofmeasure', 'measure', 'label'],
    condition: ['condition', 'itemcondition'],
  },
  CHEMICAL: {
    ...COMMON_ALIASES,
    form: ['form', 'state', 'phase'],
    packageLabel: ['packagelabel', 'package', 'container', 'packaging', 'packagetype', 'packageunit'],
    // "Quantity" is commonly the amount in a chemistry sheet, while the number
    // of containers is usually "Packages"/"Count". The template spells both out.
    packageSize: [
      'packagesize', 'size', 'amount', 'amountperpackage', 'contentsize', 'volume',
      'weight', 'netcontent', 'netweight', 'quantity', 'qty',
    ],
    sizeUnit: ['unit', 'uom', 'unitofmeasure', 'measure'],
    packageCount: ['packagecount', 'packages', 'numberofpackages', 'containers', 'bottles', 'count'],
    casNumber: ['cas', 'casnumber', 'casno', 'casregistrynumber'],
    expirationDate: ['expiration', 'expirationdate', 'expiry', 'expirydate', 'bestbefore', 'validuntil'],
    location: ['location', 'storage', 'storagelocation', 'shelf', 'cabinet', 'room'],
    specification: ['specification', 'spec', 'grade', 'concentration', 'purity', 'formula'],
  },
};

export const FIELD_ORDER: Field[] = [
  'name', 'category', 'serialNumber', 'quantity', 'unitLabel', 'form', 'packageLabel',
  'packageSize', 'sizeUnit', 'packageCount', 'casNumber', 'expirationDate', 'location',
  'specification', 'supplier', 'dateIn', 'condition', 'description',
];

export function normalizeHeader(value: string): string {
  return value.replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function parseForm(value: string): ChemicalForm | undefined | null {
  const clean = normalizeKey(value);
  if (!clean) return undefined;
  if (['liquid', 'liquids', 'solution', 'fluid'].includes(clean)) return 'LIQUID';
  if (['powder', 'powders', 'solid', 'granule', 'granules'].includes(clean)) return 'POWDER';
  return null;
}

const CONDITION_ALIASES: Record<Condition, string[]> = {
  GOOD: [
    'good', 'ok', 'okay', 'fine', 'working', 'functional', 'serviceable', 'usable',
    'excellent', 'new', 'brand new', 'available', 'normal', 'in good condition',
  ],
  FAIR: [
    'fair', 'used', 'worn', 'needs repair', 'need repair', 'for repair', 'repair',
    'maintenance', 'needs maintenance', 'minor damage', 'slightly damaged',
  ],
  DAMAGED: [
    'damaged', 'damage', 'broken', 'defective', 'faulty', 'not working',
    'not functional', 'non functional', 'out of order', 'unserviceable',
    'unusable', 'cracked', 'destroyed', 'poor',
  ],
  MISSING: ['missing', 'lost', 'not found', 'absent', 'gone'],
};

// Cells often carry a phrase ("Damaged - cracked", "in good condition") rather
// than one word. Exact aliases win first, then these roots catch the rest.
const CONDITION_ROOTS: [Condition, string[]][] = [
  ['MISSING', ['missing', 'lost', 'not found', 'absent', 'gone']],
  ['DAMAGED', [
    'damage', 'broken', 'defect', 'fault', 'not working', 'non functional',
    'nonfunctional', 'out of order', 'unserviceable', 'unusable', 'not usable',
    'cracked', 'destroyed',
  ]],
  ['FAIR', ['repair', 'maintenance', 'worn', 'fair', 'used']],
  ['GOOD', ['good', 'working', 'functional', 'serviceable', 'usable', 'excellent', 'new', 'normal']],
];

export function parseCondition(value: string): Condition | undefined | null {
  const clean = normalizeKey(value).replace(/[.]/g, '');
  if (!clean) return undefined;
  for (const [condition, aliases] of Object.entries(CONDITION_ALIASES)) {
    if (aliases.includes(clean)) return condition as Condition;
  }
  for (const [condition, roots] of CONDITION_ROOTS) {
    if (roots.some((root) => clean.includes(root))) return condition;
  }
  return null;
}

// Disposable is an apparatus catalog flag, not a stock condition. The template
// keeps one Condition column, so the word is accepted there and the opening
// count still enters usable stock.
const DISPOSABLE_ALIASES = [
  'disposable', 'single use', 'single-use', 'singleuse', 'one time use',
  'one-time use', 'throwaway', 'throw away',
];

export function isDisposableCondition(value: string): boolean {
  const clean = normalizeKey(value).replace(/[.]/g, '');
  return DISPOSABLE_ALIASES.includes(clean);
}
