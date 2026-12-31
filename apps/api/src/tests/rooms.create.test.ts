import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createPrismaClient } from '../database/prisma-client.js';
import {
  generateJoinCode,
  hashJoinCode,
  isValidNormalizedJoinCode,
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  normalizeJoinCode,
} from '../modules/rooms/join-code.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const describeWithDb = databaseUrl ? describe : describe.skip;

describe('T204 — Generación y hash seguro de códigos de sala', () => {
  it('genera códigos de 10 caracteres no ambiguos y no secuenciales', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const code = generateJoinCode();
      expect(code).toHaveLength(JOIN_CODE_LENGTH);
      expect(isValidNormalizedJoinCode(code)).toBe(true);
      for (const ch of code) {
        expect(JOIN_CODE_ALPHABET).toContain(ch);
      }
      expect(code).not.toMatch(/[01OI]/);
      codes.add(code);
    }

    expect(codes.size).toBe(100);
  });

  it('normaliza códigos y calcula HMAC sin exponer texto plano', () => {
    const normalized = normalizeJoinCode('  ab-cd 2345 ef ');
    expect(normalized).toBe('ABCD2345EF');
    expect(isValidNormalizedJoinCode(normalized)).toBe(true);
    expect(isValidNormalizedJoinCode('SHORT')).toBe(false);
    expect(isValidNormalizedJoinCode('ABCD0123EF')).toBe(false);

    const hashA = hashJoinCode('secret-for-test-only-at-least-32-chars', normalized);
    const hashB = hashJoinCode('secret-for-test-only-at-least-32-chars', normalized);
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).not.toContain(normalized);
  });
});

describeWithDb('T204 — Creación de sala privada (POST /v1/rooms)', () => {
  const prisma: PrismaClient = createPrismaClient(databaseUrl);
  const createdUserIds: string[] = [];

  function uniqueUsername(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  }

  async function registerAuthenticatedAgent(app: ReturnType<typeof createApp>, prefix: string) {
    const agent = request.agent(app);
    const username = uniqueUsername(prefix);
    const res = await agent.post('/v1/auth/register').send({
      username,
      displayName: `Jugador ${prefix}`,
      password: 'PasswordSegura123!',
    });
    expect(res.status).toBe(201);
    createdUserIds.push(res.body.user.id);
    return {
      agent,
      userId: res.body.user.id as string,
      csrfToken: res.body.csrfToken as string,
    };
  }

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await prisma.room.deleteMany({
        where: { hostUserId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('exige autenticación y token CSRF para crear una sala', async () => {
    const app = createApp({ prisma });

    const unauthRes = await request(app).post('/v1/rooms').send({});
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.code).toBe('UNAUTHENTICATED');

    const { agent } = await registerAuthenticatedAgent(app, 'nocsrf');
    const noCsrfRes = await agent.post('/v1/rooms').send({});
    expect(noCsrfRes.status).toBe(403);
    expect(noCsrfRes.body.code).toBe('CSRF_INVALID');
  });

  it('crea sala con roomId UUID, joinCode seguro, expiración y asiento 0 del anfitrión', async () => {
    let currentTime = new Date('2026-12-30T23:00:00.000Z');
    const env = parseEnv({
      JOIN_CODE_SECRET: 'test-join-code-secret-at-least-32-chars',
      ROOM_TTL_MS: '1800000',
      MAX_ACTIVE_ROOMS_PER_USER: '3',
    });

    const app = createApp({
      prisma,
      env,
      now: () => currentTime,
    });

    const { agent, userId, csrfToken } = await registerAuthenticatedAgent(app, 'host');
    const fakeHostId = randomUUID();

    const res = await agent
      .post('/v1/rooms')
      .set('X-CSRF-Token', csrfToken)
      .send({ hostUserId: fakeHostId });

    expect(res.status).toBe(201);
    expect(res.body.roomId).toMatch(/^[0-9a-f-]{36}$/);
    expect(isValidNormalizedJoinCode(res.body.joinCode)).toBe(true);
    expect(res.body.room).toMatchObject({
      id: res.body.roomId,
      status: 'OPEN',
      hostUserId: userId,
      activeMatchId: null,
      expiresAt: '2026-12-30T23:30:00.000Z',
    });
    expect(res.body.room.hostUserId).not.toBe(fakeHostId);
    expect(res.body.room.joinCodeHash).toBeUndefined();
    expect(res.body.room.participants).toHaveLength(1);
    expect(res.body.room.participants[0]).toMatchObject({
      userId,
      seat: 0,
      ready: false,
    });

    const dbRoom = await prisma.room.findUnique({
      where: { id: res.body.roomId },
    });
    expect(dbRoom).not.toBeNull();
    expect(dbRoom?.joinCodeHash).toBe(hashJoinCode(env.JOIN_CODE_SECRET, res.body.joinCode));
    expect(dbRoom?.joinCodeHash).not.toBe(res.body.joinCode);

    currentTime = new Date('2026-12-30T23:05:00.000Z');
  });

  it('aplica límite de salas activas por usuario, concurrencia y libera cupo al expirar', async () => {
    let currentTime = new Date('2026-12-30T23:00:00.000Z');
    const env = parseEnv({
      ROOM_TTL_MS: '600000',
      MAX_ACTIVE_ROOMS_PER_USER: '2',
    });

    const app = createApp({
      prisma,
      env,
      now: () => currentTime,
    });

    const { agent, csrfToken } = await registerAuthenticatedAgent(app, 'limit');

    const first = await agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({});
    expect(first.status).toBe(201);

    // Dos solicitudes simultáneas cuando queda 1 cupo: solo una debe prosperar.
    const [concurrentA, concurrentB] = await Promise.all([
      agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({}),
      agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({}),
    ]);

    const statuses = [concurrentA.status, concurrentB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const blocked = [concurrentA, concurrentB].find((r) => r.status === 409);
    expect(blocked?.body.code).toBe('ROOM_LIMIT_REACHED');

    // Al vencer ROOM_TTL_MS, las salas expiradas pasan a CANCELED y liberan el cupo.
    currentTime = new Date('2026-12-30T23:11:00.000Z');
    const afterExpiry = await agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({});
    expect(afterExpiry.status).toBe(201);

    const expiredInDb = await prisma.room.findUnique({
      where: { id: first.body.roomId },
    });
    expect(expiredInDb?.status).toBe('CANCELED');
  });

  it('aplica rate limit al crear salas', async () => {
    const app = createApp({
      prisma,
      rateLimits: {
        roomWindowMs: 60_000,
        roomCreateMaxRequests: 2,
      },
    });

    const { agent, csrfToken } = await registerAuthenticatedAgent(app, 'rlroom');

    expect((await agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({})).status).toBe(
      201,
    );
    expect((await agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({})).status).toBe(
      201,
    );

    const third = await agent.post('/v1/rooms').set('X-CSRF-Token', csrfToken).send({});
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('RATE_LIMITED');
  });
});
