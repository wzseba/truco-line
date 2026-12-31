import { type RequestHandler, Router } from 'express';
import {
  type CookiePolicy,
  clearSessionCookies,
  getAuthSession,
  setSessionCookies,
} from '../../middleware/auth.js';
import { LoginRequestSchema, RegisterRequestSchema } from './schemas.js';
import type { AuthService } from './service.js';

export type CreateAuthRouterOptions = {
  readonly authService: AuthService;
  readonly authMiddleware: RequestHandler;
  readonly csrfMiddleware: RequestHandler;
  readonly registerRateLimiter: RequestHandler;
  readonly loginRateLimiter: RequestHandler;
  readonly cookiePolicy: CookiePolicy;
};

export function createAuthRouter(options: CreateAuthRouterOptions): Router {
  const router = Router();
  const {
    authService,
    authMiddleware,
    csrfMiddleware,
    registerRateLimiter,
    loginRateLimiter,
    cookiePolicy,
  } = options;

  router.post('/register', registerRateLimiter, async (req, res) => {
    const input = RegisterRequestSchema.parse(req.body);
    const issued = await authService.register(input);

    setSessionCookies(res, issued.sessionToken, issued.csrfToken, cookiePolicy);
    res.status(201).json({
      user: issued.user,
      csrfToken: issued.csrfToken,
    });
  });

  router.post('/login', loginRateLimiter, async (req, res) => {
    const input = LoginRequestSchema.parse(req.body);
    const issued = await authService.login(input);

    setSessionCookies(res, issued.sessionToken, issued.csrfToken, cookiePolicy);
    res.status(200).json({
      user: issued.user,
      csrfToken: issued.csrfToken,
    });
  });

  router.post('/logout', authMiddleware, csrfMiddleware, async (_req, res) => {
    const session = getAuthSession(res);
    await authService.logout(session.sessionId);

    clearSessionCookies(res, cookiePolicy.secure);
    res.status(204).send();
  });

  router.get('/me', authMiddleware, (_req, res) => {
    const session = getAuthSession(res);
    res.status(200).json({
      user: session.user,
      csrfToken: session.csrfToken,
    });
  });

  return router;
}
