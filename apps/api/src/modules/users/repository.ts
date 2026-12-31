import type { Prisma, PrismaClient, UserStatus } from '@prisma/client';

export type UserRecord = {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly passwordHash: string;
  readonly status: UserStatus;
  readonly createdAt: Date;
};

export type PublicUserDto = {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly createdAt: string;
};

export type CreateUserInput = {
  readonly username: string;
  readonly displayName: string;
  readonly email?: string;
  readonly passwordHash: string;
};

export function toPublicUser(
  user: Pick<UserRecord, 'id' | 'username' | 'displayName' | 'createdAt'>,
): PublicUserDto {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    createdAt: user.createdAt.toISOString(),
  };
}

export class UserRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const data: Prisma.UserCreateInput = {
      username: input.username,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      ...(input.email !== undefined ? { email: input.email } : {}),
    };

    return this.prisma.user.create({ data });
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({
      where: { username },
    });
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({
      where: { id },
    });
  }
}
