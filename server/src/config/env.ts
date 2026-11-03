import crypto from 'crypto';
import dotenv from 'dotenv';
dotenv.config();

function required(name: string, fallback = ''): string {
  const v = process.env[name] ?? fallback;
  return v;
}

// Never fall back to a constant: a public default would let anyone forge
// tokens. Without JWT_SECRET a development/desktop run gets a random per-launch
// key (sessions end on restart); production refuses to boot below.
const jwtSecret = process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '5000', 10),
  LOCAL_MONGODB_URI: required('LOCAL_MONGODB_URI', 'mongodb://127.0.0.1:27017/labtrack'),
  ATLAS_MONGODB_URI: process.env.ATLAS_MONGODB_URI || '',
  CLOUD_API_URL: process.env.CLOUD_API_URL || '',
  CLOUD_API_KEY: process.env.CLOUD_API_KEY || '',
  CLOUD_SYNC_URL: process.env.CLOUD_SYNC_URL || '',
  CLOUD_SYNC_TOKEN: process.env.CLOUD_SYNC_TOKEN || '',
  JWT_SECRET: jwtSecret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '8h',
  BCRYPT_ROUNDS: parseInt(process.env.BCRYPT_ROUNDS || '12', 10),
  SYNC_ENABLED: (process.env.SYNC_ENABLED || 'true') === 'true',
  SYNC_BACKUP_ENABLED: (process.env.SYNC_BACKUP_ENABLED || 'false') === 'true',
  SYNC_INTERVAL_SECONDS: parseInt(process.env.SYNC_INTERVAL_SECONDS || '60', 10),
  SYNC_BATCH_SIZE: parseInt(process.env.SYNC_BATCH_SIZE || '500', 10),
  SYNC_REQUEST_TIMEOUT_MS: parseInt(process.env.SYNC_REQUEST_TIMEOUT_MS || '20000', 10),
  SYNC_MAX_ATTEMPTS: parseInt(process.env.SYNC_MAX_ATTEMPTS || '10', 10),
  SYNC_BASE_DELAY_MS: parseInt(process.env.SYNC_BASE_DELAY_MS || '2000', 10),
  SYNC_MAX_DELAY_MS: parseInt(process.env.SYNC_MAX_DELAY_MS || '300000', 10),
  FRONTEND_ORIGIN: (process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(','),
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',
};

if (env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32)) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production');
}
