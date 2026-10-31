import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import morgan from 'morgan';
import { env } from './config/env';
import { router } from './routes';
import { errorHandler } from './middleware/errorHandler.middleware';
import { apiLimiter } from './middleware/rateLimit.middleware';

export interface BuildAppOptions {
  /**
   * When the Electron main process starts the API on loopback, every request
   * must carry this per-launch secret. A standalone web dev server leaves it
   * unset, so the normal JWT authentication remains the only gate.
   */
  desktopSecret?: string;
}

export function buildApp(options: BuildAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  // Locked-down CORS: lab frontend + Electron origins only. No wildcard.
  app.use(cors({ origin: [...env.FRONTEND_ORIGIN, 'app://labtrack'], credentials: true }));
  app.use(compression());
  // Inventory imports post a base64 workbook (the Electron bridge can only send
  // JSON/text bodies). The importer has no row or file-size limit; this ceiling
  // only stops a runaway body from exhausting memory.
  // shortcut: whole body is buffered, so transport caps at 100 MB; stream the upload if bigger files are ever needed.
  app.use(express.json({ limit: '100mb' }));
  app.use(morgan('combined'));

  if (options.desktopSecret) {
    app.use('/api', (req, res, next) => {
      if (req.header('x-labtrack-desktop-secret') !== options.desktopSecret) {
        return res.status(401).json({
          success: false,
          error: { code: 'DESKTOP_SECRET_REQUIRED', message: 'Local desktop request was not authenticated' },
        });
      }
      next();
    });
  }

  app.use('/api', apiLimiter, router);
  app.get('/health', (_req, res) => res.json({ success: true, data: { service: 'labtrack', ok: true } }));
  app.use((_req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  app.use(errorHandler);
  return app;
}
