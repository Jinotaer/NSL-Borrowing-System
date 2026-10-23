"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildCloudApp = buildCloudApp;
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const config_1 = require("./config");
const auth_1 = require("./auth");
const errors_1 = require("./errors");
const sync_1 = require("./routes/sync");
function buildCloudApp() {
    const app = (0, express_1.default)();
    app.disable('x-powered-by');
    app.use((0, helmet_1.default)());
    app.use(express_1.default.json({ limit: '10mb' }));
    if (config_1.config.LOG_REQUESTS && config_1.config.NODE_ENV !== 'test') {
        app.use((0, morgan_1.default)('combined'));
    }
    const limiter = (0, express_rate_limit_1.default)({
        windowMs: 60_000,
        limit: 240,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many sync requests' } },
    });
    app.get('/health', (_req, res) => {
        res.json({ ok: true, service: 'labtrack-cloud-sync', time: new Date().toISOString() });
    });
    app.use('/api/sync', limiter, auth_1.requireDevice, sync_1.syncRouter);
    app.use((_req, res) => {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
    });
    app.use((error, _req, res, _next) => {
        if (error instanceof errors_1.ApiError) {
            return res.status(error.status).json({ error: { code: error.code, message: error.message } });
        }
        if (error instanceof SyntaxError) {
            return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
        }
        // eslint-disable-next-line no-console
        console.error('Cloud sync request failed', error);
        return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Cloud sync failed' } });
    });
    return app;
}
//# sourceMappingURL=app.js.map