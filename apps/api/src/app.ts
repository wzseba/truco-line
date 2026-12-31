import type { PrismaClient } from '@prisma/client';
import express, { type Express } from 'express';
import { z } from 'zod';
import { type ApiEnv, parseEnv } from './config/env.js';
import { createAuthMiddleware, createCsrfMiddleware } from './middleware/auth.js';
import {
  correlationIdMiddleware,
  errorHandler,
  notFoundHandler,
} from './middleware/error-handler.js';
import { createRateLimiter } from './middleware/rate-limit.js';
import { SessionRepository } from './modules/auth/repository.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { AuthService } from './modules/auth/service.js';
import { RoomController } from './modules/rooms/controller.js';
import { RoomRepository } from './modules/rooms/repository.js';
import { createRoomsRouter } from './modules/rooms/routes.js';
import { RoomService } from './modules/rooms/service.js';
import { UserRepository } from './modules/users/repository.js';
import { UserService } from './modules/users/service.js';

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  status: z.literal('ok'),
  service: z.literal('api'),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export type RateLimitConfig = {
  readonly authWindowMs?: number;
  readonly registerMaxRequests?: number;
  readonly loginMaxRequests?: number;
  readonly roomWindowMs?: number;
  readonly roomCreateMaxRequests?: number;
  readonly roomJoinMaxRequests?: number;
};

export type CreateAppOptions = {
  readonly prisma?: PrismaClient;
  readonly env?: ApiEnv;
  readonly now?: () => Date;
  readonly rateLimits?: RateLimitConfig;
  readonly registerRoutes?: (app: Express) => void;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const env = options.env ?? parseEnv({});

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

  if (options.prisma) {
    const userRepository = new UserRepository(options.prisma);
    const userService = new UserService(userRepository);
    const sessionRepository = new SessionRepository(options.prisma);
    const authService = new AuthService(userService, sessionRepository, {
      sessionSecret: env.SESSION_SECRET,
      sessionTtlMs: env.SESSION_TTL_MS,
      ...(options.now ? { now: options.now } : {}),
    });

    const authMiddleware = createAuthMiddleware(authService);
    const csrfMiddleware = createCsrfMiddleware(env.CORS_ORIGIN);

    const authWindowMs = options.rateLimits?.authWindowMs ?? 60_000;
    const registerRateLimiter = createRateLimiter({
      windowMs: authWindowMs,
      maxRequests: options.rateLimits?.registerMaxRequests ?? 20,
      keyPrefix: 'auth_register',
    });
    const loginRateLimiter = createRateLimiter({
      windowMs: authWindowMs,
      maxRequests: options.rateLimits?.loginMaxRequests ?? 30,
      keyPrefix: 'auth_login',
    });

    app.use(
      '/v1/auth',
      createAuthRouter({
        authService,
        authMiddleware,
        csrfMiddleware,
        registerRateLimiter,
        loginRateLimiter,
        cookiePolicy: {
          secure: env.COOKIE_SECURE,
          ttlMs: env.SESSION_TTL_MS,
        },
      }),
    );

    const roomRepository = new RoomRepository(options.prisma);
    const roomService = new RoomService(roomRepository, {
      joinCodeSecret: env.JOIN_CODE_SECRET,
      roomTtlMs: env.ROOM_TTL_MS,
      maxActiveRoomsPerUser: env.MAX_ACTIVE_ROOMS_PER_USER,
      ...(options.now ? { now: options.now } : {}),
    });
    const roomController = new RoomController(roomService);
    const roomWindowMs = options.rateLimits?.roomWindowMs ?? 60_000;
    const roomCreateRateLimiter = createRateLimiter({
      windowMs: roomWindowMs,
      maxRequests: options.rateLimits?.roomCreateMaxRequests ?? 15,
      keyPrefix: 'rooms_create',
    });
    const roomJoinRateLimiter = createRateLimiter({
      windowMs: roomWindowMs,
      maxRequests: options.rateLimits?.roomJoinMaxRequests ?? 20,
      keyPrefix: 'rooms_join',
    });

    app.use(
      '/v1/rooms',
      createRoomsRouter({
        controller: roomController,
        authMiddleware,
        csrfMiddleware,
        createRateLimiter: roomCreateRateLimiter,
        joinRateLimiter: roomJoinRateLimiter,
      }),
    );
  }

  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
