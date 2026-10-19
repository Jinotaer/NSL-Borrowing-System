import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/AuthService';
import { ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

// Thin controllers: parse input → call service → respond. No business logic here.
export const AuthController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const { email, idNumber, password } = req.body;
    const result = await AuthService.login(email ?? idNumber, password, req.ip);
    ok(res, result, 'Login successful');
  }),
  logout: asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    if (req.user) await AuthService.logout(req.user.userId);
    ok(res, {}, 'Logged out');
  }),
  me: asyncHandler(async (req: Request, res: Response) => {
    ok(res, { user: await AuthService.me(req.user!.userId) });
  }),
  forgotPassword: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await AuthService.requestPasswordReset(req.body.email));
  }),
  verifyResetCode: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await AuthService.verifyResetCode(req.body.email, req.body.code));
  }),
  resetPassword: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await AuthService.resetPassword(req.body.email, req.body.code, req.body.password), 'Password reset');
  }),
};
