import type { PrismaClient, UserStatus } from '@prisma/client';

export type SessionWithUser = {
  readonly id: string;
  readonly userId: string;
  readonly tokenHash: string;
  readonly csrfToken: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
  readonly user: {
    readonly id: string;
    readonly username: string;
    readonly displayName: string;
    readonly status: UserStatus;
    readonly createdAt: Date;
  };
};

export type CreateSessionInput = {
  readonly userId: string;
  readonly tokenHash: string;
  readonly csrfToken: string;
  readonly expiresAt: Date;
};

export class SessionRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(input: CreateSessionInput): Promise<{ id: string }> {
    return this.prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        csrfToken: input.csrfToken,
        expiresAt: input.expiresAt,
      },
      select: { id: true },
    });
  }

  async findByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    return this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async revokeById(sessionId: string, revokedAt: Date): Promise<void> {
    await this.prisma.session.updateMany({
      where: {
        id: sessionId,
        revokedAt: null,
      },
      data: {
        revokedAt,
      },
    });
  }
}
