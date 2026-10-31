import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { BorrowBatchModel } from '../models/BorrowBatch';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ConditionLogModel } from '../models/ConditionLog';

// Totals count physical pieces rather than catalog rows -- the lab owns nine
// microscopes, not one "microscope" catalog. Missing apparatus is excluded:
// it is tracked for reporting but is no longer on hand.
export async function summary() {
  const now = new Date();
  const [equipmentAgg, apparatusAgg, active, overdue] = await Promise.all([
    EquipmentModel.aggregate<{ total: number }>([
      { $match: { active: true } },
      { $project: { total: { $size: { $ifNull: ['$units', []] } } } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
    ApparatusModel.aggregate<{ total: number }>([
      {
        $project: {
          total: {
            $add: [
              { $ifNull: ['$group.quantities.pending', 0] },
              { $ifNull: ['$group.quantities.available', 0] },
              { $ifNull: ['$group.quantities.borrowed', 0] },
              { $ifNull: ['$group.quantities.damaged', 0] },
              { $ifNull: ['$group.quantities.maintenance', 0] },
              { $ifNull: ['$group.quantities.retired', 0] },
            ],
          },
        },
      },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
    BorrowingTransactionModel.countDocuments({ status: 'ACTIVE' }),
    BorrowingTransactionModel.countDocuments({ status: 'ACTIVE', expectedReturnAt: { $lt: now } }),
  ]);
  return {
    totalEquipment: equipmentAgg[0]?.total ?? 0,
    totalApparatus: apparatusAgg[0]?.total ?? 0,
    activeTransactions: active,
    overdueTransactions: overdue,
    generatedAt: now,
  };
}

// Grouped by the catalog record so a lab sees "this microscope type is the
// most borrowed". One transaction now carries `item` directly, so there is no
// array to unwind. Names are resolved in JS rather than with two
// cross-collection $lookups, which keeps the pipeline readable.
export async function mostBorrowed(limit = 10) {
  const grouped = await BorrowingTransactionModel.aggregate<{
    _id: { itemKind: string; itemId: string };
    timesBorrowed: number;
    totalQty: number;
  }>([
    {
      $group: {
        _id: { itemKind: '$item.itemKind', itemId: '$item.itemId' },
        timesBorrowed: { $sum: 1 },
        totalQty: { $sum: { $ifNull: ['$item.quantity', 1] } },
      },
    },
    { $sort: { timesBorrowed: -1 } },
    { $limit: limit },
  ]);

  const eqIds = grouped.filter((g) => g._id.itemKind === 'EQUIPMENT').map((g) => g._id.itemId);
  const apIds = grouped.filter((g) => g._id.itemKind === 'APPARATUS').map((g) => g._id.itemId);
  const [eqs, aps] = await Promise.all([
    EquipmentModel.find({ equipmentId: { $in: eqIds } }).select('equipmentId code name').lean(),
    ApparatusModel.find({ apparatusId: { $in: apIds } }).select('apparatusId code name').lean(),
  ]);
  const names = new Map<string, { code: string; name: string }>();
  for (const e of eqs as any[]) names.set(`EQUIPMENT:${e.equipmentId}`, { code: e.code, name: e.name });
  for (const a of aps as any[]) names.set(`APPARATUS:${a.apparatusId}`, { code: a.code, name: a.name });

  return grouped.map((g) => {
    const hit = names.get(`${g._id.itemKind}:${g._id.itemId}`);
    return {
      itemKind: g._id.itemKind,
      itemId: g._id.itemId,
      code: hit?.code ?? '--',
      name: hit?.name ?? 'Unknown item',
      timesBorrowed: g.timesBorrowed,
      totalQty: g.totalQty,
    };
  });
}

// Borrowing events per month: one row per batch, not per item. The batch is
// the thing staff think of as "a borrowing".
export function borrowingByMonth(year: number) {
  return BorrowBatchModel.aggregate([
    { $match: { borrowedAt: { $gte: new Date(year, 0, 1), $lt: new Date(year + 1, 0, 1) } } },
    { $group: { _id: { $month: '$borrowedAt' }, count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);
}

export function conditionStats() {
  return ConditionLogModel.aggregate([
    { $group: { _id: '$newCondition', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
}

export function overdueList(limit = 100) {
  return BorrowingTransactionModel.find({
    status: 'ACTIVE',
    expectedReturnAt: { $lt: new Date() },
  }).sort({ expectedReturnAt: 1 }).limit(limit);
}
