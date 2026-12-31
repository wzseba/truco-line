import { type RequestHandler, Router } from 'express';
import type { RoomController } from './controller.js';

export type CreateRoomsRouterOptions = {
  readonly controller: RoomController;
  readonly authMiddleware: RequestHandler;
  readonly csrfMiddleware: RequestHandler;
  readonly createRateLimiter: RequestHandler;
  readonly joinRateLimiter: RequestHandler;
};

export function createRoomsRouter(options: CreateRoomsRouterOptions): Router {
  const router = Router();
  const { controller, authMiddleware, csrfMiddleware, createRateLimiter, joinRateLimiter } =
    options;

  router.post('/', authMiddleware, csrfMiddleware, createRateLimiter, controller.createRoom);
  router.post('/join', authMiddleware, csrfMiddleware, joinRateLimiter, controller.joinRoom);

  return router;
}
