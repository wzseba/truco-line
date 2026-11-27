import type { Card } from '../cards/types.js';

export type UserId = string;

export const RULE_SET_VERSION = 'AR-1V1-15-NOFLOR-v1' as const;

/** Perfil de reglas aprobado para el MVP (1 vs. 1, 15 puntos, sin flor). */
export type RuleSetVersion = typeof RULE_SET_VERSION;

export const TARGET_SCORE = 15 as const;

/** Configuración inmutable de partida fijada al crearse. */
export type GameConfig = {
  readonly ruleSetVersion: RuleSetVersion;
  readonly targetScore: typeof TARGET_SCORE;
  readonly participants: readonly [UserId, UserId];
  readonly firstManoUserId: UserId;
};

/** Fases posibles de una mano dentro del motor. */
export type HandPhase =
  | 'AWAITING_ACTION'
  | 'PENDING_ENVIDO_RESPONSE'
  | 'PENDING_TRUCO_RESPONSE'
  | 'HAND_FINISHED';

/** Estado general de la partida. */
export type MatchStatus = 'ACTIVE' | 'FINISHED' | 'ABANDONED';

/** Causa auditable de finalización de partida. */
export type MatchFinishReason = 'SCORE_REACHED' | 'ABANDONED';

/** Nivel vigente de Truco en puntos de la mano (1 = sin Truco). */
export type TrucoLevel = 1 | 2 | 3 | 4;

/** Escalón individual dentro de una secuencia de Envido. */
export type EnvidoStep = 'ENVIDO' | 'REAL_ENVIDO' | 'FALTA_ENVIDO';

/** Desafío pendiente de respuesta explícita (`ACCEPT`, `DECLINE` o subida válida). */
export type PendingChallenge =
  | {
      readonly kind: 'ENVIDO';
      readonly sequence: readonly EnvidoStep[];
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
    }
  | {
      readonly kind: 'TRUCO';
      readonly proposedLevel: 2 | 3 | 4;
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
    };

/** Truco suspendido temporalmente cuando aplica «Envido está primero» (DR-01). */
export type SuspendedTrucoChallenge = Extract<PendingChallenge, { readonly kind: 'TRUCO' }>;

/** Carta jugada dentro de una baza por uno de los participantes. */
export type TrickPlay = {
  readonly actorUserId: UserId;
  readonly card: Card;
};

/** Resultado de una baza completada. */
export type TrickOutcome =
  | { readonly kind: 'WINNER'; readonly winnerUserId: UserId }
  | { readonly kind: 'PARDA' };

/** Estado inmutable de una baza (máximo tres por mano). */
export type TrickState = {
  readonly trickIndex: 0 | 1 | 2;
  readonly leadUserId: UserId;
  readonly plays: readonly TrickPlay[];
  readonly outcome?: TrickOutcome;
};

/** Estado interno de la mano actual, con separación entre turno de carta y respuesta de canto. */
export type HandState = {
  readonly originalHands: Readonly<Record<UserId, readonly [Card, Card, Card]>>;
  readonly remainingHands: Readonly<Record<UserId, readonly Card[]>>;
  readonly tricks: readonly TrickState[];
  readonly cardTurnUserId: UserId;
  readonly phase: HandPhase;
  readonly trucoLevel: TrucoLevel;
  readonly trucoRaiseOwnerUserId?: UserId;
  readonly envidoResolved: boolean;
  readonly pendingChallenge?: PendingChallenge;
  readonly suspendedChallenge?: SuspendedTrucoChallenge;
};

/** Estado completo privado del servidor, 100% inmutable y JSON-serializable. */
export type GameState = {
  readonly ruleSetVersion: RuleSetVersion;
  readonly targetScore: typeof TARGET_SCORE;
  readonly participants: readonly [UserId, UserId];
  readonly scores: Readonly<Record<UserId, number>>;
  readonly handIndex: number;
  readonly manoUserId: UserId;
  readonly dealerUserId: UserId;
  readonly currentHand: HandState;
  readonly status: MatchStatus;
  readonly winnerUserId?: UserId;
  readonly finishReason?: MatchFinishReason;
};
