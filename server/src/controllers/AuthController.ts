import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/AuthService';
import { created, ok } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler.middleware';

// Thin controllers: parse input → call service → respond. No business logic here.
export const AuthController = {
  setupStatus: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, { needsSetup: await AuthService.needsSetup() });
  }),
  setup: asyncHandler(async (req: Request, res: Response) => {
    // First-run only; the service forces ADMIN and refuses any later call.
    created(res, await AuthService.setup(req.body), 'Administrator account created');
  }),
  login: asyncHandler(async (req: Request, res: Response) => {
    const { email, idNumber, password } = req.body;
    const result = await AuthService.login(email ?? idNumber, password, req.ip);
    ok(res, result, 'Login successful');
  }),
  register: asyncHandler(async (req: Request, res: Response) => {
    // The request body deliberately has no role; register() always creates STAFF.
    created(res, await AuthService.register(req.body), 'Account created');
  }),
  logout: asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    if (req.user) await AuthService.logout(req.user.userId);
    ok(res, {}, 'Logged out');
  }),
  me: asyncHandler(async (req: Request, res: Response) => {
    ok(res, { user: await AuthService.me(req.user!.userId) });
  }),
  changePassword: asyncHandler(async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = req.body;
    await AuthService.changePassword(req.user!.userId, currentPassword, newPassword);
    ok(res, {}, 'Password changed');
  }),
};
