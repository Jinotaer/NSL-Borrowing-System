import ExcelJS from 'exceljs';
import { parseInventoryFile, type ImportCategory } from '../src/services/InventoryImportService';
import { AppError } from '../src/errors/AppError';

const CATEGORIES: ImportCategory[] = [
  { categoryId: 'cat-glass', name: 'Glassware', codePrefix: 'GL' },
  { categoryId: 'cat-micro', name: 'Microscopy', codePrefix: 'MC' },
];

const csv = (rows: string[][]) =>
  Buffer.from(rows.map((cells) => cells.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'utf8');

async function xlsx(sheets: { name: string; rows: (string | number | Date | null)[][] }[]) {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    worksheet.addRows(sheet.rows);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('inventory import parser', () => {
  test('maps aliased headers and parses equipment rows one unit per row', async () => {
    const file = csv([
      ['Item Name', 'Category', 'Serial No', 'Supplier', 'Date Received', 'Condition'],
      ['Microscope', 'Microscopy', 'SN-001', 'Acme', '2026-01-15', 'Good'],
      ['Microscope', 'MC', 'SN-002', '', '', ''],
    ]);

    const parsed = await parseInventoryFile(file, 'equipment.csv', 'EQUIPMENT', CATEGORIES);

    expect(parsed.preview.sheetName).toBe('CSV');
    expect(parsed.preview.readyCount).toBe(2);
    expect(parsed.preview.errorCount).toBe(0);
    expect(parsed.preview.headers).toMatchObject({ Name: 'Item Name', Category: 'Category', 'Serial Number': 'Serial No' });

    expect(parsed.rows[0].values).toMatchObject({
      name: 'Microscope',
      categoryId: 'cat-micro',
      serialNumber: 'SN-001',
      supplier: 'Acme',
      dateIn: '2026-01-15',
      condition: 'GOOD',
    });
    expect(parsed.rows[1].values.categoryId).toBe('cat-micro');
    expect(parsed.rows[1].values.condition).toBeUndefined();
  });

  test('rejects duplicate serials inside the same file', async () => {
    const file = csv([
      ['Name', 'Serial Number'],
      ['Microscope', 'SN-001'],
      ['Microscope', 'sn-001 '],
    ]);

    const parsed = await parseInventoryFile(file, 'dupes.csv', 'EQUIPMENT', CATEGORIES);

    expect(parsed.preview.readyCount).toBe(1);
    expect(parsed.preview.rows[1].errors.join(' ')).toMatch(/also appears on row 2/i);
  });

  test('reports unknown categories without dropping the row reason', async () => {
    const file = csv([
      ['Name', 'Category'],
      ['Beaker', 'Glasswere'],
    ]);

    const parsed = await parseInventoryFile(file, 'apparatus.csv', 'APPARATUS', CATEGORIES);

    expect(parsed.preview.readyCount).toBe(0);
    expect(parsed.preview.rows[0].errors.join(' ')).toMatch(/not found/i);
    expect(parsed.preview.rows[0].category).toBe('Glasswere');
  });

  test('reads an xlsx workbook and prefers the sheet with an inventory header', async () => {
    const file = await xlsx([
      { name: 'Cover', rows: [['Lab inventory'], ['Prepared by staff']] },
      {
        name: 'Data',
        rows: [
          ['Name', 'Category', 'Quantity', 'Unit'],
          ['Beaker', 'Glassware', 12, 'pieces'],
        ],
      },
    ]);

    const parsed = await parseInventoryFile(file, 'apparatus.xlsx', 'APPARATUS', CATEGORIES);

    expect(parsed.preview.sheetName).toBe('Data');
    expect(parsed.preview.sheetNames).toEqual(['Cover', 'Data']);
    expect(parsed.rows[0].values).toMatchObject({
      name: 'Beaker',
      categoryId: 'cat-glass',
      quantity: 12,
      unitLabel: 'pieces',
    });
    expect(parsed.preview.rows[0].quantity).toBe('12 pieces');
  });

  test('parses a chemical amount with a unit and defaults package count to 1', async () => {
    const file = csv([
      ['Name', 'Form', 'Package Label', 'Package Size', 'Package Count'],
      ['Hydrochloric Acid', '', 'Bottle', '500 mL', ''],
    ]);

    const parsed = await parseInventoryFile(file, 'chemicals.csv', 'CHEMICAL', []);

    expect(parsed.preview.errorCount).toBe(0);
    expect(parsed.rows[0].values).toMatchObject({
      form: 'LIQUID',
      packageSize: 500,
      packageCount: 1,
      packageLabel: 'Bottle',
    });
    expect(parsed.preview.rows[0].quantity).toBe('1 × 500 mL');
  });

  test('converts litres and kilograms into millilitres and grams', async () => {
    const file = csv([
      ['Name', 'Form', 'Package Label', 'Package Size'],
      ['Acetone', 'Liquid', 'Bottle', '1 L'],
      ['Sodium Chloride', 'Powder', 'Pack', '2 kg'],
    ]);

    const parsed = await parseInventoryFile(file, 'chemicals.csv', 'CHEMICAL', []);

    expect(parsed.rows[0].values.packageSize).toBe(1000);
    expect(parsed.rows[1].values.packageSize).toBe(2000);
  });

  test('rejects a legacy .xls file with conversion guidance', async () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);

    await expect(parseInventoryFile(ole, 'old.xls', 'EQUIPMENT', CATEGORIES)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });
    await expect(parseInventoryFile(ole, 'old.xls', 'EQUIPMENT', CATEGORIES)).rejects.toThrow(/Save As/i);
  });

  test('rejects a file that looks like a workbook but cannot be parsed', async () => {
    const broken = Buffer.concat([Buffer.from('PK'), Buffer.from('not really a workbook')]);

    await expect(parseInventoryFile(broken, 'broken.xlsx', 'EQUIPMENT', CATEGORIES)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });
  });

  test('rejects a file with no Name column', async () => {
    const file = csv([['Qty', 'Supplier'], ['1', 'Acme']]);

    await expect(parseInventoryFile(file, 'bad.csv', 'EQUIPMENT', CATEGORIES)).rejects.toBeInstanceOf(AppError);
    await expect(parseInventoryFile(file, 'bad.csv', 'EQUIPMENT', CATEGORIES)).rejects.toThrow(/Name/i);
  });

  test('accepts files with more than 100 item rows', async () => {
    const rows = [['Name'], ...Array.from({ length: 101 }, (_, i) => [`Item ${i + 1}`])];

    const parsed = await parseInventoryFile(csv(rows), 'big.csv', 'EQUIPMENT', CATEGORIES);

    expect(parsed.rows).toHaveLength(101);
    expect(parsed.preview.errorCount).toBe(0);
  });

  test('maps condition synonyms to the four stored conditions', async () => {
    const file = csv([
      ['Name', 'Condition'],
      ['Microscope', 'Damage'],
      ['Beaker', 'Broken'],
      ['Flask', 'Needs repair'],
      ['Tube', 'Serviceable'],
      ['Slide', 'okay'],
      ['Lens', 'Lost'],
      ['Clamp', 'not found'],
      ['Probe', 'Damaged - cracked'],
      ['Meter', 'In good condition'],
    ]);

    const parsed = await parseInventoryFile(file, 'conditions.csv', 'EQUIPMENT', CATEGORIES);

    expect(parsed.preview.errorCount).toBe(0);
    expect(parsed.rows.map((row) => row.values.condition)).toEqual([
      'DAMAGED', 'DAMAGED', 'FAIR', 'GOOD', 'GOOD', 'MISSING', 'MISSING', 'DAMAGED', 'GOOD',
    ]);
  });

  test('accepts Disposable in the apparatus Condition column as the catalog flag', async () => {
    const file = csv([
      ['Name', 'Category', 'Quantity', 'Condition'],
      ['Pipette Tips', 'Glassware', '50', 'Disposable'],
      ['Beaker', 'Glassware', '2', 'Good'],
    ]);

    const parsed = await parseInventoryFile(file, 'disposable.csv', 'APPARATUS', CATEGORIES);

    expect(parsed.preview.errorCount).toBe(0);
    expect(parsed.rows[0].values).toMatchObject({ disposable: true, condition: 'GOOD' });
    expect(parsed.rows[1].values.disposable).toBeUndefined();
    expect(parsed.rows[1].values.condition).toBe('GOOD');
  });

  test('flags repeated apparatus and chemical rows inside the same file', async () => {
    const apparatus = csv([
      ['Name', 'Category', 'Quantity'],
      ['Beaker', 'Glassware', '5'],
      ['beaker', 'Glassware', '3'],
    ]);
    const parsedApparatus = await parseInventoryFile(apparatus, 'apparatus.csv', 'APPARATUS', CATEGORIES);

    expect(parsedApparatus.preview.readyCount).toBe(1);
    expect(parsedApparatus.rows[1].errors.join(' ')).toMatch(/Duplicate of row 2 in this file/i);

    const chemical = csv([
      ['Name', 'Form', 'Package Label', 'Package Size'],
      ['Acetone', 'Liquid', 'Bottle', '500 mL'],
      ['Acetone', 'Liquid', 'Bottle', '1 L'],
    ]);
    const parsedChemical = await parseInventoryFile(chemical, 'chemicals.csv', 'CHEMICAL', []);

    expect(parsedChemical.preview.readyCount).toBe(1);
    expect(parsedChemical.rows[1].errors.join(' ')).toMatch(/Duplicate of row 2 in this file/i);
  });

  test('accepts large apparatus and chemical quantities', async () => {
    const apparatus = await parseInventoryFile(csv([
      ['Name', 'Category', 'Quantity'],
      ['Beaker', 'Glassware', '5000'],
    ]), 'apparatus.csv', 'APPARATUS', CATEGORIES);
    expect(apparatus.preview.errorCount).toBe(0);
    expect(apparatus.rows[0].values.quantity).toBe(5000);

    const chemical = await parseInventoryFile(csv([
      ['Name', 'Form', 'Package Label', 'Package Size', 'Package Count'],
      ['Acetone', 'Liquid', 'Bottle', '2000000', '5000'],
    ]), 'chemicals.csv', 'CHEMICAL', []);
    expect(chemical.preview.errorCount).toBe(0);
    expect(chemical.rows[0].values).toMatchObject({ packageSize: 2_000_000, packageCount: 5000 });
  });

  test('rejects more than one equipment unit on a row', async () => {
    const file = csv([['Name', 'Quantity'], ['Microscope', '5']]);

    const parsed = await parseInventoryFile(file, 'units.csv', 'EQUIPMENT', CATEGORIES);
    expect(parsed.preview.rows[0].errors.join(' ')).toMatch(/one row registers one equipment item/i);
  });
});
