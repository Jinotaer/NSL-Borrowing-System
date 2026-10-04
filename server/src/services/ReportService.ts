import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { EquipmentModel } from '../models/Equipment';
import { ConditionLogModel } from '../models/ConditionLog';
import ExcelJS from 'exceljs';

// All reports aggregate from stored records — no hardcoded values.
export const ReportService = {
  async summary() {
    const now = new Date();
    const [totalTypes, active, overdue] = await Promise.all([
      EquipmentModel.countDocuments({ active: true }),
      BorrowingTransactionModel.countDocuments({ status: { $in: ['ACTIVE', 'PARTIALLY_RETURNED'] } }),
      BorrowingTransactionModel.countDocuments({ status: { $in: ['ACTIVE', 'PARTIALLY_RETURNED'] }, expectedReturnAt: { $lt: now } }),
    ]);
    return { totalTypes, activeTransactions: active, overdueTransactions: overdue, generatedAt: now };
  },
  mostBorrowed(limit = 10) {
    return BorrowingTransactionModel.aggregate([
      { $unwind: '$items' },
      { $group: { _id: '$items.equipmentId', timesBorrowed: { $sum: 1 }, totalQty: { $sum: '$items.quantity' } } },
      { $sort: { timesBorrowed: -1 } },
      { $limit: limit },
      { $lookup: { from: 'equipment', localField: '_id', foreignField: 'equipmentId', as: 'eq' } },
    ]);
  },
  borrowingByMonth(year: number) {
    return BorrowingTransactionModel.aggregate([
      { $match: { borrowedAt: { $gte: new Date(year, 0, 1), $lt: new Date(year + 1, 0, 1) } } },
      { $group: { _id: { $month: '$borrowedAt' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
  },
  conditionStats() {
    return ConditionLogModel.aggregate([
      { $group: { _id: '$newCondition', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
  },
  overdueList(limit = 100) {
    return BorrowingTransactionModel.find({
      status: { $in: ['ACTIVE', 'PARTIALLY_RETURNED'] },
      expectedReturnAt: { $lt: new Date() },
    }).sort({ expectedReturnAt: 1 }).limit(limit);
  },
  async borrowingHistoryExcel(): Promise<Buffer> {
    const txns = await BorrowingTransactionModel.find().sort({ borrowedAt: -1 }).limit(2000).lean();
    const wb = new ExcelJS.Workbook();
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
    for (const t of txns) {
      ws.addRow({
        transactionId: t.transactionId, borrower: (t.borrower as any)?.fullName,
        idNumber: (t.borrower as any)?.institutionalIdNumber, items: t.items.length,
        borrowedAt: t.borrowedAt, expected: t.expectedReturnAt, status: t.status,
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  },
};
