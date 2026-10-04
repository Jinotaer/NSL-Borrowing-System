import ExcelJS from 'exceljs';

// Excel export lives in src/reports/ per required layout (service orchestration
// stays in ReportService; workbook building here for testability).
export async function borrowingHistoryWorkbook(rows: any[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LabTrack';
  const ws = wb.addWorksheet('Borrowing History');
  ws.columns = [
    { header: 'Transaction ID', key: 'transactionId', width: 38 },
    { header: 'Borrower', key: 'borrower', width: 24 },
    { header: 'ID Number', key: 'idNumber', width: 16 },
    { header: 'Items', key: 'items', width: 10 },
    { header: 'Borrowed At', key: 'borrowedAt', width: 20 },
    { header: 'Expected Return', key: 'expected', width: 20 },
    { header: 'Status', key: 'status', width: 18 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const t of rows) {
    ws.addRow({
      transactionId: t.transactionId, borrower: t.borrower?.fullName,
      idNumber: t.borrower?.institutionalIdNumber, items: t.items?.length,
      borrowedAt: t.borrowedAt, expected: t.expectedReturnAt, status: t.status,
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
