import { Response } from 'express';

// Standard envelope: { success, data, message } / { success:false, error:{code,message,details} }
export function ok<T>(res: Response, data: T, message?: string, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data, message });
}
export function created<T>(res: Response, data: T, message?: string) {
  return ok(res, data, message, 201);
}
export function paginated<T>(
  res: Response,
  data: T[],
  page: number,
  limit: number,
  total: number,
  message?: string,
) {
  return res.json({
    success: true,
    data,
    message,
    pagination: { page, limit, total, pages: Math.ceil(total / Math.max(limit, 1)) },
  });
}
