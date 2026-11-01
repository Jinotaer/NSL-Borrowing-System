import type {
  Field,
  ImportCategory,
  InventoryImportKind,
  ParsedImportRow,
  ParsedValues,
  RawRow,
} from './types';
import { isDisposableCondition, parseCondition, parseForm } from './aliases';
import { apparatusKey, chemicalKey } from './duplicates';
import {
  buildCategoryIndex,
  mapHeaders,
  normaliseAmount,
  optionalText,
  parseAmount,
  parseInteger,
  resolveCategory,
} from './workbook';

export function parseDataRows(
  rows: RawRow[],
  headerIndex: number,
  map: ReturnType<typeof mapHeaders>,
  kind: InventoryImportKind,
  categories: ImportCategory[],
  existing?: Map<string, string>,
): ParsedImportRow[] {
  const dataRows = rows.slice(headerIndex + 1).filter((row) => row.cells.some((cell) => cell !== ''));

  const categoryIndex = buildCategoryIndex(categories);
  const seenSerials = new Map<string, number>();
  const seenKeys = new Map<string, number>();

  return dataRows.map((row) => {
    const errors: string[] = [];
    const raw = (field: Field): string => {
      const index = map.columns[field];
      return index === undefined ? '' : (row.cells[index] ?? '').trim();
    };
    const values: ParsedValues = { name: raw('name') };

    if (values.name.length < 2 || values.name.length > 150) {
      errors.push('Name is required (2–150 characters).');
    }

    values.supplier = optionalText(raw('supplier'), 'Supplier', 200, errors);
    values.dateIn = optionalText(raw('dateIn'), 'Date In', 100, errors);
    values.description = optionalText(raw('description'), 'Description', 1000, errors);

    const conditionText = raw('condition');
    if (kind === 'APPARATUS' && isDisposableCondition(conditionText)) {
      values.disposable = true;
      values.condition = 'GOOD';
    } else {
      const condition = parseCondition(conditionText);
      if (condition === null) {
        errors.push(
          kind === 'APPARATUS'
            ? `Condition "${conditionText}" is not recognised. Use Good, Fair, Damaged, Missing or Disposable.`
            : `Condition "${conditionText}" is not recognised. Use Good, Fair, Damaged or Missing.`,
        );
      } else values.condition = condition;
    }

    const categoryText = raw('category');
    if (categoryText) {
      const category = resolveCategory(categoryText, categoryIndex);
      if (!category) {
        values.categoryName = categoryText;
        errors.push(`Category "${categoryText}" was not found. Add it under Apparatus categories first.`);
      } else {
        values.categoryId = category.categoryId;
        values.categoryName = category.name;
      }
    } else if (kind === 'APPARATUS') {
      errors.push('Category is required.');
    }

    if (kind === 'EQUIPMENT') {
      values.serialNumber = optionalText(raw('serialNumber'), 'Serial Number', 100, errors);
      const quantity = raw('quantity');
      if (quantity) {
        const parsed = parseInteger(quantity);
        if (parsed === null) errors.push('Quantity must be a whole number.');
        else if (parsed > 1) {
          errors.push('One row registers one equipment item. Add one row per unit/serial.');
        }
      }
      if (values.serialNumber) {
        const key = values.serialNumber.toLowerCase();
        const previous = seenSerials.get(key);
        if (previous !== undefined) {
          errors.push(`Serial number "${values.serialNumber}" also appears on row ${previous}.`);
        } else {
          seenSerials.set(key, row.rowNumber);
        }
      }
    }

    if (kind === 'APPARATUS') {
      let quantity = 1;
      const quantityText = raw('quantity');
      if (quantityText) {
        const parsed = parseInteger(quantityText);
        if (parsed === null) errors.push('Quantity must be a whole number.');
        else quantity = parsed;
      }
      if (quantity < 1) {
        errors.push('Quantity must be a whole number of at least 1.');
      }
      values.quantity = quantity;
      values.unitLabel = optionalText(raw('unitLabel'), 'Unit Label', 50, errors) ?? 'pieces';
    }

    if (kind === 'CHEMICAL') {
      const packageLabel = optionalText(raw('packageLabel'), 'Package Label', 40, errors);
      if (!packageLabel) errors.push('Package Label is required (for example Bottle or Pack).');
      values.packageLabel = packageLabel;

      let form = parseForm(raw('form'));
      if (form === null) {
        errors.push('Form must be Liquid or Powder.');
        form = undefined;
      }

      const amount = parseAmount(raw('packageSize'));
      if (!amount) {
        errors.push('Package Size is required and must be a number, for example 500 or 500 mL.');
      } else {
        const normalised = normaliseAmount(amount, raw('sizeUnit'));
        if (normalised.error) errors.push(normalised.error);
        if (!form && normalised.form) form = normalised.form;
        if (Math.abs(normalised.value * 1000 - Math.round(normalised.value * 1000)) > 1e-6) {
          errors.push('Package Size supports at most 3 decimal places.');
        }
        if (!Number.isSafeInteger(Math.round(normalised.value * 1000))) {
          errors.push('Package Size is too large.');
        }
        if (normalised.value <= 0) {
          errors.push('Package Size must be greater than 0.');
        }
        values.packageSize = normalised.value;
      }
      if (!form) errors.push('Form is required. Use Liquid or Powder.');
      values.form = form;

      let packageCount = 1;
      const countText = raw('packageCount');
      if (countText) {
        const parsed = parseInteger(countText);
        if (parsed === null) errors.push('Package Count must be a whole number.');
        else packageCount = parsed;
      }
      if (packageCount < 1) {
        errors.push('Package Count must be a whole number of at least 1.');
      }
      if (
        values.packageSize !== undefined
        && !Number.isSafeInteger(Math.round(values.packageSize * 1000) * packageCount)
      ) {
        errors.push('Package Count × Package Size is too large.');
      }
      values.packageCount = packageCount;

      values.casNumber = optionalText(raw('casNumber'), 'CAS No.', 100, errors);
      values.expirationDate = optionalText(raw('expirationDate'), 'Expiration Date', 100, errors);
      values.specification = optionalText(raw('specification'), 'Specification', 200, errors);
    }

    if (kind === 'APPARATUS' || kind === 'CHEMICAL') {
      const key = kind === 'APPARATUS'
        ? apparatusKey(values.name, values.categoryId)
        : chemicalKey(values.name, values.specification, values.form);
      const previous = seenKeys.get(key);
      if (previous !== undefined) {
        errors.push(`Duplicate of row ${previous} in this file.`);
      } else {
        seenKeys.set(key, row.rowNumber);
        const existingCode = existing?.get(key);
        if (existingCode) {
          errors.push(`Already registered as ${existingCode}. Use the existing record or receive stock instead.`);
        }
      }
    }

    return {
      rowNumber: row.rowNumber,
      values,
      errors,
    };
  });
}
