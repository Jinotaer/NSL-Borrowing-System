"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const app_1 = require("./app");
const config_1 = require("./config");
const db_1 = require("./db");
const indexes_1 = require("./indexes");
async function main() {
    const db = await (0, db_1.connectDatabase)();
    await (0, indexes_1.ensureRemoteIndexes)(db);
    const app = (0, app_1.buildCloudApp)();
    const server = app.listen(config_1.config.PORT, () => {
        // eslint-disable-next-line no-console
        console.log(`LabTrack cloud sync listening on :${config_1.config.PORT}`);
    });
    let closing = false;
    const shutdown = async (signal) => {
        if (closing)
            return;
        closing = true;
        // eslint-disable-next-line no-console
        console.log(`Cloud sync shutting down (${signal})`);
        await new Promise((resolve) => server.close(() => resolve()));
        await (0, db_1.closeDatabase)();
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
main().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Cloud sync boot failed', error);
    process.exit(1);
});
//# sourceMappingURL=server.js.map