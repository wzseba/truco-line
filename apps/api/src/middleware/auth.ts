import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthenticatedSession, AuthService } from '../modules/auth/service.js';
import { AppError } from './error-handler.js';

export const SESSION_COOKIE_NAME = 'truco_sid';
export const CSRF_COOKIE_NAME = 'truco_csrf';

export type CookiePolicy = {
  readonly secure: boolean;
  readonly ttlMs: number;
};

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const parsed: Record<string, string> = {};
  const pairs = cookieHeader.split(';');

  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const name = pair.slice(0, eqIndex).trim();
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!name) {
      continue;
    }

    try {
      parsed[name] = decodeURIComponent(rawValue);
    } catch {
      parsed[name] = rawValue;
    }
  }

  return parsed;
}

export function setSessionCookies(
  res: Response,
  sessionToken: string,
  csrfToken: string,
  policy: CookiePolicy,
): void {
  res.cookie(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: policy.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: policy.ttlMs,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: policy.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: policy.ttlMs,
  });
}

export function clearSessionCookies(res: Response, secure: boolean): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
  });

  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
  });
}

export function getAuthSession(res: Response): AuthenticatedSession {
  const session = res.locals.authSession as AuthenticatedSession | undefined;
  if (!session) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sesión requerida.');
  }
  return session;
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function createAuthMiddleware(authService: AuthService): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const cookies = parseCookieHeader(req.header('cookie'));
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (!rawToken) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Autenticación requerida.'));
      return;
    }

    const session = await authService.authenticateToken(rawToken);
    if (!session) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Sesión inválida o expirada.'));
      return;
    }

    res.locals.authSession = session;
    next();
  };
}

export function createCsrfMiddleware(allowedOrigin: string): RequestHandler {
  const allowedOrigins = new Set(
    allowedOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  );

  return (req: Request, res: Response, next: NextFunction): void => {
    const requestOrigin = req.header('origin');
    if (requestOrigin !== undefined && !allowedOrigins.has(requestOrigin)) {
      next(new AppError(403, 'CSRF_INVALID', 'Origen no permitido.'));
      return;
    }

    const session = getAuthSession(res);
    const headerToken = req.header('x-csrf-token')?.trim() ?? '';
    if (!safeTokenEquals(headerToken, session.csrfToken)) {
      next(new AppError(403, 'CSRF_INVALID', 'Token CSRF inválido o faltante.'));
      return;
    }

    const cookies = parseCookieHeader(req.header('cookie'));
    const cookieCsrf = cookies[CSRF_COOKIE_NAME];
    if (cookieCsrf !== undefined && !safeTokenEquals(cookieCsrf, session.csrfToken)) {
      next(new AppError(403, 'CSRF_INVALID', 'Token CSRF inconsistente.'));
      return;
    }

    next();
  };
}
