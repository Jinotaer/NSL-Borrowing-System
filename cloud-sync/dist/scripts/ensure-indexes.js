"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("../db");
const indexes_1 = require("../indexes");
async function main() {
    const db = await (0, db_1.connectDatabase)();
    await (0, indexes_1.ensureRemoteIndexes)(db);
    // eslint-disable-next-line no-console
    console.log('Cloud sync indexes ensured');
    await (0, db_1.closeDatabase)();
}
main().catch(async (error) => {
    // eslint-disable-next-line no-console
    console.error('Index setup failed', error);
    await (0, db_1.closeDatabase)().catch(() => { });
    process.exit(1);
});
//# sourceMappingURL=ensure-indexes.js.map