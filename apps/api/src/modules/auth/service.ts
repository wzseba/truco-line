import { createHmac, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AppError } from '../../middleware/error-handler.js';
import { type PublicUserDto, toPublicUser, type UserRecord } from '../users/repository.js';
import type { UserService } from '../users/service.js';
import { hashPassword, verifyPassword } from './password.js';
import type { SessionRepository } from './repository.js';
import type { LoginRequest, RegisterRequest } from './schemas.js';

const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

export type AuthenticatedSession = {
  readonly sessionId: string;
  readonly user: PublicUserDto;
  readonly csrfToken: string;
};

export type IssuedSessionResult = {
  readonly user: PublicUserDto;
  readonly sessionToken: string;
  readonly csrfToken: string;
  readonly expiresAt: Date;
};

export type AuthServiceOptions = {
  readonly sessionSecret: string;
  readonly sessionTtlMs: number;
  readonly now?: () => Date;
};

function hashSessionToken(secret: string, rawToken: string): string {
  return createHmac('sha256', secret).update(rawToken).digest('hex');
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export class AuthService {
  private readonly userService: UserService;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionSecret: string;
  private readonly sessionTtlMs: number;
  private readonly now: () => Date;

  constructor(
    userService: UserService,
    sessionRepository: SessionRepository,
    options: AuthServiceOptions,
  ) {
    this.userService = userService;
    this.sessionRepository = sessionRepository;
    this.sessionSecret = options.sessionSecret;
    this.sessionTtlMs = options.sessionTtlMs;
    this.now = options.now ?? (() => new Date());
  }

  async register(input: RegisterRequest): Promise<IssuedSessionResult> {
    const passwordHash = await hashPassword(input.password);

    let user: UserRecord;
    try {
      user = await this.userService.createUser({
        username: input.username,
        displayName: input.displayName,
        ...(input.email !== undefined ? { email: input.email } : {}),
        passwordHash,
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(
          409,
          'USER_ALREADY_EXISTS',
          'No se pudo completar el registro con los datos ingresados.',
        );
      }
      throw err;
    }

    return this.issueSession(toPublicUser(user));
  }

  async login(input: LoginRequest): Promise<IssuedSessionResult> {
    const user = await this.userService.findByUsername(input.username);

    if (!user) {
      // Ejecuta verificación ficticia para igualar costo temporal sin revelar existencia de cuenta.
      await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Credenciales inválidas.');
    }

    const passwordValid = await verifyPassword(input.password, user.passwordHash);
    if (!passwordValid || user.status !== 'ACTIVE') {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Credenciales inválidas.');
    }

    return this.issueSession(toPublicUser(user));
  }

  async authenticateToken(rawSessionToken: string): Promise<AuthenticatedSession | null> {
    if (rawSessionToken.length < 16 || rawSessionToken.length > 256) {
      return null;
    }

    const tokenHash = hashSessionToken(this.sessionSecret, rawSessionToken);
    const session = await this.sessionRepository.findByTokenHash(tokenHash);
    if (!session) {
      return null;
    }

    const currentTime = this.now();
    if (
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= currentTime.getTime() ||
      session.user.status !== 'ACTIVE'
    ) {
      return null;
    }

    return {
      sessionId: session.id,
      user: toPublicUser(session.user),
      csrfToken: session.csrfToken,
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.sessionRepository.revokeById(sessionId, this.now());
  }

  private async issueSession(user: PublicUserDto): Promise<IssuedSessionResult> {
    const sessionToken = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(this.sessionSecret, sessionToken);
    const expiresAt = new Date(this.now().getTime() + this.sessionTtlMs);

    await this.sessionRepository.create({
      userId: user.id,
      tokenHash,
      csrfToken,
      expiresAt,
    });

    return {
      user,
      sessionToken,
      csrfToken,
      expiresAt,
    };
  }
}
