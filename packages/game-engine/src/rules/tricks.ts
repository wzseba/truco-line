import { compareCard } from '../cards/ranking.js';
import type { Card } from '../cards/types.js';
import { createDomainError } from '../state/errors.js';
import type { DomainEvent } from '../state/events.js';
import type {
  GameState,
  HandState,
  TrickOutcome,
  TrickPlay,
  TrickState,
  UserId,
} from '../state/game-state.js';
import type { CommandResult } from '../state/results.js';
import { finishHandWithAward } from './scoring.js';

/** Obtiene el participante rival en una partida 1 vs. 1. */
export function getOpponentUserId(participants: readonly [UserId, UserId], userId: UserId): UserId {
  return participants[0] === userId ? participants[1] : participants[0];
}

function resolveTrickOutcome(firstPlay: TrickPlay, secondPlay: TrickPlay): TrickOutcome {
  const cmp = compareCard(firstPlay.card, secondPlay.card);
  if (cmp === 1) {
    return { kind: 'WINNER', winnerUserId: firstPlay.actorUserId };
  }
  if (cmp === -1) {
    return { kind: 'WINNER', winnerUserId: secondPlay.actorUserId };
  }
  return { kind: 'PARDA' };
}

/**
 * Determina el ganador de la mano según las reglas de bazas y pardas (`docs/domain-rules.md §5`):
 * - `P-A` / `P-B`: decide la segunda baza (finalización anticipada).
 * - `PPP`: triple parda favorece a `manoUserId`.
 * - `A-P` / `B-P` / `A-A` / `B-B`: gana quien ganó la primera (finalización anticipada).
 * - `A-B-A` / `A-B-B` / `A-B-P`: decide la tercera; si la tercera es parda, gana quien ganó la primera.
 */
export function resolveHandWinnerFromTricks(
  tricks: readonly TrickState[],
  manoUserId: UserId,
): UserId | undefined {
  const firstOutcome = tricks[0]?.outcome;
  const secondOutcome = tricks[1]?.outcome;
  if (!firstOutcome || !secondOutcome) {
    return undefined;
  }

  if (firstOutcome.kind === 'PARDA') {
    if (secondOutcome.kind === 'WINNER') {
      return secondOutcome.winnerUserId;
    }

    const thirdOutcome = tricks[2]?.outcome;
    if (!thirdOutcome) {
      return undefined;
    }

    return thirdOutcome.kind === 'WINNER' ? thirdOutcome.winnerUserId : manoUserId;
  }

  if (secondOutcome.kind === 'PARDA' || secondOutcome.winnerUserId === firstOutcome.winnerUserId) {
    return firstOutcome.winnerUserId;
  }

  const thirdOutcome = tricks[2]?.outcome;
  if (!thirdOutcome) {
    return undefined;
  }

  return thirdOutcome.kind === 'WINNER' ? thirdOutcome.winnerUserId : firstOutcome.winnerUserId;
}

function cloneCard(card: Card): Card {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
  };
}

/**
 * Ejecuta `PLAY_CARD` validando fase `AWAITING_ACTION`, turno de carta (`cardTurnUserId`)
 * y tenencia de la carta en `remainingHands[actorUserId]`.
 */
export function playCard(state: GameState, actorUserId: UserId, cardId: string): CommandResult {
  const { currentHand } = state;

  if (currentHand.phase !== 'AWAITING_ACTION') {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PHASE',
        `No se puede jugar carta en la fase actual (${currentHand.phase}).`,
      ),
    };
  }

  const lastTrick = currentHand.tricks[currentHand.tricks.length - 1];
  if (currentHand.tricks.length >= 3 && lastTrick?.outcome !== undefined) {
    return {
      ok: false,
      error: createDomainError('INVALID_PHASE', 'Las tres bazas de la mano ya finalizaron.'),
    };
  }

  if (currentHand.cardTurnUserId !== actorUserId) {
    return {
      ok: false,
      error: createDomainError('NOT_YOUR_TURN', 'No es tu turno para jugar una carta.'),
    };
  }

  if (typeof cardId !== 'string' || cardId.trim().length === 0) {
    return {
      ok: false,
      error: createDomainError('INVALID_CARD', 'El identificador de carta es inválido.'),
    };
  }

  const actorRemaining = currentHand.remainingHands[actorUserId] ?? [];
  const cardIndex = actorRemaining.findIndex((card) => card.id === cardId);
  if (cardIndex === -1) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_CARD',
        `La carta '${cardId}' no está disponible en tu mano actual.`,
      ),
    };
  }

  const targetCard = actorRemaining[cardIndex];
  if (!targetCard) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_CARD',
        `La carta '${cardId}' no está disponible en tu mano actual.`,
      ),
    };
  }

  const playedCard = cloneCard(targetCard);
  const nextRemainingHands: Readonly<Record<UserId, readonly Card[]>> = {
    ...currentHand.remainingHands,
    [actorUserId]: actorRemaining.filter((_, index) => index !== cardIndex),
  };

  const isClosingOpenTrick =
    lastTrick !== undefined && lastTrick.plays.length === 1 && lastTrick.outcome === undefined;

  if (isClosingOpenTrick) {
    const firstPlay = lastTrick.plays[0];
    if (!firstPlay) {
      return {
        ok: false,
        error: createDomainError('INVALID_PHASE', 'Estado de baza inconsistente.'),
      };
    }

    const secondPlay: TrickPlay = { actorUserId, card: playedCard };
    const outcome = resolveTrickOutcome(firstPlay, secondPlay);
    const updatedTrick: TrickState = {
      trickIndex: lastTrick.trickIndex,
      leadUserId: lastTrick.leadUserId,
      plays: [...lastTrick.plays, secondPlay],
      outcome,
    };

    const nextTricks: readonly TrickState[] = [...currentHand.tricks.slice(0, -1), updatedTrick];
    const nextCardTurnUserId =
      outcome.kind === 'WINNER' ? outcome.winnerUserId : lastTrick.leadUserId;

    const trickEvents: readonly DomainEvent[] = [
      {
        type: 'CardPlayed',
        handIndex: state.handIndex,
        trickIndex: lastTrick.trickIndex,
        actorUserId,
        card: playedCard,
      },
      {
        type: 'TrickFinished',
        handIndex: state.handIndex,
        trickIndex: lastTrick.trickIndex,
        outcome,
      },
    ];

    const updatedHand: HandState = {
      ...currentHand,
      remainingHands: nextRemainingHands,
      tricks: nextTricks,
      cardTurnUserId: nextCardTurnUserId,
    };

    const handWinnerUserId = resolveHandWinnerFromTricks(nextTricks, state.manoUserId);
    if (handWinnerUserId !== undefined) {
      const { nextState, events } = finishHandWithAward({
        state,
        updatedHand,
        winnerUserId: handWinnerUserId,
        points: currentHand.trucoLevel,
        pointsReason: 'HAND_WON',
        handFinishReason: 'TRICKS_WON',
        precedingEvents: trickEvents,
      });

      return {
        ok: true,
        nextState,
        events,
      };
    }

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: updatedHand,
      },
      events: trickEvents,
    };
  }

  const nextTrickIndex = currentHand.tricks.length as 0 | 1 | 2;
  const openedTrick: TrickState = {
    trickIndex: nextTrickIndex,
    leadUserId: actorUserId,
    plays: [{ actorUserId, card: playedCard }],
  };

  const nextCardTurnUserId = getOpponentUserId(state.participants, actorUserId);

  const events: readonly DomainEvent[] = [
    {
      type: 'CardPlayed',
      handIndex: state.handIndex,
      trickIndex: nextTrickIndex,
      actorUserId,
      card: playedCard,
    },
  ];

  return {
    ok: true,
    nextState: {
      ...state,
      currentHand: {
        ...currentHand,
        remainingHands: nextRemainingHands,
        tricks: [...currentHand.tricks, openedTrick],
        cardTurnUserId: nextCardTurnUserId,
      },
    },
    events,
  };
}

/**
 * Ejecuta `FOLD_HAND` según DR-04:
 * - Solo permitido en `AWAITING_ACTION`, sin cantos pendientes y en turno propio (`cardTurnUserId`).
 * - Adjudica al rival el `trucoLevel` vigente sin penalidad extra por «mazo en primera».
 */
export function foldHand(state: GameState, actorUserId: UserId): CommandResult {
  const { currentHand } = state;

  if (
    currentHand.phase !== 'AWAITING_ACTION' ||
    currentHand.pendingChallenge !== undefined ||
    currentHand.suspendedChallenge !== undefined
  ) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PHASE',
        'No podés irte al mazo con cantos pendientes o fuera de la fase de jugada.',
      ),
    };
  }

  if (currentHand.cardTurnUserId !== actorUserId) {
    return {
      ok: false,
      error: createDomainError('NOT_YOUR_TURN', 'Solo podés irte al mazo en tu turno de carta.'),
    };
  }

  const beneficiaryUserId = getOpponentUserId(state.participants, actorUserId);
  const awardedPoints = currentHand.trucoLevel;
  const handFoldedEvent: DomainEvent = {
    type: 'HandFolded',
    handIndex: state.handIndex,
    actorUserId,
    beneficiaryUserId,
    trucoLevel: currentHand.trucoLevel,
  };

  const { nextState, events } = finishHandWithAward({
    state,
    updatedHand: currentHand,
    winnerUserId: beneficiaryUserId,
    points: awardedPoints,
    pointsReason: 'HAND_FOLDED',
    handFinishReason: 'HAND_FOLDED',
    precedingEvents: [handFoldedEvent],
  });

  return {
    ok: true,
    nextState,
    events,
  };
}
