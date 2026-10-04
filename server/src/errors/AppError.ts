import { ErrorCodes, ErrorCode } from './codes';

// Base operational error. Services throw these; middleware serializes them.
export class AppError extends Error {
  constructor(
    public code: ErrorCode | string,
    message: string,
    public statusCode = 500,
    public details?: unknown,
  ) {
    super(message);
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(ErrorCodes.VALIDATION_ERROR, message, 400, details);
  }
}
export class AuthError extends AppError {
  constructor(code: string, message: string, status = 401) {
    super(code, message, status);
  }
}
export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions') {
    super(ErrorCodes.FORBIDDEN, message, 403);
  }
}
export class NotFoundError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 404);
  }
}
export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 409);
  }
}
