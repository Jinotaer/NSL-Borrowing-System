"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
function required(name, fallback = '') {
    return process.env[name] ?? fallback;
}
exports.config = {
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: parseInt(process.env.PORT || '5100', 10),
    MONGODB_URI: required('MONGODB_URI', 'mongodb://127.0.0.1:27017/labtrack_cloud'),
    DNS_SERVERS: process.env.DNS_SERVERS || '',
    SYNC_JWT_SECRET: required('SYNC_JWT_SECRET', ''),
    SYNC_TOKEN_TTL: process.env.SYNC_TOKEN_TTL || '90d',
    SYNC_MAX_BATCH: Math.min(500, Math.max(1, parseInt(process.env.SYNC_MAX_BATCH || '500', 10))),
    LOG_REQUESTS: (process.env.LOG_REQUESTS || 'true') === 'true',
};
if (exports.config.SYNC_JWT_SECRET.length < 32) {
    throw new Error('SYNC_JWT_SECRET must be at least 32 characters');
}
//# sourceMappingURL=config.js.map