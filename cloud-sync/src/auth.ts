import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { getDb } from './db';
import { ApiError } from './errors';

declare module 'express-serve-static-core' {
  interface Request {
    device?: { deviceId: string; name?: string; scopes: string[] };
  }
}

interface DeviceClaims extends jwt.JwtPayload {
  scope?: string | string[];
  name?: string;
}

type Scope = 'sync' | 'backup';
const VALID_SCOPES = new Set<Scope>(['sync', 'backup']);

// Tokens are HS256 JWTs signed by the enrollment CLI. A valid signature is not
// enough: the device row must still exist and be active, so revoking a lost
// laptop is one update rather than waiting for the token to expire.
export async function requireDevice(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.header('authorization') || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) throw new ApiError(401, 'AUTH_REQUIRED', 'Missing device token');

    let claims: DeviceClaims;
    try {
      claims = jwt.verify(match[1], config.SYNC_JWT_SECRET, { algorithms: ['HS256'] }) as DeviceClaims;
    } catch {
      throw new ApiError(401, 'AUTH_INVALID', 'Device token is invalid or expired');
    }

    const scopes = (Array.isArray(claims.scope) ? claims.scope : [claims.scope])
      .filter((scope): scope is Scope => typeof scope === 'string' && VALID_SCOPES.has(scope as Scope));
    if (typeof claims.sub !== 'string' || scopes.length === 0) {
      throw new ApiError(401, 'AUTH_INVALID', 'Device token has the wrong scope');
    }

    const device = await getDb().collection('sync_devices').findOne({ _id: claims.sub as never });
    if (!device || device.active !== true) {
      throw new ApiError(401, 'DEVICE_REVOKED', 'This device is not enrolled or has been revoked');
    }

    req.device = {
      deviceId: claims.sub,
      name: typeof claims.name === 'string' ? claims.name : undefined,
      scopes,
    };
    next();
  } catch (error) {
    next(error);
  }
}

// Sync and backup are separate permissions: an operational data token must not
// be able to write account or audit rows.
export function requireScope(scope: Scope) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.device?.scopes.includes(scope)) {
      next(new ApiError(403, 'SCOPE_REQUIRED', `This device token cannot access ${scope} endpoints`));
      return;
    }
    next();
  };
}
