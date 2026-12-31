import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../database/prisma-client.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const describeWithDb = databaseUrl ? describe : describe.skip;

describeWithDb('T202 — Esquema Prisma, migraciones y restricciones PostgreSQL', () => {
  const prisma: PrismaClient = createPrismaClient(databaseUrl);
  const createdRoomIds: string[] = [];
  const createdUserIds: string[] = [];

  async function createTestUser(prefix: string): Promise<{ id: string; username: string }> {
    const suffix = randomUUID().slice(0, 8);
    const user = await prisma.user.create({
      data: {
        username: `${prefix}_${suffix}`,
        displayName: `Test ${suffix}`,
        passwordHash: 'hash_placeholder',
      },
      select: { id: true, username: true },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function createTestRoom(hostUserId: string): Promise<{ id: string }> {
    const room = await prisma.room.create({
      data: {
        hostUserId,
        joinCodeHash: randomUUID().replaceAll('-', ''),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
      select: { id: true },
    });
    createdRoomIds.push(room.id);
    return room;
  }

  afterEach(async () => {
    if (createdRoomIds.length > 0) {
      await prisma.room.updateMany({
        where: { id: { in: createdRoomIds } },
        data: { activeMatchId: null },
      });
      await prisma.match.deleteMany({
        where: { roomId: { in: createdRoomIds } },
      });
      await prisma.room.deleteMany({
        where: { id: { in: createdRoomIds } },
      });
      createdRoomIds.length = 0;
    }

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

  it('impide duplicar usuario activo o asiento activo en sala, permitiendo reingreso tras leftAt', async () => {
    const host = await createTestUser('host');
    const guest = await createTestUser('guest');
    const room = await createTestRoom(host.id);

    await prisma.roomParticipant.create({
      data: { roomId: room.id, userId: host.id, seat: 0, ready: false },
    });

    await expect(
      prisma.roomParticipant.create({
        data: { roomId: room.id, userId: host.id, seat: 1, ready: false },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.roomParticipant.create({
        data: { roomId: room.id, userId: guest.id, seat: 0, ready: false },
      }),
    ).rejects.toThrow();

    const firstGuest = await prisma.roomParticipant.create({
      data: { roomId: room.id, userId: guest.id, seat: 1, ready: false },
    });

    await prisma.roomParticipant.update({
      where: { id: firstGuest.id },
      data: { leftAt: new Date() },
    });

    const rejoinedGuest = await prisma.roomParticipant.create({
      data: { roomId: room.id, userId: guest.id, seat: 1, ready: false },
    });
    expect(rejoinedGuest.seat).toBe(1);
    expect(rejoinedGuest.leftAt).toBeNull();
  });

  it('impide más de una partida activa por sala y permite revancha tras FINISHED', async () => {
    const host = await createTestUser('hostm');
    const guest = await createTestUser('guestm');
    const room = await createTestRoom(host.id);

    const firstMatch = await prisma.match.create({
      data: {
        roomId: room.id,
        ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
        status: 'ACTIVE',
        version: 1,
        participants: {
          create: [
            { userId: host.id, seat: 0, finalScore: 0 },
            { userId: guest.id, seat: 1, finalScore: 0 },
          ],
        },
      },
    });

    await expect(
      prisma.match.create({
        data: {
          roomId: room.id,
          ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
          status: 'ACTIVE',
          version: 1,
        },
      }),
    ).rejects.toThrow();

    await prisma.match.update({
      where: { id: firstMatch.id },
      data: {
        status: 'FINISHED',
        winnerUserId: host.id,
        endedAt: new Date(),
      },
    });

    const rematch = await prisma.match.create({
      data: {
        roomId: room.id,
        ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
        status: 'ACTIVE',
        version: 1,
      },
    });
    expect(rematch.id).not.toBe(firstMatch.id);
  });

  it('aplica restricciones CHECK sobre seat (0|1) y final_score (>= 0)', async () => {
    const host = await createTestUser('chk_h');
    const room = await createTestRoom(host.id);

    await expect(
      prisma.roomParticipant.create({
        data: { roomId: room.id, userId: host.id, seat: 2 },
      }),
    ).rejects.toThrow();

    const match = await prisma.match.create({
      data: {
        roomId: room.id,
        ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
        status: 'ACTIVE',
        version: 1,
      },
    });

    await expect(
      prisma.matchParticipant.create({
        data: { matchId: match.id, userId: host.id, seat: 0, finalScore: -1 },
      }),
    ).rejects.toThrow();
  });
});
