import type { RoomStatus } from '@prisma/client';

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
