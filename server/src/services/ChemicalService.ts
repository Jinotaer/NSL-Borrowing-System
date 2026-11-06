import mongoose from 'mongoose';
import { ChemicalRepository } from '../repositories/ChemicalRepository';
import { UserRepository } from '../repositories/UserRepository';
import { ChemicalModel, ChemicalDoc, ChemicalForm, ChemicalUnit } from '../models/Chemical';
import {
  ChemicalTransactionModel,
  ChemicalTransactionDoc,
  ChemicalTxnType,
} from '../models/ChemicalTransaction';
import { BorrowerSnapshot } from '../types/domain';
import { AppError, NotFoundError, ValidationError } from '../errors/AppError';
import { ErrorCodes } from '../errors/codes';
import { newId, nextCode } from '../utils/ids';
import { fromMilli, toMilli } from '../utils/amounts';
import { AuditService } from './AuditService';
import { SemesterService } from './SemesterService';

export interface ChemicalInput {
  name: string;
  specification?: string;
  form: ChemicalForm;
  packageLabel: string;
  packageSize: number;
  packageCount: number;
  casNumber?: string;
  supplier?: string;
  dateIn?: string;
  expirationDate?: string;
}

export interface ChemicalUpdateInput {
  name?: string;
  specification?: string;
  packageLabel?: string;
  packageSize?: number;
  casNumber?: string;
  supplier?: string;
  dateIn?: string;
  expirationDate?: string;
}

export interface ChemicalUsageInput {
  borrower: BorrowerSnapshot;
  purpose?: string;
  notes?: string;
  items: { chemicalId: string; amount: number }[];
}

export interface ChemicalStockInput {
  packageCount: number;
  packageSize?: number;
  notes?: string;
}

export interface ChemicalAdjustInput {
  direction: 'IN' | 'OUT';
  amount: number;
  reason: string;
  notes?: string;
}

export function chemicalView(doc: ChemicalDoc) {
  return {
    chemicalId: doc.chemicalId,
    code: doc.code,
    name: doc.name,
    specification: doc.specification,
    form: doc.form,
    unit: doc.unit,
    packageLabel: doc.packageLabel,
    packageSize: fromMilli(doc.packageSizeMilli),
    remainingAmount: fromMilli(doc.remainingMilli),
    casNumber: doc.casNumber,
    supplier: doc.supplier,
    dateIn: doc.dateIn,
    expirationDate: doc.expirationDate,
    approximatePackages:
      doc.packageSizeMilli > 0
        ? Math.round((doc.remainingMilli / doc.packageSizeMilli) * 1000) / 1000
        : 0,
    active: doc.active,
    archivedAt: doc.archivedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function chemicalTransactionView(doc: ChemicalTransactionDoc, processedByName?: string | null) {
  return {
    transactionId: doc.transactionId,
    type: doc.type,
    borrower: doc.borrower,
    purpose: doc.purpose,
    reason: doc.reason,
    notes: doc.notes,
    lines: (doc.lines ?? []).map((line) => ({
      chemicalId: line.chemicalId,
      code: line.code,
      name: line.name,
      form: line.form,
      unit: line.unit,
      amount: fromMilli(line.amountMilli),
      direction: line.direction,
      balanceBefore: fromMilli(line.balanceBeforeMilli),
      balanceAfter: fromMilli(line.balanceAfterMilli),
    })),
    processedBy: doc.processedBy,
    processedByName: processedByName ?? null,
    timestamp: doc.timestamp,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function amountMilli(value: number, label: string): number {
  const milli = toMilli(value);
  if (milli <= 0) throw new ValidationError(`${label} must be greater than zero`);
  return milli;
}

async function writeTransaction(
  input: {
    type: ChemicalTxnType;
    borrower?: BorrowerSnapshot;
    purpose?: string;
    reason?: string;
    notes?: string;
    lines: ChemicalTransactionDoc['lines'];
    processedBy: string;
  },
  session: mongoose.ClientSession,
) {
  const transactionId = await nextCode('CHT', session);
  const docs = await ChemicalTransactionModel.create(
    [
      {
        transactionId,
        type: input.type,
        borrower: input.borrower,
        purpose: input.purpose,
        reason: input.reason,
        notes: input.notes,
        lines: input.lines,
        processedBy: input.processedBy,
        timestamp: new Date(),
      },
    ],
    { session },
  );
  return docs[0];
}

/**
 * Deduct each line and write one USE receipt on the caller's session. Borrowing
 * calls this inside its own checkout transaction, so a failed borrow cannot
 * leave stock deducted without its record.
 */
export async function recordChemicalUsage(
  input: ChemicalUsageInput,
  actorId: string,
  session: mongoose.ClientSession,
) {
  if (!input.items.length) throw new ValidationError('At least one chemical is required');
  const lines: ChemicalTransactionDoc['lines'] = [];

  for (const item of input.items) {
    const before = await ChemicalRepository.findByChemicalId(item.chemicalId, session);
    if (!before) {
      throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, `Chemical ${item.chemicalId} not found`);
    }
    if (!before.active) {
      throw new AppError(ErrorCodes.CHEMICAL_INACTIVE, `${before.code} is archived`, 409);
    }
    const takenMilli = amountMilli(item.amount, `Amount of ${before.code}`);
    if (takenMilli > before.remainingMilli) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_STOCK,
        `${before.code} only has ${fromMilli(before.remainingMilli)} ${before.unit === 'ML' ? 'mL' : 'g'} remaining`,
        409,
      );
    }
    const updated = await ChemicalRepository.deduct(item.chemicalId, takenMilli, session);
    if (!updated) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_STOCK,
        `${before.code} does not have enough stock for that amount`,
        409,
      );
    }
    lines.push({
      chemicalId: updated.chemicalId,
      code: updated.code,
      name: updated.name,
      form: updated.form,
      unit: updated.unit,
      amountMilli: takenMilli,
      direction: 'OUT',
      balanceBeforeMilli: updated.remainingMilli + takenMilli,
      balanceAfterMilli: updated.remainingMilli,
    });
  }

  return writeTransaction(
    {
      type: 'USE',
      borrower: input.borrower,
      purpose: input.purpose?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      lines,
      processedBy: actorId,
    },
    session,
  );
}

export const ChemicalService = {
  list(params: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    const filter: Record<string, unknown> = {};
    if (params.status === 'ARCHIVED') filter.active = false;
    else if (params.status !== 'ALL') filter.active = true;

    const search = params.search?.trim();
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: rx }, { code: rx }, { specification: rx }];
    }

    return Promise.all([
      ChemicalRepository.list(filter, page, limit),
      ChemicalRepository.count(filter),
    ]).then(([items, total]) => ({ items, total, page, limit }));
  },

  async getById(chemicalId: string) {
    const doc = await ChemicalRepository.findByChemicalId(chemicalId);
    if (!doc) throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'Chemical not found');
    return doc;
  },

  async getByCode(code: string) {
    const doc = await ChemicalRepository.findByCode(code);
    if (!doc) throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'No chemical for this code');
    return doc;
  },

  async create(input: ChemicalInput, actorId: string, workstation?: string) {
    const packageSizeMilli = amountMilli(input.packageSize, 'Amount per package');
    const totalMilli = packageSizeMilli * input.packageCount;
    const chemicalId = newId();

    const session = await mongoose.startSession();
    let created: ChemicalDoc;
    let receipt: ChemicalTransactionDoc;
    try {
      await session.withTransaction(async () => {
        const code = await nextCode('CHM', session);
        created = await ChemicalRepository.create(
          {
            chemicalId,
            code,
            name: input.name.trim(),
            specification: input.specification?.trim() || undefined,
            form: input.form,
            unit: input.form === 'LIQUID' ? 'ML' : 'G',
            packageLabel: input.packageLabel.trim(),
            packageSizeMilli,
            remainingMilli: totalMilli,
            casNumber: input.casNumber?.trim() || undefined,
            supplier: input.supplier?.trim() || undefined,
            dateIn: input.dateIn?.trim() || undefined,
            expirationDate: input.expirationDate?.trim() || undefined,
            active: true,
          },
          session,
        );
        receipt = await writeTransaction(
          {
            type: 'RECEIVE',
            reason: 'Opening stock',
            notes: `${input.packageCount} × ${input.packageSize} ${input.form === 'LIQUID' ? 'mL' : 'g'}`,
            lines: [
              {
                chemicalId: created.chemicalId,
                code: created.code,
                name: created.name,
                form: created.form,
                unit: created.unit,
                amountMilli: totalMilli,
                direction: 'IN',
                balanceBeforeMilli: 0,
                balanceAfterMilli: totalMilli,
              },
            ],
            processedBy: actorId,
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_CREATED',
      entityType: 'Chemical',
      entityId: chemicalId,
      newValues: { code: created!.code, name: created!.name, remainingMilli: totalMilli },
      metadata: { receiptId: receipt!.transactionId },
      workstation,
    });

    return chemicalView(created!);
  },

  async update(chemicalId: string, input: ChemicalUpdateInput, actorId: string, workstation?: string) {
    const existing = await this.getById(chemicalId);
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.specification !== undefined) patch.specification = input.specification.trim() || undefined;
    if (input.packageLabel !== undefined) patch.packageLabel = input.packageLabel.trim();
    if (input.packageSize !== undefined) patch.packageSizeMilli = amountMilli(input.packageSize, 'Amount per package');
    if (input.casNumber !== undefined) patch.casNumber = input.casNumber.trim() || undefined;
    if (input.supplier !== undefined) patch.supplier = input.supplier.trim() || undefined;
    if (input.dateIn !== undefined) patch.dateIn = input.dateIn.trim() || undefined;
    if (input.expirationDate !== undefined) patch.expirationDate = input.expirationDate.trim() || undefined;

    const updated = await ChemicalRepository.update(chemicalId, patch);
    if (!updated) throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'Chemical not found');

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_UPDATED',
      entityType: 'Chemical',
      entityId: chemicalId,
      oldValues: { name: existing.name, packageSizeMilli: existing.packageSizeMilli },
      newValues: patch,
      workstation,
    });
    return chemicalView(updated);
  },

  async archive(chemicalId: string, actorId: string, workstation?: string) {
    const existing = await this.getById(chemicalId);
    const updated = await ChemicalModel.findOneAndUpdate(
      { chemicalId },
      { $set: { active: false, archivedAt: new Date() } },
      { new: true },
    ).exec();
    if (!updated) throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'Chemical not found');

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_ARCHIVED',
      entityType: 'Chemical',
      entityId: chemicalId,
      oldValues: { code: existing.code, name: existing.name },
      workstation,
    });
    return chemicalView(updated);
  },

  async restore(chemicalId: string, actorId: string, workstation?: string) {
    const existing = await this.getById(chemicalId);
    const updated = await ChemicalModel.findOneAndUpdate(
      { chemicalId },
      { $set: { active: true }, $unset: { archivedAt: '' } },
      { new: true },
    ).exec();
    if (!updated) throw new NotFoundError(ErrorCodes.CHEMICAL_NOT_FOUND, 'Chemical not found');

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_RESTORED',
      entityType: 'Chemical',
      entityId: chemicalId,
      oldValues: { code: existing.code, name: existing.name },
      workstation,
    });
    return chemicalView(updated);
  },

  async receive(chemicalId: string, input: ChemicalStockInput, actorId: string, workstation?: string) {
    const existing = await this.getById(chemicalId);
    if (!existing.active) throw new AppError(ErrorCodes.CHEMICAL_INACTIVE, `${existing.code} is archived`, 409);
    const packageSizeMilli = input.packageSize
      ? amountMilli(input.packageSize, 'Amount per package')
      : existing.packageSizeMilli;
    const addedMilli = packageSizeMilli * input.packageCount;

    const session = await mongoose.startSession();
    let updated: ChemicalDoc | null = null;
    let receipt: ChemicalTransactionDoc;
    try {
      await session.withTransaction(async () => {
        updated = await ChemicalRepository.add(
          chemicalId,
          addedMilli,
          session,
          // A restock in a differently sized package becomes the new package
          // size, so approximatePackages and the next receive default stay true.
          input.packageSize ? { packageSizeMilli } : undefined,
        );
        if (!updated) {
          throw new AppError(ErrorCodes.CHEMICAL_INACTIVE, `${existing.code} is archived`, 409);
        }
        receipt = await writeTransaction(
          {
            type: 'RECEIVE',
            reason: 'Stock received',
            notes: input.notes?.trim() || `${input.packageCount} × ${fromMilli(packageSizeMilli)} ${existing.unit === 'ML' ? 'mL' : 'g'}`,
            lines: [
              {
                chemicalId: updated.chemicalId,
                code: updated.code,
                name: updated.name,
                form: updated.form,
                unit: updated.unit,
                amountMilli: addedMilli,
                direction: 'IN',
                balanceBeforeMilli: updated.remainingMilli - addedMilli,
                balanceAfterMilli: updated.remainingMilli,
              },
            ],
            processedBy: actorId,
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_STOCK_RECEIVED',
      entityType: 'Chemical',
      entityId: chemicalId,
      newValues: { addedMilli, remainingMilli: updated!.remainingMilli, receiptId: receipt!.transactionId },
      workstation,
    });
    return { chemical: chemicalView(updated!), transaction: chemicalTransactionView(receipt!) };
  },

  async adjust(chemicalId: string, input: ChemicalAdjustInput, actorId: string, workstation?: string) {
    const existing = await this.getById(chemicalId);
    if (!existing.active) throw new AppError(ErrorCodes.CHEMICAL_INACTIVE, `${existing.code} is archived`, 409);
    const deltaMilli = amountMilli(input.amount, 'Adjustment amount');

    const session = await mongoose.startSession();
    let updated: ChemicalDoc | null = null;
    let receipt: ChemicalTransactionDoc;
    try {
      await session.withTransaction(async () => {
        updated =
          input.direction === 'IN'
            ? await ChemicalRepository.add(chemicalId, deltaMilli, session)
            : await ChemicalRepository.deduct(chemicalId, deltaMilli, session);
        if (!updated) {
          const latest = await ChemicalRepository.findByChemicalId(chemicalId, session);
          throw new AppError(
            ErrorCodes.INSUFFICIENT_STOCK,
            latest
              ? `${latest.code} only has ${fromMilli(latest.remainingMilli)} ${latest.unit === 'ML' ? 'mL' : 'g'} remaining`
              : `${existing.code} is archived`,
            409,
          );
        }
        const beforeMilli =
          input.direction === 'IN'
            ? updated.remainingMilli - deltaMilli
            : updated.remainingMilli + deltaMilli;
        receipt = await writeTransaction(
          {
            type: 'ADJUST',
            reason: input.reason.trim(),
            notes: input.notes?.trim(),
            lines: [
              {
                chemicalId: updated.chemicalId,
                code: updated.code,
                name: updated.name,
                form: updated.form,
                unit: updated.unit,
                amountMilli: deltaMilli,
                direction: input.direction,
                balanceBeforeMilli: beforeMilli,
                balanceAfterMilli: updated.remainingMilli,
              },
            ],
            processedBy: actorId,
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }

    await AuditService.record({
      actorId,
      action: 'CHEMICAL_ADJUSTED',
      entityType: 'Chemical',
      entityId: chemicalId,
      oldValues: { remainingMilli: existing.remainingMilli },
      newValues: {
        direction: input.direction,
        amountMilli: deltaMilli,
        reason: input.reason,
        remainingMilli: updated!.remainingMilli,
        receiptId: receipt!.transactionId,
      },
      workstation,
    });
    return { chemical: chemicalView(updated!), transaction: chemicalTransactionView(receipt!) };
  },

  /**
   * One use receipt for every chemical taken at the same time. The whole set is
   * one transaction: if any line would overdraw stock, nothing is written.
   */
  async use(input: ChemicalUsageInput, actorId: string, workstation?: string) {
    await SemesterService.requireActiveAt(new Date());

    const session = await mongoose.startSession();
    let receipt: ChemicalTransactionDoc;
    try {
      await session.withTransaction(async () => {
        receipt = await recordChemicalUsage(input, actorId, session);
      });
    } finally {
      await session.endSession();
    }

    const staff = await UserRepository.findByPublicId(actorId);
    await AuditService.record({
      actorId,
      action: 'CHEMICAL_USED',
      entityType: 'ChemicalTransaction',
      entityId: receipt!.transactionId,
      newValues: {
        borrower: input.borrower.studentId,
        lines: receipt!.lines.map((line) => ({ code: line.code, amountMilli: line.amountMilli })),
      },
      workstation,
    });
    return chemicalTransactionView(receipt!, staff?.fullName);
  },

  async listUsages(params: { search?: string; page?: number; limit?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    const search = params.search?.trim();

    // One row per chemical, not per receipt: unwind the receipt lines before
    // searching and paging so totals and page sizes count usages.
    const pipeline: mongoose.PipelineStage[] = [
      { $match: { type: 'USE' } },
      { $unwind: '$lines' },
    ];
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      pipeline.push({
        $match: {
          $or: [
            { transactionId: rx },
            { 'borrower.fullName': rx },
            { 'borrower.studentId': rx },
            { 'lines.name': rx },
            { 'lines.code': rx },
          ],
        },
      });
    }
    pipeline.push(
      { $sort: { timestamp: -1, transactionId: -1 } },
      // Keep the response shape identical for chemicalTransactionView.
      { $addFields: { lines: ['$lines'] } },
      {
        $facet: {
          items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          total: [{ $count: 'count' }],
        },
      },
    );

    const [result] = await ChemicalTransactionModel.aggregate<{
      items: ChemicalTransactionDoc[];
      total: { count: number }[];
    }>(pipeline).exec();
    const items = result?.items ?? [];
    const total = result?.total[0]?.count ?? 0;

    const actorIds = Array.from(new Set(items.map((item) => item.processedBy)));
    const staff = await UserRepository.findByPublicIds(actorIds);
    const names = new Map(staff.map((user) => [user.publicId, user.fullName]));
    return {
      items: items.map((item) => chemicalTransactionView(item, names.get(item.processedBy))),
      total,
      page,
      limit,
    };
  },
};
