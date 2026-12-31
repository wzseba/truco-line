import { z } from 'zod';

export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

export const RegisterRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      USERNAME_REGEX,
      'El nombre de usuario debe tener entre 3 y 24 caracteres alfanuméricos o guión bajo.',
    ),
  displayName: z
    .string()
    .trim()
    .min(2, 'El nombre visible debe tener al menos 2 caracteres.')
    .max(32, 'El nombre visible no puede superar los 32 caracteres.'),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128, 'La contraseña no puede superar los 128 caracteres.'),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Email inválido.')).optional(),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Credenciales inválidas.')
    .max(254, 'Credenciales inválidas.'),
  password: z.string().min(1, 'Contraseña requerida.').max(128),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
