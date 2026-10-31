import type { Condition } from '../../types/domain';

export type InventoryImportKind = 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL';

export interface ImportCategory {
  categoryId: string;
  name: string;
  codePrefix: string;
}

export type ChemicalForm = 'LIQUID' | 'POWDER';

export type Field =
  | 'name' | 'category' | 'supplier' | 'dateIn' | 'description' | 'condition'
  | 'serialNumber' | 'quantity' | 'unitLabel'
  | 'form' | 'packageLabel' | 'packageSize' | 'sizeUnit' | 'packageCount'
  | 'casNumber' | 'expirationDate' | 'location' | 'specification';

export interface ParsedValues {
  name: string;
  categoryName?: string;
  categoryId?: string;
  serialNumber?: string;
  supplier?: string;
  dateIn?: string;
  description?: string;
  condition?: Condition;
  /** Apparatus only: the condition cell named Disposable. */
  disposable?: boolean;
  quantity?: number;
  unitLabel?: string;
  form?: ChemicalForm;
  packageLabel?: string;
  packageSize?: number;
  packageCount?: number;
  casNumber?: string;
  expirationDate?: string;
  location?: string;
  specification?: string;
}

export interface ParsedImportRow {
  rowNumber: number;
  values: ParsedValues;
  errors: string[];
}

export interface ImportPreviewRow {
  rowNumber: number;
  name: string;
  category: string;
  quantity: string;
  supplier: string;
  dateIn: string;
  errors: string[];
}

export interface ImportPreviewResult {
  sheetName: string;
  sheetNames: string[];
  headers: Record<string, string>;
  ignoredHeaders: string[];
  rows: ImportPreviewRow[];
  readyCount: number;
  errorCount: number;
}

export interface ParsedImport {
  preview: ImportPreviewResult;
  rows: ParsedImportRow[];
}

export interface ImportLabel {
  code: string;
  name: string;
  serialNumber?: string;
}

export interface ImportCommitResult {
  created: number;
  labels: ImportLabel[];
  failed: { rowNumber: number; name: string; message: string }[];
}

export interface RawRow {
  rowNumber: number;
  cells: string[];
}

export function isImportKind(value: unknown): value is InventoryImportKind {
  return value === 'EQUIPMENT' || value === 'APPARATUS' || value === 'CHEMICAL';
}
