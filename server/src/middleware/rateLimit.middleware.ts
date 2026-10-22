import rateLimit from 'express-rate-limit';

// Login brute-force guard: 10 attempts / 15 min per IP (failures only counted
// via skipSuccessfulRequests). General API limiter is lenient for lab LAN use.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many login attempts, try again later.' } },
});

// First-run setup is unauthenticated. Only one request should ever succeed, but
// failed/invalid attempts still count, so cap them like account creation.
export const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many setup attempts, try again later.' } },
});

// Current-password verification is also a guessing surface when a token is
// stolen. Count failures, but not successful changes.
export const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many password change attempts, try again later.' } },
});

// Public self-registration is unauthenticated, so cap account creation per IP.
// Successful creations count too; this is an anti-abuse guard, not a login guard.
export const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many account creation attempts, try again later.' } },
});
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
});
