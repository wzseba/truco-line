import type { PrismaClient, RoomStatus } from '@prisma/client';
import type { PublicRoomViewDto, RoomParticipantViewDto } from './schemas.js';

export type RoomParticipantRecord = {
  readonly id: string;
  readonly roomId: string;
  readonly userId: string;
  readonly seat: number;
  readonly ready: boolean;
  readonly joinedAt: Date;
  readonly leftAt: Date | null;
  readonly user: {
    readonly id: string;
    readonly displayName: string;
  };
};

export type RoomWithParticipantsRecord = {
  readonly id: string;
  readonly hostUserId: string;
  readonly status: RoomStatus;
  readonly activeMatchId: string | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly participants: readonly RoomParticipantRecord[];
};

export class RoomLimitReachedError extends Error {
  constructor() {
    super('ROOM_LIMIT_REACHED');
    this.name = 'RoomLimitReachedError';
  }
}

export function toPublicRoomView(room: RoomWithParticipantsRecord): PublicRoomViewDto {
  const activeParticipants: RoomParticipantViewDto[] = room.participants
    .filter((participant) => participant.leftAt === null)
    .sort((a, b) => a.seat - b.seat)
    .map((participant) => ({
      userId: participant.userId,
      displayName: participant.user.displayName,
      seat: participant.seat === 0 ? 0 : 1,
      ready: participant.ready,
      joinedAt: participant.joinedAt.toISOString(),
    }));

  return {
    id: room.id,
    status: room.status,
    hostUserId: room.hostUserId,
    activeMatchId: room.activeMatchId,
    createdAt: room.createdAt.toISOString(),
    expiresAt: room.expiresAt.toISOString(),
    participants: activeParticipants,
  };
}

export type CreateRoomWithHostInput = {
  readonly hostUserId: string;
  readonly joinCodeHash: string;
  readonly expiresAt: Date;
  readonly maxActiveRoomsPerUser: number;
  readonly now: Date;
};

export type JoinRoomByCodeHashInput = {
  readonly userId: string;
  readonly joinCodeHash: string;
  readonly now: Date;
};

export type JoinRoomByCodeHashResult =
  | { readonly ok: true; readonly room: RoomWithParticipantsRecord }
  | {
      readonly ok: false;
      readonly reason:
        | 'INVALID_INVITE'
        | 'ROOM_EXPIRED'
        | 'ROOM_NOT_OPEN'
        | 'ALREADY_MEMBER'
        | 'ROOM_FULL';
    };

export class RoomRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async createRoomWithHost(input: CreateRoomWithHostInput): Promise<RoomWithParticipantsRecord> {
    return this.prisma.$transaction(async (tx) => {
      // Serializa creación concurrente por usuario para hacer cumplir el cupo máximo.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${input.hostUserId}::uuid FOR UPDATE`;

      const expiredRooms = await tx.room.findMany({
        where: {
          hostUserId: input.hostUserId,
          status: { in: ['OPEN', 'READY'] },
          expiresAt: { lte: input.now },
        },
        select: { id: true },
      });

      if (expiredRooms.length > 0) {
        const expiredIds = expiredRooms.map((room) => room.id);
        await tx.room.updateMany({
          where: { id: { in: expiredIds } },
          data: { status: 'CANCELED' },
        });
        await tx.roomParticipant.updateMany({
          where: { roomId: { in: expiredIds }, leftAt: null },
          data: { leftAt: input.now, ready: false },
        });
      }

      const activeRoomsCount = await tx.roomParticipant.count({
        where: {
          userId: input.hostUserId,
          leftAt: null,
          room: {
            OR: [
              { status: 'IN_GAME' },
              {
                status: { in: ['OPEN', 'READY'] },
                expiresAt: { gt: input.now },
              },
            ],
          },
        },
      });

      if (activeRoomsCount >= input.maxActiveRoomsPerUser) {
        throw new RoomLimitReachedError();
      }

      return tx.room.create({
        data: {
          hostUserId: input.hostUserId,
          joinCodeHash: input.joinCodeHash,
          status: 'OPEN',
          expiresAt: input.expiresAt,
          participants: {
            create: {
              userId: input.hostUserId,
              seat: 0,
              ready: false,
            },
          },
        },
        select: {
          id: true,
          hostUserId: true,
          status: true,
          activeMatchId: true,
          createdAt: true,
          expiresAt: true,
          participants: {
            where: { leftAt: null },
            include: {
              user: {
                select: {
                  id: true,
                  displayName: true,
                },
              },
            },
          },
        },
      });
    });
  }

  async joinRoomByCodeHash(input: JoinRoomByCodeHashInput): Promise<JoinRoomByCodeHashResult> {
    return this.prisma.$transaction(async (tx) => {
      // Bloquea la fila de la sala para serializar carreras al último asiento.
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM rooms WHERE join_code_hash = ${input.joinCodeHash} FOR UPDATE
      `;

      const locked = lockedRows[0];
      if (!locked) {
        return { ok: false, reason: 'INVALID_INVITE' };
      }

      const room = await tx.room.findUnique({
        where: { id: locked.id },
        select: {
          id: true,
          hostUserId: true,
          status: true,
          activeMatchId: true,
          createdAt: true,
          expiresAt: true,
          participants: {
            where: { leftAt: null },
            include: {
              user: {
                select: {
                  id: true,
                  displayName: true,
                },
              },
            },
          },
        },
      });

      if (!room) {
        return { ok: false, reason: 'INVALID_INVITE' };
      }

      if ((room.status === 'OPEN' || room.status === 'READY') && room.expiresAt <= input.now) {
        await tx.room.update({
          where: { id: room.id },
          data: { status: 'CANCELED' },
        });
        await tx.roomParticipant.updateMany({
          where: { roomId: room.id, leftAt: null },
          data: { leftAt: input.now, ready: false },
        });
        return { ok: false, reason: 'ROOM_EXPIRED' };
      }

      const alreadyMember = room.participants.some((p) => p.userId === input.userId);
      if (alreadyMember) {
        return { ok: false, reason: 'ALREADY_MEMBER' };
      }

      if (room.status !== 'OPEN' && room.status !== 'READY') {
        return { ok: false, reason: 'ROOM_NOT_OPEN' };
      }

      if (room.participants.length >= 2) {
        return { ok: false, reason: 'ROOM_FULL' };
      }

      if (room.status !== 'OPEN') {
        return { ok: false, reason: 'ROOM_NOT_OPEN' };
      }

      const occupiedSeats = new Set(room.participants.map((p) => p.seat));
      const seat = occupiedSeats.has(0) ? 1 : 0;

      await tx.roomParticipant.create({
        data: {
          roomId: room.id,
          userId: input.userId,
          seat,
          ready: false,
        },
      });

      const updatedRoom = await tx.room.findUniqueOrThrow({
        where: { id: room.id },
        select: {
          id: true,
          hostUserId: true,
          status: true,
          activeMatchId: true,
          createdAt: true,
          expiresAt: true,
          participants: {
            where: { leftAt: null },
            include: {
              user: {
                select: {
                  id: true,
                  displayName: true,
                },
              },
            },
          },
        },
      });

      return { ok: true, room: updatedRoom };
    });
  }
}
