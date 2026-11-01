import { ApparatusModel } from '../../models/Apparatus';
import { ChemicalModel } from '../../models/Chemical';
import { normalizeKey } from './aliases';
import type { InventoryImportKind } from './types';

/**
 * Identity for duplicate screening. Chemicals pool stock per preparation, so
 * package size and supplier do not define a new record; apparatus groups do not
 * split by unit label either. Archived chemicals are excluded by the query.
 */
export function chemicalKey(name: string, specification?: string, form?: string): string {
  return `${normalizeKey(name)}|${normalizeKey(specification ?? '')}|${form ?? ''}`;
}

export function apparatusKey(name: string, categoryId?: string): string {
  return `${normalizeKey(name)}|${categoryId ?? ''}`;
}

/** Maps a row identity to the code of the record already in the registry. */
export async function loadExistingKeys(kind: InventoryImportKind): Promise<Map<string, string>> {
  const keys = new Map<string, string>();
  if (kind === 'CHEMICAL') {
    const docs = await ChemicalModel.find(
      { active: true },
      { code: 1, name: 1, specification: 1, form: 1 },
    ).lean();
    for (const doc of docs) keys.set(chemicalKey(doc.name, doc.specification, doc.form), doc.code);
  } else if (kind === 'APPARATUS') {
    const docs = await ApparatusModel.find({}, { code: 1, name: 1, categoryId: 1 }).lean();
    for (const doc of docs) keys.set(apparatusKey(doc.name, doc.categoryId), doc.code);
  }
  return keys;
}
