"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("../config");
const db_1 = require("../db");
// Usage:
//   npm run enroll -- --device-id LAB-DESKTOP-01 --name "Front desk"
//   npm run enroll -- --revoke --device-id LAB-DESKTOP-01
async function main() {
    const args = process.argv.slice(2);
    const deviceId = valueOf(args, '--device-id') || process.env.SYNC_DEVICE_ID || 'LAB-DESKTOP-01';
    const name = valueOf(args, '--name') || process.env.SYNC_DEVICE_NAME || 'LabTrack desktop';
    const revoke = args.includes('--revoke');
    const db = await (0, db_1.connectDatabase)();
    if (revoke) {
        const result = await db
            .collection('sync_devices')
            .updateOne({ _id: deviceId }, { $set: { active: false, revokedAt: new Date() } });
        if (result.matchedCount === 0) {
            // eslint-disable-next-line no-console
            console.error(`No device named ${deviceId}`);
            process.exitCode = 1;
        }
        else {
            // eslint-disable-next-line no-console
            console.log(`Device ${deviceId} revoked.`);
        }
        await (0, db_1.closeDatabase)();
        return;
    }
    const token = jsonwebtoken_1.default.sign({ scope: 'sync', name }, config_1.config.SYNC_JWT_SECRET, {
        subject: deviceId,
        jwtid: (0, crypto_1.randomUUID)(),
        expiresIn: config_1.config.SYNC_TOKEN_TTL,
        algorithm: 'HS256',
    });
    await db.collection('sync_devices').updateOne({ _id: deviceId }, {
        $set: {
            name,
            active: true,
            lastEnrolledAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
    }, { upsert: true });
    await (0, db_1.closeDatabase)();
    // The token is a credential. Print it once and store it in the desktop app's
    // safeStorage-backed settings, never in a repository or a screenshot.
    // eslint-disable-next-line no-console
    console.log(`\nDevice ${deviceId} enrolled.\n\nSYNC_DEVICE_TOKEN=${token}\n`);
}
function valueOf(args, flag) {
    const index = args.indexOf(flag);
    if (index < 0)
        return undefined;
    return args[index + 1];
}
main().catch(async (error) => {
    // eslint-disable-next-line no-console
    console.error('Device enrollment failed', error);
    await (0, db_1.closeDatabase)().catch(() => { });
    process.exit(1);
});
//# sourceMappingURL=enroll-device.js.map