import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { requireDevice, requireScope } from './auth';
import { ApiError } from './errors';
import { syncRouter } from './routes/sync';
import { backupRouter } from './routes/backup';

export function buildCloudApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '10mb' }));

  if (config.LOG_REQUESTS && config.NODE_ENV !== 'test') {
    app.use(morgan('combined'));
  }

  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many sync requests' } },
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'labtrack-cloud-sync', time: new Date().toISOString() });
  });

  app.use('/api/sync', limiter, requireDevice, requireScope('sync'), syncRouter);
  app.use('/api/backup', limiter, requireDevice, requireScope('backup'), backupRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) {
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
