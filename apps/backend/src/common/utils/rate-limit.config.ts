import rateLimit from 'express-rate-limit';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';

/**
 * General rate limiter for API requests.
 * Authenticated users with valid JWT cookies bypass rate limiting
 * to prevent dashboard polling from triggering 429 errors.
 */
export const generalRateLimiter = (configService: ConfigService) => rateLimit({
  windowMs: parseInt(configService.get('RATE_LIMIT_WINDOW_MS', '900000')),
  max: parseInt(configService.get('RATE_LIMIT_MAX_REQUESTS', '500')),
  message: { error: 'Too many requests from this IP, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip for internal API calls (worker-to-backend)
    if (req.headers['x-internal-api-key'] === process.env.INTERNAL_API_KEY) {
      return true;
    }

    // Skip only for authenticated users with a VALID JWT cookie
    // Dashboard polling (accounts, status, statistics) should not count against rate limit
    const token = req.cookies?.token || req.cookies?.accessToken;
    if (!token) {
      return false;
    }

    try {
      jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      return true;
    } catch {
      return false;
    }
  },
});

export const authRateLimiter = (configService: ConfigService) => rateLimit({
  windowMs: parseInt(configService.get('RATE_LIMIT_AUTH_WINDOW_MS', '900000')),
  max: parseInt(configService.get('RATE_LIMIT_AUTH_MAX_REQUESTS', '20')),
  message: { error: 'Too many authentication attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
