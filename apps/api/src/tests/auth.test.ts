import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createPrismaClient } from '../database/prisma-client.js';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../modules/auth/password.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const describeWithDb = databaseUrl ? describe : describe.skip;

function extractCookies(setCookieHeader: string | string[] | undefined): string[] {
  if (!setCookieHeader) {
    return [];
  }
  return Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
}

function findCookie(cookies: string[], name: string): string | undefined {
  return cookies.find((cookie) => cookie.startsWith(`${name}=`));
}

describe('T203 — Seguridad de contraseñas (scrypt)', () => {
  it('genera hashes con sal aleatoria distintos y verifica en tiempo constante', async () => {
    const hashA = await hashPassword('ClaveSegura123!');
    const hashB = await hashPassword('ClaveSegura123!');

    expect(hashA).not.toBe('ClaveSegura123!');
    expect(hashA).not.toBe(hashB);
    expect(hashA.startsWith('scrypt$16384$8$1$')).toBe(true);

    expect(await verifyPassword('ClaveSegura123!', hashA)).toBe(true);
    expect(await verifyPassword('ClaveSegura123!', hashB)).toBe(true);
    expect(await verifyPassword('ClaveIncorrecta', hashA)).toBe(false);
    expect(await verifyPassword('ClaveSegura123!', 'formato-invalido')).toBe(false);
  });
});

describeWithDb('T203 — Registro, login, logout, sesiones, cookies y CSRF', () => {
  const prisma: PrismaClient = createPrismaClient(databaseUrl);
  const createdUserIds: string[] = [];

  function uniqueUsername(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  }

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('registra usuario con contraseña hasheada, emite cookies seguras y oculta secretos', async () => {
    const app = createApp({ prisma });
    const username = uniqueUsername('reg');

    const res = await request(app)
      .post('/v1/auth/register')
      .send({
        username: `  ${username.toUpperCase()} `,
        displayName: '  Jugador Uno  ',
        password: 'PasswordSegura123!',
        email: `  ${username}@Example.com  `,
      });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      username,
      displayName: 'Jugador Uno',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.user.email).toBeUndefined();
    expect(typeof res.body.csrfToken).toBe('string');

    createdUserIds.push(res.body.user.id);

    const dbUser = await prisma.user.findUnique({
      where: { id: res.body.user.id },
      include: { sessions: true },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.passwordHash).toMatch(/^scrypt\$/);
    expect(dbUser?.passwordHash).not.toBe('PasswordSegura123!');
    expect(dbUser?.email).toBe(`${username}@example.com`);
    expect(dbUser?.sessions).toHaveLength(1);

    const cookies = extractCookies(res.headers['set-cookie']);
    const sidCookie = findCookie(cookies, SESSION_COOKIE_NAME);
    const csrfCookie = findCookie(cookies, CSRF_COOKIE_NAME);

    expect(sidCookie).toBeDefined();
    expect(sidCookie).toContain('HttpOnly');
    expect(sidCookie).toContain('SameSite=Lax');
    expect(sidCookie).toContain('Path=/');
    expect(csrfCookie).toBeDefined();
    expect(csrfCookie).not.toContain('HttpOnly');

    // Token almacenado en DB es el hash HMAC, nunca el valor crudo de la cookie.
    const rawSid = sidCookie?.split(';')[0]?.slice(`${SESSION_COOKIE_NAME}=`.length);
    expect(rawSid).toBeDefined();
    expect(dbUser?.sessions[0]?.tokenHash).not.toBe(rawSid);
  });

  it('rechaza registro duplicado con 409 USER_ALREADY_EXISTS', async () => {
    const app = createApp({ prisma });
    const username = uniqueUsername('dup');

    const first = await request(app).post('/v1/auth/register').send({
      username,
      displayName: 'Usuario Uno',
      password: 'PasswordSegura123!',
    });
    expect(first.status).toBe(201);
    createdUserIds.push(first.body.user.id);

    const second = await request(app).post('/v1/auth/register').send({
      username,
      displayName: 'Usuario Dos',
      password: 'PasswordSegura123!',
    });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('USER_ALREADY_EXISTS');
  });

  it('inicia sesión, valida GET /v1/auth/me, exige CSRF y revoca sesión en logout', async () => {
    const app = createApp({ prisma });
    const username = uniqueUsername('auth');

    const regRes = await request(app).post('/v1/auth/register').send({
      username,
      displayName: 'Ana Truco',
      password: 'PasswordSegura123!',
    });
    expect(regRes.status).toBe(201);
    createdUserIds.push(regRes.body.user.id);

    const wrongPass = await request(app).post('/v1/auth/login').send({
      username,
      password: 'OtraPassword!',
    });
    expect(wrongPass.status).toBe(401);
    expect(wrongPass.body.code).toBe('INVALID_CREDENTIALS');

    const unknownUser = await request(app)
      .post('/v1/auth/login')
      .send({
        username: uniqueUsername('missing'),
        password: 'PasswordSegura123!',
      });
    expect(unknownUser.status).toBe(401);
    expect(unknownUser.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknownUser.body.message).toBe(wrongPass.body.message);

    const agent = request.agent(app);
    const loginRes = await agent.post('/v1/auth/login').send({
      username,
      password: 'PasswordSegura123!',
    });
    expect(loginRes.status).toBe(200);
    const csrfToken = loginRes.body.csrfToken as string;

    const unauthMe = await request(app).get('/v1/auth/me');
    expect(unauthMe.status).toBe(401);
    expect(unauthMe.body.code).toBe('UNAUTHENTICATED');

    const meRes = await agent.get('/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.username).toBe(username);

    // Logout sin token CSRF debe fallar con 403 CSRF_INVALID.
    const missingCsrfLogout = await agent.post('/v1/auth/logout');
    expect(missingCsrfLogout.status).toBe(403);
    expect(missingCsrfLogout.body.code).toBe('CSRF_INVALID');

    // Origin ajeno también debe ser rechazado.
    const badOriginLogout = await agent
      .post('/v1/auth/logout')
      .set('Origin', 'https://evil.example.com')
      .set('X-CSRF-Token', csrfToken);
    expect(badOriginLogout.status).toBe(403);
    expect(badOriginLogout.body.code).toBe('CSRF_INVALID');

    // Logout válido con CSRF y origen permitido.
    const loginCookies = extractCookies(loginRes.headers['set-cookie']);
    const sidCookiePair = findCookie(loginCookies, SESSION_COOKIE_NAME)?.split(';')[0] ?? '';

    const logoutRes = await agent
      .post('/v1/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken);
    expect(logoutRes.status).toBe(204);

    // Reutilizar la cookie previa de sesión ya revocada debe ser rechazado.
    const afterLogoutMe = await request(app).get('/v1/auth/me').set('Cookie', sidCookiePair);
    expect(afterLogoutMe.status).toBe(401);
    expect(afterLogoutMe.body.code).toBe('UNAUTHENTICATED');
  });

  it('marca cookies con Secure cuando COOKIE_SECURE=true y aplica rate limit en login', async () => {
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: 'production-session-secret-with-32-chars',
      JOIN_CODE_SECRET: 'production-join-code-secret-with-32-chars',
      COOKIE_SECURE: 'true',
    });

    const app = createApp({
      prisma,
      env: prodEnv,
      rateLimits: {
        authWindowMs: 60_000,
        registerMaxRequests: 10,
        loginMaxRequests: 2,
      },
    });

    const username = uniqueUsername('sec');
    const regRes = await request(app).post('/v1/auth/register').send({
      username,
      displayName: 'Secure User',
      password: 'PasswordSegura123!',
    });
    expect(regRes.status).toBe(201);
    createdUserIds.push(regRes.body.user.id);

    const cookies = extractCookies(regRes.headers['set-cookie']);
    const sidCookie = findCookie(cookies, SESSION_COOKIE_NAME);
    expect(sidCookie).toContain('Secure');
    expect(sidCookie).toContain('HttpOnly');

    const attempt1 = await request(app).post('/v1/auth/login').send({
      username,
      password: 'bad-password',
    });
    expect(attempt1.status).toBe(401);

    const attempt2 = await request(app).post('/v1/auth/login').send({
      username,
      password: 'bad-password',
    });
    expect(attempt2.status).toBe(401);

    const attempt3 = await request(app).post('/v1/auth/login').send({
      username,
      password: 'bad-password',
    });
    expect(attempt3.status).toBe(429);
    expect(attempt3.body.code).toBe('RATE_LIMITED');
    expect(attempt3.headers['retry-after']).toBeDefined();
  });
});
