import { Schema, model, Document } from 'mongoose';
import { syncMetadataPlugin } from '../sync/metadata';

export interface AuditLogDoc extends Document {
  auditId: string;
  actorId: string;
  action: string; // e.g. AUTH_LOGIN, BORROW_CREATE, ...
  entityType: string;
  entityId: string;
  oldValues?: unknown;
  newValues?: unknown;
  metadata?: unknown;
  workstation?: string;
  timestamp: Date;
}

const schema = new Schema<AuditLogDoc>(
  {
    auditId: { type: String, required: true, unique: true },
    actorId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true, index: true },
    oldValues: Schema.Types.Mixed,
    newValues: Schema.Types.Mixed,
    metadata: Schema.Types.Mixed,
    workstation: String,
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

schema.index({ timestamp: -1 });
schema.index({ action: 1, timestamp: -1 });

schema.plugin(syncMetadataPlugin);

export const AuditLogModel = model<AuditLogDoc>('AuditLog', schema);
