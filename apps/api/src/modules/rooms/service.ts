import { Prisma } from '@prisma/client';
import { AppError } from '../../middleware/error-handler.js';
import {
  generateJoinCode,
  hashJoinCode,
  isValidNormalizedJoinCode,
  normalizeJoinCode,
} from './join-code.js';
import { RoomLimitReachedError, type RoomRepository, toPublicRoomView } from './repository.js';
import type { CreateRoomResponseDto, RoomEnvelopeResponseDto } from './schemas.js';

const MAX_JOIN_CODE_RETRIES = 3;

export type RoomServiceOptions = {
  readonly joinCodeSecret: string;
  readonly roomTtlMs: number;
  readonly maxActiveRoomsPerUser: number;
  readonly now?: () => Date;
  readonly generateCode?: () => string;
};

function isJoinCodeUniqueCollision(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export class RoomService {
  private readonly repository: RoomRepository;
  private readonly joinCodeSecret: string;
  private readonly roomTtlMs: number;
  private readonly maxActiveRoomsPerUser: number;
  private readonly now: () => Date;
  private readonly generateCode: () => string;

  constructor(repository: RoomRepository, options: RoomServiceOptions) {
    this.repository = repository;
    this.joinCodeSecret = options.joinCodeSecret;
    this.roomTtlMs = options.roomTtlMs;
    this.maxActiveRoomsPerUser = options.maxActiveRoomsPerUser;
    this.now = options.now ?? (() => new Date());
    this.generateCode = options.generateCode ?? generateJoinCode;
  }

  async createRoom(actorUserId: string): Promise<CreateRoomResponseDto> {
    const currentNow = this.now();
    const expiresAt = new Date(currentNow.getTime() + this.roomTtlMs);

    for (let attempt = 0; attempt < MAX_JOIN_CODE_RETRIES; attempt += 1) {
      const joinCode = this.generateCode();
      const joinCodeHash = hashJoinCode(this.joinCodeSecret, joinCode);

      try {
        const created = await this.repository.createRoomWithHost({
          hostUserId: actorUserId,
          joinCodeHash,
          expiresAt,
          maxActiveRoomsPerUser: this.maxActiveRoomsPerUser,
          now: currentNow,
        });

        return {
          roomId: created.id,
          joinCode,
          room: toPublicRoomView(created),
        };
      } catch (err) {
        if (err instanceof RoomLimitReachedError) {
          throw new AppError(
            409,
            'ROOM_LIMIT_REACHED',
            'Alcanzaste el límite máximo de salas activas.',
          );
        }
        if (isJoinCodeUniqueCollision(err) && attempt < MAX_JOIN_CODE_RETRIES - 1) {
          continue;
        }
        throw err;
      }
    }

    throw new AppError(500, 'INTERNAL_ERROR', 'No se pudo generar un código de sala único.');
  }

  async joinRoom(actorUserId: string, rawJoinCode: string): Promise<RoomEnvelopeResponseDto> {
    const normalized = normalizeJoinCode(rawJoinCode);
    if (!isValidNormalizedJoinCode(normalized)) {
      throw new AppError(400, 'INVALID_INVITE', 'Invitación inválida o inexistente.');
    }

    const joinCodeHash = hashJoinCode(this.joinCodeSecret, normalized);
    const result = await this.repository.joinRoomByCodeHash({
      userId: actorUserId,
      joinCodeHash,
      now: this.now(),
    });

    if (!result.ok) {
      switch (result.reason) {
        case 'INVALID_INVITE':
          throw new AppError(404, 'INVALID_INVITE', 'Invitación inválida o inexistente.');
        case 'ROOM_EXPIRED':
          throw new AppError(410, 'ROOM_EXPIRED', 'La sala ha expirado.');
        case 'ROOM_NOT_OPEN':
          throw new AppError(409, 'ROOM_NOT_OPEN', 'La sala no está disponible para unirse.');
        case 'ALREADY_MEMBER':
          throw new AppError(409, 'ALREADY_MEMBER', 'Ya sos participante de esta sala.');
        case 'ROOM_FULL':
          throw new AppError(409, 'ROOM_FULL', 'La sala ya está completa.');
      }
    }

    return {
      room: toPublicRoomView(result.room),
    };
  }
}
