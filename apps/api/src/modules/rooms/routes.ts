import { type RequestHandler, Router } from 'express';
import type { RoomController } from './controller.js';

export type CreateRoomsRouterOptions = {
  readonly controller: RoomController;
  readonly authMiddleware: RequestHandler;
  readonly csrfMiddleware: RequestHandler;
  readonly createRateLimiter: RequestHandler;
};

export function createRoomsRouter(options: CreateRoomsRouterOptions): Router {
  const router = Router();
  const { controller, authMiddleware, csrfMiddleware, createRateLimiter } = options;

  router.post('/', authMiddleware, csrfMiddleware, createRateLimiter, controller.createRoom);

  return router;
}
