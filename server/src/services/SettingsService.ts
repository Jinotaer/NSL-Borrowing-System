import { SystemSettingModel } from '../models/SystemSetting';
import { AuditService } from './AuditService';

// Staff-readable settings (loanDays, finePolicy...) vs admin-only sync/backup keys.
export const SettingsService = {
  async getAll() {
    const rows = await SystemSettingModel.find().lean();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },
  async update(key: string, value: unknown, actorId: string) {
    const row = await SystemSettingModel.findOneAndUpdate(
      { key }, { value, updatedBy: actorId }, { upsert: true, new: true },
    );
    await AuditService.record({ actorId, action: 'SETTING_UPDATE', entityType: 'setting', entityId: key, newValues: value });
    return row;
  },
};
