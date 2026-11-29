import { validateDeck } from '../cards/deck.js';
import type { Card } from '../cards/types.js';
import { createDomainError } from '../state/errors.js';
import type { DomainEvent } from '../state/events.js';
import {
  type GameConfig,
  type GameState,
  type HandState,
  RULE_SET_VERSION,
  TARGET_SCORE,
  type UserId,
} from '../state/game-state.js';
import type { CommandResult, CreateGameResult } from '../state/results.js';

function isValidUserId(value: unknown): value is UserId {
  return typeof value === 'string' && value.trim().length > 0;
}

function cloneCard(card: Card): Card {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
  };
}

function cloneTriplet(cards: readonly [Card, Card, Card]): readonly [Card, Card, Card] {
  return [cloneCard(cards[0]), cloneCard(cards[1]), cloneCard(cards[2])];
}

/**
 * Crea una mano inicial a partir de un mazo ya validado, repartiendo 3 cartas por jugador
 * de forma alternada comenzando por el mano (índices 0, 2, 4 y 1, 3, 5) y descartando las 34 restantes.
 */
export function buildDealtHand(
  validatedDeck: readonly Card[],
  manoUserId: UserId,
  dealerUserId: UserId,
): {
  readonly handState: HandState;
  readonly dealtHands: Readonly<Record<UserId, readonly [Card, Card, Card]>>;
} {
  const [c0, c1, c2, c3, c4, c5] = validatedDeck;
  if (!c0 || !c1 || !c2 || !c3 || !c4 || !c5) {
    throw new Error('El mazo validado debe contener al menos 6 cartas.');
  }

  const manoTriplet: readonly [Card, Card, Card] = [cloneCard(c0), cloneCard(c2), cloneCard(c4)];
  const dealerTriplet: readonly [Card, Card, Card] = [cloneCard(c1), cloneCard(c3), cloneCard(c5)];

  const handState: HandState = {
    originalHands: {
      [manoUserId]: cloneTriplet(manoTriplet),
      [dealerUserId]: cloneTriplet(dealerTriplet),
    },
    remainingHands: {
      [manoUserId]: [...cloneTriplet(manoTriplet)],
      [dealerUserId]: [...cloneTriplet(dealerTriplet)],
    },
    tricks: [],
    cardTurnUserId: manoUserId,
    phase: 'AWAITING_ACTION',
    trucoLevel: 1,
    envidoResolved: false,
  };

  const dealtHands: Readonly<Record<UserId, readonly [Card, Card, Card]>> = {
    [manoUserId]: cloneTriplet(manoTriplet),
    [dealerUserId]: cloneTriplet(dealerTriplet),
  };

  return { handState, dealtHands };
}

/**
 * Inicializa una partida 1 vs. 1 a 15 puntos validando configuración, participantes y mazo inyectado.
 * No almacena las 34 cartas no repartidas ni muta las entradas.
 */
export function createGame(config: GameConfig, shuffledDeck: readonly Card[]): CreateGameResult {
  if (config === null || typeof config !== 'object') {
    return {
      ok: false,
      error: createDomainError('INVALID_RULE_SET', 'La configuración de partida es obligatoria.'),
    };
  }

  if (config.ruleSetVersion !== RULE_SET_VERSION || config.targetScore !== TARGET_SCORE) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_RULE_SET',
        `Versión de reglas o puntaje objetivo no soportado; se requiere ${RULE_SET_VERSION} a ${TARGET_SCORE} puntos.`,
      ),
    };
  }

  if (!Array.isArray(config.participants) || config.participants.length !== 2) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PLAYER',
        'La partida requiere exactamente 2 participantes.',
      ),
    };
  }

  const [participantA, participantB] = config.participants;
  if (!isValidUserId(participantA) || !isValidUserId(participantB)) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PLAYER',
        'Todos los identificadores de participantes deben ser válidos y no vacíos.',
      ),
    };
  }

  if (participantA === participantB) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PLAYER',
        'Los dos participantes de la partida deben ser jugadores distintos.',
      ),
    };
  }

  if (
    !isValidUserId(config.firstManoUserId) ||
    (config.firstManoUserId !== participantA && config.firstManoUserId !== participantB)
  ) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PLAYER',
        'El jugador mano inicial debe pertenecer a los participantes de la partida.',
      ),
    };
  }

  const deckValidation = validateDeck(shuffledDeck);
  if (!deckValidation.ok) {
    return {
      ok: false,
      error: deckValidation.error,
    };
  }

  const manoUserId = config.firstManoUserId;
  const dealerUserId = manoUserId === participantA ? participantB : participantA;
  const { handState, dealtHands } = buildDealtHand(deckValidation.deck, manoUserId, dealerUserId);

  const state: GameState = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: [participantA, participantB],
    scores: {
      [participantA]: 0,
      [participantB]: 0,
    },
    handIndex: 0,
    manoUserId,
    dealerUserId,
    currentHand: handState,
    status: 'ACTIVE',
  };

  const events: readonly DomainEvent[] = [
    {
      type: 'MatchStarted',
      ruleSetVersion: RULE_SET_VERSION,
      targetScore: TARGET_SCORE,
      participants: [participantA, participantB],
      firstManoUserId: manoUserId,
    },
    {
      type: 'HandDealt',
      handIndex: 0,
      manoUserId,
      dealerUserId,
      dealtHands,
    },
  ];

  return {
    ok: true,
    state,
    events,
  };
}

/**
 * Abre la siguiente mano tras finalizar la actual con ambos puntajes por debajo del objetivo,
 * alternando `manoUserId` y `dealerUserId` y descartando las 34 cartas sobrantes del nuevo mazo.
 */
export function dealNextHand(state: GameState, shuffledDeck: readonly Card[]): CommandResult {
  if (state.status !== 'ACTIVE') {
    return {
      ok: false,
      error: createDomainError(
        'MATCH_ALREADY_FINISHED',
        'No se puede repartir una nueva mano porque la partida ya finalizó.',
      ),
    };
  }

  const [p0, p1] = state.participants;
  if (
    (state.scores[p0] ?? 0) >= state.targetScore ||
    (state.scores[p1] ?? 0) >= state.targetScore
  ) {
    return {
      ok: false,
      error: createDomainError(
        'MATCH_ALREADY_FINISHED',
        'La partida ya alcanzó el puntaje objetivo.',
      ),
    };
  }

  if (state.currentHand.phase !== 'HAND_FINISHED') {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PHASE',
        `Solo se puede repartir la siguiente mano cuando la mano actual finalizó (${state.currentHand.phase}).`,
      ),
    };
  }

  const deckValidation = validateDeck(shuffledDeck);
  if (!deckValidation.ok) {
    return {
      ok: false,
      error: deckValidation.error,
    };
  }

  const nextManoUserId = state.dealerUserId;
  const nextDealerUserId = state.manoUserId;
  const nextHandIndex = state.handIndex + 1;
  const { handState, dealtHands } = buildDealtHand(
    deckValidation.deck,
    nextManoUserId,
    nextDealerUserId,
  );

  return {
    ok: true,
    nextState: {
      ...state,
      handIndex: nextHandIndex,
      manoUserId: nextManoUserId,
      dealerUserId: nextDealerUserId,
      currentHand: handState,
    },
    events: [
      {
        type: 'HandDealt',
        handIndex: nextHandIndex,
        manoUserId: nextManoUserId,
        dealerUserId: nextDealerUserId,
        dealtHands,
      },
    ],
  };
}
