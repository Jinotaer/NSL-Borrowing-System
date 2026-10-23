"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYNC_COLLECTIONS = void 0;
exports.isSyncCollection = isSyncCollection;
// Exactly the same names the desktop sync engine uses. A device token cannot
// touch users, audit logs, settings, counters or the sync bookkeeping.
exports.SYNC_COLLECTIONS = [
    'equipment',
    'apparatus',
    'apparatuscategories',
    'borrowbatches',
    'borrowingtransactions',
    'returnrecords',
    'inventorymovements',
    'conditionlogs',
];
function isSyncCollection(value) {
    return exports.SYNC_COLLECTIONS.includes(value);
}
//# sourceMappingURL=collections.js.map