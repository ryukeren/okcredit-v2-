import rateLimit from 'express-rate-limit';
import { sendError } from '../utils/response.js';

export function createAuthRateLimiter(maxAttempts = 15, windowMs = 15 * 60 * 1000) {
  return rateLimit({
    windowMs,
    max: maxAttempts,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many authentication attempts. Please wait before trying again.'
      );
    },
  });
}
