"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireDevice = requireDevice;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("./config");
const db_1 = require("./db");
const errors_1 = require("./errors");
// Tokens are HS256 JWTs signed by the enrollment CLI. A valid signature is not
// enough: the device row must still exist and be active, so revoking a lost
// laptop is one update rather than waiting for the token to expire.
async function requireDevice(req, _res, next) {
    try {
        const header = req.header('authorization') || '';
        const match = /^Bearer\s+(.+)$/i.exec(header);
        if (!match)
            throw new errors_1.ApiError(401, 'AUTH_REQUIRED', 'Missing device token');
        let claims;
        try {
            claims = jsonwebtoken_1.default.verify(match[1], config_1.config.SYNC_JWT_SECRET, { algorithms: ['HS256'] });
        }
        catch {
            throw new errors_1.ApiError(401, 'AUTH_INVALID', 'Device token is invalid or expired');
        }
        if (typeof claims.sub !== 'string' || claims.scope !== 'sync') {
            throw new errors_1.ApiError(401, 'AUTH_INVALID', 'Device token has the wrong scope');
        }
        const device = await (0, db_1.getDb)().collection('sync_devices').findOne({ _id: claims.sub });
        if (!device || device.active !== true) {
            throw new errors_1.ApiError(401, 'DEVICE_REVOKED', 'This device is not enrolled or has been revoked');
        }
        req.device = { deviceId: claims.sub, name: typeof claims.name === 'string' ? claims.name : undefined };
        next();
    }
    catch (error) {
        next(error);
    }
}
//# sourceMappingURL=auth.js.map