import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
});

export type ApiEnv = z.infer<typeof EnvSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): ApiEnv {
  return EnvSchema.parse(rawEnv);
}

export function loadEnv(): ApiEnv {
  return parseEnv(process.env);
}
