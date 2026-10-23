import type { NextFunction, Request, Response } from 'express';
declare module 'express-serve-static-core' {
    interface Request {
        device?: {
            deviceId: string;
            name?: string;
        };
    }
}
export declare function requireDevice(req: Request, _res: Response, next: NextFunction): Promise<void>;
