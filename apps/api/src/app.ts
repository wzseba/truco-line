import express, { type Express } from 'express';
import { z } from 'zod';
import {
  correlationIdMiddleware,
  errorHandler,
  notFoundHandler,
} from './middleware/error-handler.js';

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  status: z.literal('ok'),
  service: z.literal('api'),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export type CreateAppOptions = {
  readonly registerRoutes?: (app: Express) => void;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(correlationIdMiddleware);
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    const payload: HealthResponse = {
      ok: true,
      status: 'ok',
      service: 'api',
      timestamp: new Date().toISOString(),
    };
    res.status(200).json(payload);
  });

  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
