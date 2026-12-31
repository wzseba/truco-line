import { createHmac, randomInt } from 'node:crypto';

/** Alfabeto sin caracteres ambiguos (excluye 0/O/1/I): 32 símbolos -> 50 bits de entropía en 10 chars. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 10;

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
    const index = randomInt(0, JOIN_CODE_ALPHABET.length);
    code += JOIN_CODE_ALPHABET[index];
  }
  return code;
}

export function normalizeJoinCode(rawCode: string): string {
  return rawCode
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

export function isValidNormalizedJoinCode(code: string): boolean {
  if (code.length !== JOIN_CODE_LENGTH) {
    return false;
  }
  for (const ch of code) {
    if (!JOIN_CODE_ALPHABET.includes(ch)) {
      return false;
    }
  }
  return true;
}

export function hashJoinCode(secret: string, normalizedCode: string): string {
  return createHmac('sha256', secret).update(normalizedCode).digest('hex');
}
