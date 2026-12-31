import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from './error-handler.js';

export type RateLimiterOptions = {
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly keyPrefix: string;
  readonly now?: () => number;
};

type Bucket = {
  count: number;
  resetAt: number;
};

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const now = options.now ?? (() => Date.now());

  return (req: Request, res: Response, next: NextFunction): void => {
    const currentMs = now();
    const clientIp = req.ip || 'unknown';
    const key = `${options.keyPrefix}:${clientIp}`;

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= currentMs) {
      buckets.set(key, {
        count: 1,
        resetAt: currentMs + options.windowMs,
      });

      if (buckets.size > 10_000) {
        for (const [entryKey, entry] of buckets.entries()) {
          if (entry.resetAt <= currentMs) {
            buckets.delete(entryKey);
          }
        }
      }

      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - currentMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(
        new AppError(
          429,
          'RATE_LIMITED',
          'Demasiadas solicitudes. Intentá nuevamente en unos segundos.',
        ),
      );
      return;
    }

    existing.count += 1;
    next();
  };
}
