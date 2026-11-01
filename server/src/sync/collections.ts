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
import { SemesterModel } from '../models/Semester';
import { SystemSettingModel } from '../models/SystemSetting';
import { CounterModel } from '../models/Counter';

// The operational data set. Users, audit logs, semesters and settings are
// backed up one-way only: the cloud API must never be able to mint an operator
// account, rewrite the audit trail, or rewrite a device's calendar. Each
// replicated collection is pushed and pulled independently.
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
// bidirectional protocol keeps a stolen device token from creating an ADMIN,
// editing history, or rewriting another desktop's semester and settings.
const BACKUP_MODELS: Model<any>[] = [
  UserModel,
  AuditLogModel,
  SemesterModel,
  SystemSettingModel,
  CounterModel,
];

export const BACKUP_COLLECTIONS: SyncCollection[] = BACKUP_MODELS.map((model) => ({
  name: model.collection.name,
  model,
}));

export const ALL_COLLECTIONS: SyncCollection[] = [...SYNC_COLLECTIONS, ...BACKUP_COLLECTIONS];

export function isSyncedCollection(name: string): boolean {
  return SYNC_COLLECTION_NAMES.includes(name);
}
