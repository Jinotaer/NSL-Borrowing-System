import type { Model } from 'mongoose';
import { EquipmentModel } from '../models/Equipment';
import { ApparatusModel } from '../models/Apparatus';
import { ApparatusCategoryModel } from '../models/ApparatusCategory';
import { BorrowBatchModel } from '../models/BorrowBatch';
import { BorrowingTransactionModel } from '../models/BorrowingTransaction';
import { ReturnRecordModel } from '../models/ReturnRecord';
import { InventoryMovementModel } from '../models/InventoryMovement';
import { ConditionLogModel } from '../models/ConditionLog';
import { ChemicalModel } from '../models/Chemical';
import { ChemicalTransactionModel } from '../models/ChemicalTransaction';
import { UserModel } from '../models/User';
import { AuditLogModel } from '../models/AuditLog';

// The operational data set. Users, audit logs and settings stay local on
// purpose: the cloud API must never be able to mint an operator account or
// rewrite the audit trail. Each collection is pushed and pulled independently.
export interface SyncCollection {
  name: string;
  model: Model<any>;
}

const MODELS: Model<any>[] = [
  EquipmentModel,
  ApparatusModel,
  ApparatusCategoryModel,
  BorrowBatchModel,
  BorrowingTransactionModel,
  ReturnRecordModel,
  InventoryMovementModel,
  ConditionLogModel,
  ChemicalModel,
  ChemicalTransactionModel,
];

export const SYNC_COLLECTIONS: SyncCollection[] = MODELS.map((model) => ({
  name: model.collection.name,
  model,
}));

export const SYNC_COLLECTION_NAMES = SYNC_COLLECTIONS.map((entry) => entry.name);

// Pushed one-way to /api/backup and never pulled back. Excluding them from the
// bidirectional protocol keeps a stolen device token from creating an ADMIN or
// editing history on every desktop.
const BACKUP_MODELS: Model<any>[] = [UserModel, AuditLogModel];

export const BACKUP_COLLECTIONS: SyncCollection[] = BACKUP_MODELS.map((model) => ({
  name: model.collection.name,
  model,
}));

export const ALL_COLLECTIONS: SyncCollection[] = [...SYNC_COLLECTIONS, ...BACKUP_COLLECTIONS];

export function isSyncedCollection(name: string): boolean {
  return SYNC_COLLECTION_NAMES.includes(name);
}
