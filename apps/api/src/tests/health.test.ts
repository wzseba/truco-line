import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp, HealthResponseSchema } from '../app.js';
import { parseEnv } from '../config/env.js';
import { AppError } from '../middleware/error-handler.js';

describe('T201 — Base HTTP de apps/api', () => {
  it('GET /health responde 200 con payload válido y sin x-powered-by', async () => {
    const app = createApp();
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(typeof res.headers['x-correlation-id']).toBe('string');

    const parsed = HealthResponseSchema.parse(res.body);
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe('ok');
    expect(parsed.service).toBe('api');
  });

  it('propaga x-correlation-id válido y reemplaza uno inválido', async () => {
    const app = createApp();

    const validRes = await request(app).get('/health').set('x-correlation-id', 'req_trace-123');
    expect(validRes.status).toBe(200);
    expect(validRes.headers['x-correlation-id']).toBe('req_trace-123');

    const invalidRes = await request(app)
      .get('/health')
      .set('x-correlation-id', 'bad correlation id with spaces!');
    expect(invalidRes.status).toBe(200);
    expect(invalidRes.headers['x-correlation-id']).not.toBe('bad correlation id with spaces!');
    expect(invalidRes.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('devuelve 404 estructurado en rutas inexistentes', async () => {
    const app = createApp();
    const res = await request(app).get('/ruta-inexistente');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      code: 'NOT_FOUND',
      message: 'Recurso no encontrado.',
      correlationId: res.headers['x-correlation-id'],
    });
  });

  it('devuelve 400 VALIDATION_ERROR ante JSON malformado o error Zod', async () => {
    const PayloadSchema = z.object({
      name: z.string().min(3),
    });

    const app = createApp({
      registerRoutes: (instance) => {
        instance.post('/test-zod', (req, res) => {
          const parsed = PayloadSchema.parse(req.body);
          res.status(200).json(parsed);
        });
      },
    });

    const badJsonRes = await request(app)
      .post('/test-zod')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.code).toBe('VALIDATION_ERROR');
    expect(badJsonRes.body.correlationId).toBe(badJsonRes.headers['x-correlation-id']);

    const zodErrRes = await request(app).post('/test-zod').send({ name: 'a' });
    expect(zodErrRes.status).toBe(400);
    expect(zodErrRes.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Datos de entrada inválidos.',
      correlationId: zodErrRes.headers['x-correlation-id'],
    });
  });

  it('preserva AppError tipado y oculta detalles en errores inesperados', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const app = createApp({
        registerRoutes: (instance) => {
          instance.get('/test-app-error', () => {
            throw new AppError(409, 'VERSION_CONFLICT', 'Versión desactualizada.', 4);
          });
          instance.get('/test-crash', () => {
            throw new Error('SECRET_DB_PASSWORD=supersecret');
          });
        },
      });

      const appErrRes = await request(app).get('/test-app-error');
      expect(appErrRes.status).toBe(409);
      expect(appErrRes.body).toEqual({
        code: 'VERSION_CONFLICT',
        message: 'Versión desactualizada.',
        currentVersion: 4,
        correlationId: appErrRes.headers['x-correlation-id'],
      });

      const crashRes = await request(app).get('/test-crash');
      expect(crashRes.status).toBe(500);
      expect(crashRes.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Error interno del servidor.',
        correlationId: crashRes.headers['x-correlation-id'],
      });
      expect(JSON.stringify(crashRes.body)).not.toContain('supersecret');
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('valida variables de entorno con Zod', () => {
    expect(parseEnv({})).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      CORS_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: false,
      SESSION_TTL_MS: 604800000,
    });

    expect(
      parseEnv({
        NODE_ENV: 'production',
        PORT: '8080',
        CORS_ORIGIN: 'https://truco.example.com',
        SESSION_SECRET: 'prod-secret-key-with-at-least-32-characters',
        JOIN_CODE_SECRET: 'prod-join-secret-with-at-least-32-characters',
      }),
    ).toMatchObject({
      NODE_ENV: 'production',
      PORT: 8080,
      CORS_ORIGIN: 'https://truco.example.com',
      COOKIE_SECURE: true,
    });

    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow();
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        SESSION_SECRET: 'prod-secret-key-with-at-least-32-characters',
      }),
    ).toThrow();
    expect(() => parseEnv({ PORT: '99999' })).toThrow();
  });
});
