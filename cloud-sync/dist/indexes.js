"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureRemoteIndexes = ensureRemoteIndexes;
const collections_1 = require("./collections");
async function ensureRemoteIndexes(db) {
    for (const collection of collections_1.SYNC_COLLECTIONS) {
        await db.collection(collection).createIndex({ serverUpdatedAt: 1, _id: 1 }, { name: 'sync_serverUpdatedAt_id' });
    }
    await db
        .collection('sync_devices')
        .createIndex({ active: 1, name: 1 }, { name: 'sync_device_active_name' });
}
//# sourceMappingURL=indexes.js.map