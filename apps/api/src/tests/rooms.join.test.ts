import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createPrismaClient } from '../database/prisma-client.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const describeWithDb = databaseUrl ? describe : describe.skip;

describeWithDb('T205 — Unión privada a sala (POST /v1/rooms/join)', () => {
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

  it('exige autenticación y token CSRF', async () => {
    const app = createApp({ prisma });

    const unauth = await request(app).post('/v1/rooms/join').send({ joinCode: 'ABCD2345EF' });
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe('UNAUTHENTICATED');

    const { agent } = await registerAuthenticatedAgent(app, 'j_nocsrf');
    const noCsrf = await agent.post('/v1/rooms/join').send({ joinCode: 'ABCD2345EF' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_INVALID');
  });

  it('permite unirse normalizando el código, rechaza duplicados y rechaza a un tercero', async () => {
    const app = createApp({ prisma });
    const host = await registerAuthenticatedAgent(app, 'j_host');
    const guest = await registerAuthenticatedAgent(app, 'j_guest');
    const third = await registerAuthenticatedAgent(app, 'j_third');

    const created = await host.agent.post('/v1/rooms').set('X-CSRF-Token', host.csrfToken).send({});
    expect(created.status).toBe(201);
    const joinCode = created.body.joinCode as string;

    // Anfitrión no puede ocupar el segundo asiento.
    const hostRejoin = await host.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', host.csrfToken)
      .send({ joinCode });
    expect(hostRejoin.status).toBe(409);
    expect(hostRejoin.body.code).toBe('ALREADY_MEMBER');

    // Invitado se une con código en minúsculas y guiones.
    const formattedCode = `${joinCode.slice(0, 5).toLowerCase()}-${joinCode.slice(5).toLowerCase()}`;
    const joined = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode: ` ${formattedCode} ` });

    expect(joined.status).toBe(200);
    expect(joined.body.room.id).toBe(created.body.roomId);
    expect(joined.body.room.joinCodeHash).toBeUndefined();
    expect(joined.body.room.participants).toHaveLength(2);
    expect(joined.body.room.participants[0]).toMatchObject({ userId: host.userId, seat: 0 });
    expect(joined.body.room.participants[1]).toMatchObject({ userId: guest.userId, seat: 1 });

    // Invitado ya unido recibe ALREADY_MEMBER.
    const guestRejoin = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode });
    expect(guestRejoin.status).toBe(409);
    expect(guestRejoin.body.code).toBe('ALREADY_MEMBER');

    // Tercero recibe ROOM_FULL y no ocupa asiento.
    const thirdJoin = await third.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', third.csrfToken)
      .send({ joinCode });
    expect(thirdJoin.status).toBe(409);
    expect(thirdJoin.body.code).toBe('ROOM_FULL');

    const activeParticipants = await prisma.roomParticipant.findMany({
      where: { roomId: created.body.roomId, leftAt: null },
    });
    expect(activeParticipants).toHaveLength(2);
  });

  it('resuelve de forma atómica una carrera de dos usuarios por el último asiento', async () => {
    const app = createApp({ prisma });
    const host = await registerAuthenticatedAgent(app, 'r_host');
    const contenderA = await registerAuthenticatedAgent(app, 'r_a');
    const contenderB = await registerAuthenticatedAgent(app, 'r_b');

    const created = await host.agent.post('/v1/rooms').set('X-CSRF-Token', host.csrfToken).send({});
    expect(created.status).toBe(201);
    const joinCode = created.body.joinCode as string;

    const [resA, resB] = await Promise.all([
      contenderA.agent
        .post('/v1/rooms/join')
        .set('X-CSRF-Token', contenderA.csrfToken)
        .send({ joinCode }),
      contenderB.agent
        .post('/v1/rooms/join')
        .set('X-CSRF-Token', contenderB.csrfToken)
        .send({ joinCode }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const rejected = [resA, resB].find((r) => r.status === 409);
    expect(rejected?.body.code).toBe('ROOM_FULL');

    const activeParticipants = await prisma.roomParticipant.findMany({
      where: { roomId: created.body.roomId, leftAt: null },
      orderBy: { seat: 'asc' },
    });
    expect(activeParticipants).toHaveLength(2);
    expect(activeParticipants.map((p) => p.seat)).toEqual([0, 1]);
  });

  it('rechaza códigos inválidos, inexistentes, salas expiradas y salas no abiertas sin filtrar datos', async () => {
    let currentTime = new Date('2026-12-31T10:00:00.000Z');
    const env = parseEnv({ ROOM_TTL_MS: '600000' });
    const app = createApp({ prisma, env, now: () => currentTime });

    const host = await registerAuthenticatedAgent(app, 'e_host');
    const guest = await registerAuthenticatedAgent(app, 'e_guest');

    const invalidFormat = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode: 'INVALID01!' });
    expect(invalidFormat.status).toBe(400);
    expect(invalidFormat.body.code).toBe('INVALID_INVITE');

    const nonexistent = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode: 'ZZZZZZZZZZ' });
    expect(nonexistent.status).toBe(404);
    expect(nonexistent.body.code).toBe('INVALID_INVITE');
    expect(nonexistent.body.message).toBe(invalidFormat.body.message);

    // Sala expirada -> 410 ROOM_EXPIRED y pasa a CANCELED.
    const created = await host.agent.post('/v1/rooms').set('X-CSRF-Token', host.csrfToken).send({});
    expect(created.status).toBe(201);
    const joinCode = created.body.joinCode as string;

    currentTime = new Date('2026-12-31T10:11:00.000Z');
    const expiredRes = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode });
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body.code).toBe('ROOM_EXPIRED');

    // Intento posterior sobre sala ya CANCELED -> 409 ROOM_NOT_OPEN.
    const canceledRes = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode });
    expect(canceledRes.status).toBe(409);
    expect(canceledRes.body.code).toBe('ROOM_NOT_OPEN');
  });

  it('aplica rate limit al unirse por código', async () => {
    const app = createApp({
      prisma,
      rateLimits: {
        roomWindowMs: 60_000,
        roomJoinMaxRequests: 2,
      },
    });
    const guest = await registerAuthenticatedAgent(app, 'rl_j');

    expect(
      (
        await guest.agent
          .post('/v1/rooms/join')
          .set('X-CSRF-Token', guest.csrfToken)
          .send({ joinCode: 'ZZZZZZZZZZ' })
      ).status,
    ).toBe(404);
    expect(
      (
        await guest.agent
          .post('/v1/rooms/join')
          .set('X-CSRF-Token', guest.csrfToken)
          .send({ joinCode: 'ZZZZZZZZZZ' })
      ).status,
    ).toBe(404);

    const third = await guest.agent
      .post('/v1/rooms/join')
      .set('X-CSRF-Token', guest.csrfToken)
      .send({ joinCode: 'ZZZZZZZZZZ' });
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('RATE_LIMITED');
  });
});
