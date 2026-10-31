import ExcelJS from 'exceljs';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { ConflictError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { semesterMonths } from '../utils/semester';
import { resolveReportSemester, semesterStockParams } from './reportPeriod';
import { buildMonthlyWorksheet } from './monthlyWorksheet';
import { buildSemesterSummaryWorksheet } from './semesterSummaryWorksheet';
import { monthlyItemSummary } from './monthlyItemSummary';
import { semesterItemSummary } from './semesterItemSummary';

export async function borrowingHistoryExcel(): Promise<Buffer> {
  const txns = await BorrowingTransactionModel.find().sort({ borrowedAt: -1 }).limit(2000).lean();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Borrowing History');
  ws.columns = [
    { header: 'Transaction ID', key: 'transactionId', width: 16 },
    { header: 'Batch', key: 'batchId', width: 16 },
    { header: 'Borrower', key: 'borrower', width: 24 },
    { header: 'ID Number', key: 'idNumber', width: 16 },
    { header: 'Item', key: 'item', width: 30 },
    { header: 'Borrowed At', key: 'borrowedAt', width: 20 },
    { header: 'Expected Return', key: 'expected', width: 20 },
    { header: 'Returned At', key: 'returnedAt', width: 20 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  for (const t of txns) {
    const item = (t as any).item;
    ws.addRow({
      transactionId: t.transactionId,
      batchId: t.batchId,
      borrower: (t.borrower as any)?.fullName,
      idNumber: (t.borrower as any)?.studentId,
      item: item ? `${item.code} - ${item.name}` : '',
      borrowedAt: t.borrowedAt,
      expected: t.expectedReturnAt,
      returnedAt: t.returnedAt,
      status: t.status,
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function monthlyItemSummaryExcel(params: {
  year?: number;
  month?: number;
  kind?: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL' | 'ALL';
  /** MONTH = one month/one worksheet; SEMESTER = summary + every month. */
  scope?: 'MONTH' | 'SEMESTER';
  semesterId?: string;
  /** Legacy custom range. The saved semester is the normal path. */
  semesterStart?: string;
  semesterEnd?: string;
  /** Apparatus only: set false to print the End of Sem column with blank values. */
  includeEndOfSem?: boolean;
  preparedBy?: string;
  reviewedBy?: string;
}): Promise<Buffer> {
  const scope = params.scope === 'SEMESTER' ? 'SEMESTER' : 'MONTH';
  const kind = params.kind ?? 'ALL';
  const isApparatus = kind === 'APPARATUS';
  const includeEndOfSem = params.includeEndOfSem !== false;
  const semester = await resolveReportSemester(params);

  if ((scope === 'SEMESTER' || isApparatus) && !semester) {
    throw new ValidationError('Select a semester before exporting this report.');
  }

  if (scope === 'SEMESTER') {
    const activeSemester = semester!;
    if (activeSemester.status === 'UPCOMING') {
      throw new ConflictError(ErrorCodes.SEMESTER_NOT_STARTED, 'This semester has not started yet.');
    }

    const months = semesterMonths(activeSemester.startDate, activeSemester.endDate, {
      now: new Date(),
    });
    if (!months.length) {
      throw new ValidationError('This semester has no reportable months yet.');
    }

    const monthlyData = [];
    for (const month of months) {
      monthlyData.push(
        await monthlyItemSummary({
          year: month.year,
          month: month.month,
          kind,
          includeUnits: true,
          semesterId:
            activeSemester.semesterId && activeSemester.semesterId !== 'custom'
              ? activeSemester.semesterId
              : undefined,
        }),
      );
    }

    const stock = isApparatus
      ? await semesterItemSummary(semesterStockParams(activeSemester))
      : null;

    const wb = new ExcelJS.Workbook();
    if (isApparatus && stock) {
      buildSemesterSummaryWorksheet(wb, {
        semester: activeSemester,
        stock,
        months,
        monthlyData,
        includeEndOfSem,
        preparedBy: params.preparedBy,
        reviewedBy: params.reviewedBy,
      });
    }
    for (const data of monthlyData) {
      buildMonthlyWorksheet(wb, {
        data,
        stock: isApparatus ? stock : null,
        kind,
        semester: activeSemester,
        includeEndOfSem,
        preparedBy: params.preparedBy,
        reviewedBy: params.reviewedBy,
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const data = await monthlyItemSummary({
    year: params.year,
    month: params.month,
    kind,
    includeUnits: true,
    semesterId:
      semester?.semesterId && semester.semesterId !== 'custom'
        ? semester.semesterId
        : undefined,
  });
  const stock = isApparatus
    ? await semesterItemSummary(semesterStockParams(semester!))
    : null;

  const wb = new ExcelJS.Workbook();
  buildMonthlyWorksheet(wb, {
    data,
    stock,
    kind,
    semester,
    includeEndOfSem,
    preparedBy: params.preparedBy,
    reviewedBy: params.reviewedBy,
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
