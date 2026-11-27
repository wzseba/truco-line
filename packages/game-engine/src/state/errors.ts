export const DOMAIN_ERROR_CODES = [
  'INVALID_CARD',
  'NOT_YOUR_TURN',
  'ILLEGAL_ACTION',
  'INVALID_PHASE',
  'MATCH_ALREADY_FINISHED',
  'INVALID_DECK',
  'INVALID_PLAYER',
  'INVALID_RULE_SET',
] as const;

/** Códigos de error de dominio definidos en SPEC-001. */
export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

/** Error de dominio tipado sin stack trace ni secretos internos. */
export type DomainError = {
  readonly code: DomainErrorCode;
  readonly message: string;
};

/** Crea un `DomainError` inmutable y JSON-serializable. */
export function createDomainError(code: DomainErrorCode, message: string): DomainError {
  return { code, message };
}
