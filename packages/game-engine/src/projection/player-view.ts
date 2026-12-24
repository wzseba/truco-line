import type { Card } from '../cards/types.js';
import { getOpponentUserId } from '../rules/tricks.js';
import type { LegalCommand } from '../state/commands.js';
import type {
  EnvidoStep,
  GameState,
  HandPhase,
  MatchFinishReason,
  MatchStatus,
  PendingChallenge,
  RuleSetVersion,
  SuspendedTrucoChallenge,
  TARGET_SCORE,
  TrucoLevel,
  UserId,
} from '../state/game-state.js';
import { getLegalCommands } from '../state/legal-commands.js';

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

function userIdToSeat(participants: readonly [UserId, UserId], userId: UserId): Seat {
  return participants[0] === userId ? 0 : 1;
}

function cloneCard(card: Card): Card {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
  };
}

function mapChallenge(
  participants: readonly [UserId, UserId],
  challenge: PendingChallenge,
): PublicPendingChallenge {
  const callerSeat = userIdToSeat(participants, challenge.callerUserId);
  const responderSeat = userIdToSeat(participants, challenge.responderUserId);

  if (challenge.kind === 'ENVIDO') {
    return {
      kind: 'ENVIDO',
      sequence: [...challenge.sequence],
      callerSeat,
      responderSeat,
    };
  }

  return {
    kind: 'TRUCO',
    proposedLevel: challenge.proposedLevel,
    callerSeat,
    responderSeat,
  };
}

function mapSuspendedChallenge(
  participants: readonly [UserId, UserId],
  suspended: SuspendedTrucoChallenge,
): PublicSuspendedTrucoChallenge {
  return {
    kind: 'TRUCO',
    proposedLevel: suspended.proposedLevel,
    callerSeat: userIdToSeat(participants, suspended.callerUserId),
    responderSeat: userIdToSeat(participants, suspended.responderUserId),
  };
}

/**
 * Genera una proyección pura y segura para `viewerUserId` (`AC-009`, `FR-014`).
 * Lanza un error genérico sin secretos si `viewerUserId` no pertenece a la partida.
 */
export function projectPlayerView(state: GameState, viewerUserId: UserId): PlayerGameView {
  if (typeof viewerUserId !== 'string' || !state.participants.includes(viewerUserId)) {
    throw new Error('El espectador no es un participante válido de la partida.');
  }

  const { participants, currentHand } = state;
  const opponentUserId = getOpponentUserId(participants, viewerUserId);
  const selfSeat = userIdToSeat(participants, viewerUserId);
  const manoSeat = userIdToSeat(participants, state.manoUserId);
  const dealerSeat = userIdToSeat(participants, state.dealerUserId);

  const ownCards = (currentHand.remainingHands[viewerUserId] ?? []).map(cloneCard);
  const opponentCardCount = (currentHand.remainingHands[opponentUserId] ?? []).length;

  const playedCards: PublicPlayedCard[] = [];
  const tricks: PublicTrickView[] = currentHand.tricks.map((trick) => {
    const plays = trick.plays.map((play) => {
      const actorSeat = userIdToSeat(participants, play.actorUserId);
      const card = cloneCard(play.card);
      playedCards.push({
        trickIndex: trick.trickIndex,
        actorSeat,
        card: cloneCard(card),
      });
      return { actorSeat, card };
    });

    const outcome = trick.outcome
      ? trick.outcome.kind === 'WINNER'
        ? ({
            kind: 'WINNER',
            winnerSeat: userIdToSeat(participants, trick.outcome.winnerUserId),
          } as const)
        : ({ kind: 'PARDA' } as const)
      : undefined;

    return {
      trickIndex: trick.trickIndex,
      leadSeat: userIdToSeat(participants, trick.leadUserId),
      plays,
      ...(outcome ? { outcome } : {}),
    };
  });

  const currentTurnSeat =
    state.status === 'ACTIVE' && currentHand.phase === 'AWAITING_ACTION'
      ? userIdToSeat(participants, currentHand.cardTurnUserId)
      : undefined;

  const pendingChallenge = currentHand.pendingChallenge
    ? mapChallenge(participants, currentHand.pendingChallenge)
    : undefined;

  const suspendedChallenge = currentHand.suspendedChallenge
    ? mapSuspendedChallenge(participants, currentHand.suspendedChallenge)
    : undefined;

  const publicResult =
    state.status !== 'ACTIVE' &&
    state.winnerUserId !== undefined &&
    state.finishReason !== undefined
      ? {
          winnerSeat: userIdToSeat(participants, state.winnerUserId),
          reason: state.finishReason,
        }
      : undefined;

  return {
    ruleSetVersion: state.ruleSetVersion,
    targetScore: state.targetScore,
    status: state.status,
    handIndex: state.handIndex,
    selfSeat,
    manoSeat,
    dealerSeat,
    scores: {
      self: state.scores[viewerUserId] ?? 0,
      opponent: state.scores[opponentUserId] ?? 0,
    },
    phase: currentHand.phase,
    trucoLevel: currentHand.trucoLevel,
    envidoResolved: currentHand.envidoResolved,
    ownCards,
    opponentCardCount,
    playedCards,
    tricks,
    ...(currentTurnSeat !== undefined ? { currentTurnSeat } : {}),
    ...(pendingChallenge !== undefined ? { pendingChallenge } : {}),
    ...(suspendedChallenge !== undefined ? { suspendedChallenge } : {}),
    legalCommands: [...getLegalCommands(state, viewerUserId)],
    ...(publicResult !== undefined ? { publicResult } : {}),
  };
}
