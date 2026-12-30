import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

const CORRELATION_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly currentVersion: number | undefined;

  constructor(statusCode: number, code: string, message: string, currentVersion?: number) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.currentVersion = currentVersion;
  }
}

export type ErrorResponseBody = {
  readonly code: string;
  readonly message: string;
  readonly currentVersion?: number;
  readonly correlationId: string;
};

export function getCorrelationId(res: Response): string {
  const value = res.locals.correlationId;
  return typeof value === 'string' && value.length > 0 ? value : randomUUID();
}

export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const headerValue = req.header('x-correlation-id')?.trim();
  const correlationId =
    headerValue !== undefined && CORRELATION_ID_REGEX.test(headerValue)
      ? headerValue
      : randomUUID();

  res.locals.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  next();
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.'));
}

function isJsonSyntaxError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const maybeStatus = (err as { status?: unknown }).status;
  return maybeStatus === 400;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const correlationId = getCorrelationId(res);

  if (err instanceof AppError) {
    const body: ErrorResponseBody = {
      code: err.code,
      message: err.message,
      ...(err.currentVersion !== undefined ? { currentVersion: err.currentVersion } : {}),
      correlationId,
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ErrorResponseBody = {
      code: 'VALIDATION_ERROR',
      message: 'Datos de entrada inválidos.',
      correlationId,
    };
    res.status(400).json(body);
    return;
  }

  if (isJsonSyntaxError(err)) {
    const body: ErrorResponseBody = {
      code: 'VALIDATION_ERROR',
      message: 'Cuerpo JSON inválido.',
      correlationId,
    };
    res.status(400).json(body);
    return;
  }

  const errorName = err instanceof Error ? err.name : 'UnknownError';
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'unhandled_http_error',
      correlationId,
      method: req.method,
      path: req.path,
      errorName,
    }),
  );

  const body: ErrorResponseBody = {
    code: 'INTERNAL_ERROR',
    message: 'Error interno del servidor.',
    correlationId,
  };
  res.status(500).json(body);
};
