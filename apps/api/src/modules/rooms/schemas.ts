import type { RoomStatus } from '@prisma/client';
import { z } from 'zod';

export const JoinRoomRequestSchema = z.object({
  joinCode: z
    .string()
    .trim()
    .min(1, 'Código de invitación requerido.')
    .max(32, 'Código de invitación inválido.'),
});

export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export type RoomParticipantViewDto = {
  readonly userId: string;
  readonly displayName: string;
  readonly seat: 0 | 1;
  readonly ready: boolean;
  readonly joinedAt: string;
};

export type PublicRoomViewDto = {
  readonly id: string;
  readonly status: RoomStatus;
  readonly hostUserId: string;
  readonly activeMatchId: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly participants: readonly RoomParticipantViewDto[];
};

export type CreateRoomResponseDto = {
  readonly roomId: string;
  readonly joinCode: string;
  readonly room: PublicRoomViewDto;
};

export type RoomEnvelopeResponseDto = {
  readonly room: PublicRoomViewDto;
};
