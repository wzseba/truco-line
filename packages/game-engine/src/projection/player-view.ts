import type { Card } from '../cards/types.js';
import type { LegalCommand } from '../state/commands.js';
import type {
  EnvidoStep,
  HandPhase,
  MatchFinishReason,
  MatchStatus,
  RuleSetVersion,
  TARGET_SCORE,
  TrucoLevel,
} from '../state/game-state.js';

/** Índice público de asiento dentro de la partida (sin exponer UserId interno del rival). */
export type Seat = 0 | 1;

/** Carta pública jugada sobre la mesa. */
export type PublicPlayedCard = {
  readonly trickIndex: 0 | 1 | 2;
  readonly actorSeat: Seat;
  readonly card: Card;
};

/** Estado público de una baza visible para ambos participantes. */
export type PublicTrickView = {
  readonly trickIndex: 0 | 1 | 2;
  readonly leadSeat: Seat;
  readonly plays: readonly {
    readonly actorSeat: Seat;
    readonly card: Card;
  }[];
  readonly outcome?:
    | { readonly kind: 'WINNER'; readonly winnerSeat: Seat }
    | { readonly kind: 'PARDA' };
};

/** Desafío pendiente proyectado con asientos públicos. */
export type PublicPendingChallenge =
  | {
      readonly kind: 'ENVIDO';
      readonly sequence: readonly EnvidoStep[];
      readonly callerSeat: Seat;
      readonly responderSeat: Seat;
    }
  | {
      readonly kind: 'TRUCO';
      readonly proposedLevel: 2 | 3 | 4;
      readonly callerSeat: Seat;
      readonly responderSeat: Seat;
    };

/** Truco suspendido proyectado con asientos públicos. */
export type PublicSuspendedTrucoChallenge = Extract<
  PublicPendingChallenge,
  { readonly kind: 'TRUCO' }
>;

/**
 * Proyección segura por espectador (`AC-009`).
 * Incluye únicamente cartas propias, mesa pública, comandos legales y puntajes;
 * nunca expone cartas ocultas del rival ni el mazo restante.
 */
export type PlayerGameView = {
  readonly ruleSetVersion: RuleSetVersion;
  readonly targetScore: typeof TARGET_SCORE;
  readonly status: MatchStatus;
  readonly handIndex: number;
  readonly selfSeat: Seat;
  readonly manoSeat: Seat;
  readonly dealerSeat: Seat;
  readonly scores: {
    readonly self: number;
    readonly opponent: number;
  };
  readonly phase: HandPhase;
  readonly trucoLevel: TrucoLevel;
  readonly envidoResolved: boolean;
  readonly ownCards: readonly Card[];
  readonly opponentCardCount: number;
  readonly playedCards: readonly PublicPlayedCard[];
  readonly tricks: readonly PublicTrickView[];
  readonly currentTurnSeat?: Seat;
  readonly pendingChallenge?: PublicPendingChallenge;
  readonly suspendedChallenge?: PublicSuspendedTrucoChallenge;
  readonly legalCommands: readonly LegalCommand[];
  readonly publicResult?: {
    readonly winnerSeat: Seat;
    readonly reason: MatchFinishReason;
  };
};
