import { z } from 'zod';

const DEV_FALLBACK_SESSION_SECRET = 'dev-only-session-secret-change-in-production-32b';
const DEV_FALLBACK_JOIN_CODE_SECRET = 'dev-only-join-code-secret-change-in-prod-32b';

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
    DATABASE_URL: z.string().trim().min(1).optional(),
    TEST_DATABASE_URL: z.string().trim().min(1).optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    SESSION_TTL_MS: z.coerce
      .number()
      .int()
      .min(60_000)
      .max(30 * 24 * 60 * 60 * 1000)
      .default(7 * 24 * 60 * 60 * 1000),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    JOIN_CODE_SECRET: z.string().min(32).optional(),
    ROOM_TTL_MS: z.coerce
      .number()
      .int()
      .min(60_000)
      .max(24 * 60 * 60 * 1000)
      .default(30 * 60 * 1000),
    MAX_ACTIVE_ROOMS_PER_USER: z.coerce.number().int().min(1).max(20).default(3),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && !data.SESSION_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET es obligatorio en producción (mínimo 32 caracteres).',
      });
    }
    if (data.NODE_ENV === 'production' && !data.JOIN_CODE_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JOIN_CODE_SECRET'],
        message: 'JOIN_CODE_SECRET es obligatorio en producción (mínimo 32 caracteres).',
      });
    }
  })
  .transform((data) => ({
    ...data,
    SESSION_SECRET: data.SESSION_SECRET ?? DEV_FALLBACK_SESSION_SECRET,
    JOIN_CODE_SECRET: data.JOIN_CODE_SECRET ?? DEV_FALLBACK_JOIN_CODE_SECRET,
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production',
  }));

export type ApiEnv = z.infer<typeof EnvSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): ApiEnv {
  return EnvSchema.parse(rawEnv);
}

export function loadEnv(): ApiEnv {
  return parseEnv(process.env);
}

export function requireDatabaseUrl(env: ApiEnv): string {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL no está configurada.');
  }
  return env.DATABASE_URL;
}
