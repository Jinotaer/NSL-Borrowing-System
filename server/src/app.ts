import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import morgan from 'morgan';
import { env } from './config/env';
import { router } from './routes';
import { errorHandler } from './middleware/errorHandler.middleware';
import { apiLimiter } from './middleware/rateLimit.middleware';

export function buildApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  // Locked-down CORS: lab frontend + Electron origins only. No wildcard.
  app.use(cors({ origin: [...env.FRONTEND_ORIGIN, 'app://labtrack'], credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(morgan('combined'));
  app.use('/api', apiLimiter, router);
  app.get('/health', (_req, res) => res.json({ success: true, data: { service: 'labtrack', ok: true } }));
  app.use((_req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  app.use(errorHandler);
  return app;
}
