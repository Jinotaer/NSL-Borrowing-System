import ExcelJS from 'exceljs';
import type { InventoryImportKind } from './types';

export const TEMPLATE_SHEETS: Record<InventoryImportKind, string> = {
  EQUIPMENT: 'Equipment',
  APPARATUS: 'Apparatus',
  CHEMICAL: 'Chemicals',
};

export const TEMPLATE_HEADERS: Record<InventoryImportKind, string[]> = {
  EQUIPMENT: ['Name', 'Category', 'Serial Number', 'Supplier', 'Date In', 'Condition', 'Description'],
  APPARATUS: ['Name', 'Category', 'Quantity', 'Unit Label', 'Supplier', 'Date In', 'Condition', 'Description'],
  CHEMICAL: [
    'Name', 'Form', 'Package Label', 'Package Size', 'Package Count', 'CAS No.',
    'Supplier', 'Date In', 'Expiration Date', 'Location', 'Specification',
  ],
};

export const TEMPLATE_EXAMPLES: Record<InventoryImportKind, string[]> = {
  EQUIPMENT: ['Microscope', 'Microscopy', 'SN-001', 'Supplier name', '2026-01-15', 'GOOD', 'Binocular microscope'],
  APPARATUS: ['Beaker', 'Glassware', '12', 'pieces', 'Supplier name', '2026-01-15', 'GOOD', '250 mL'],
  CHEMICAL: [
    'Hydrochloric Acid', 'Liquid', 'Bottle', '500 mL', '2', '7647-01-0',
    'Supplier name', '2026-01-15', '2028-01-15', 'Cabinet A', '37%',
  ],
};

export async function template(kind: InventoryImportKind): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(TEMPLATE_SHEETS[kind]);
  worksheet.addRow(TEMPLATE_HEADERS[kind]);
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE5E7EB' },
  };
  worksheet.getRow(1).alignment = { vertical: 'middle', wrapText: true };
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];

  const widths: Record<InventoryImportKind, number[]> = {
    EQUIPMENT: [30, 22, 22, 24, 14, 14, 36],
    APPARATUS: [30, 22, 12, 16, 24, 14, 14, 36],
    CHEMICAL: [30, 14, 18, 16, 15, 18, 24, 14, 18, 20, 24],
  };
  widths[kind].forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });

  const instructions = workbook.addWorksheet('Instructions');
  instructions.getColumn(1).width = 120;
  instructions.addRow(['How to use this file']);
  instructions.getRow(1).font = { bold: true, size: 14 };
  instructions.addRow([`1. Fill in the "${TEMPLATE_SHEETS[kind]}" sheet. Row 1 is the header; do not rename it.`]);
  instructions.addRow(['2. One row = one item. For equipment, add one row per physical unit/serial.']);
  instructions.addRow(['3. Every non-empty row below the header is imported.']);
  instructions.addRow(['4. Dates may be real Excel dates or text such as 2026-01-15.']);
  instructions.addRow([
    kind === 'APPARATUS'
      ? 'Condition accepts Good, Fair, Damaged, Missing or Disposable, plus words like OK, broken, needs repair or lost. Disposable marks single-use apparatus that cannot be borrowed.'
      : 'Condition accepts Good, Fair, Damaged or Missing, plus words like OK, broken, needs repair or lost.',
  ]);
  if (kind === 'APPARATUS') {
    instructions.addRow(['5. Category must match an existing apparatus category. Quantity is the opening count and is available immediately.']);
  } else if (kind === 'CHEMICAL') {
    instructions.addRow(['5. Form is Liquid or Powder. Package Size is mL for liquids or g for powders (500 mL, 1 L, 250 g and 1 kg are understood).']);
    instructions.addRow(['6. Package Count is the number of containers. It defaults to 1 when blank.']);
  } else {
    instructions.addRow(['5. Category is optional but must match an existing apparatus category when filled.']);
  }
  instructions.addRow([]);
  instructions.addRow(['Example (do not import this row):']);
  instructions.getRow(instructions.rowCount).font = { bold: true };
  instructions.addRow([TEMPLATE_EXAMPLES[kind].join(' | ')]);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
