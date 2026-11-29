import { calculateEnvido } from '../cards/envido-value.js';
import { createDomainError, type DomainError } from '../state/errors.js';
import type { DomainEvent } from '../state/events.js';
import type { EnvidoStep, GameState, HandState, UserId } from '../state/game-state.js';
import type { CommandResult } from '../state/results.js';
import { applyPointsAward } from './scoring.js';
import { getOpponentUserId } from './tricks.js';

export type EnvidoCallCommandType = 'CALL_ENVIDO' | 'CALL_REAL_ENVIDO' | 'CALL_FALTA_ENVIDO';

type EnvidoTableEntry = {
  readonly acceptedPoints: number | 'FALTA';
  readonly declinedPoints: number;
  readonly allowedNextSteps: readonly EnvidoStep[];
};

/**
 * Tabla normativa de secuencias de Envido habilitadas en `docs/domain-rules.md §7`.
 */
const ENVIDO_SEQUENCE_TABLE: Readonly<Record<string, EnvidoTableEntry>> = {
  ENVIDO: {
    acceptedPoints: 2,
    declinedPoints: 1,
    allowedNextSteps: ['ENVIDO', 'REAL_ENVIDO', 'FALTA_ENVIDO'],
  },
  'ENVIDO>ENVIDO': {
    acceptedPoints: 4,
    declinedPoints: 2,
    allowedNextSteps: ['REAL_ENVIDO'],
  },
  REAL_ENVIDO: {
    acceptedPoints: 3,
    declinedPoints: 1,
    allowedNextSteps: ['FALTA_ENVIDO'],
  },
  'ENVIDO>REAL_ENVIDO': {
    acceptedPoints: 5,
    declinedPoints: 2,
    allowedNextSteps: ['FALTA_ENVIDO'],
  },
  'ENVIDO>ENVIDO>REAL_ENVIDO': {
    acceptedPoints: 7,
    declinedPoints: 4,
    allowedNextSteps: ['FALTA_ENVIDO'],
  },
  FALTA_ENVIDO: {
    acceptedPoints: 'FALTA',
    declinedPoints: 1,
    allowedNextSteps: [],
  },
  'ENVIDO>FALTA_ENVIDO': {
    acceptedPoints: 'FALTA',
    declinedPoints: 2,
    allowedNextSteps: [],
  },
  'REAL_ENVIDO>FALTA_ENVIDO': {
    acceptedPoints: 'FALTA',
    declinedPoints: 3,
    allowedNextSteps: [],
  },
  'ENVIDO>REAL_ENVIDO>FALTA_ENVIDO': {
    acceptedPoints: 'FALTA',
    declinedPoints: 5,
    allowedNextSteps: [],
  },
  'ENVIDO>ENVIDO>REAL_ENVIDO>FALTA_ENVIDO': {
    acceptedPoints: 'FALTA',
    declinedPoints: 7,
    allowedNextSteps: [],
  },
};

export const INITIAL_ENVIDO_STEPS: readonly EnvidoStep[] = [
  'ENVIDO',
  'REAL_ENVIDO',
  'FALTA_ENVIDO',
];

function commandTypeToStep(commandType: EnvidoCallCommandType): EnvidoStep {
  switch (commandType) {
    case 'CALL_ENVIDO':
      return 'ENVIDO';
    case 'CALL_REAL_ENVIDO':
      return 'REAL_ENVIDO';
    case 'CALL_FALTA_ENVIDO':
      return 'FALTA_ENVIDO';
  }
}

/** Convierte un escalón de Envido al comando correspondiente. */
export function envidoStepToCommandType(step: EnvidoStep): EnvidoCallCommandType {
  switch (step) {
    case 'ENVIDO':
      return 'CALL_ENVIDO';
    case 'REAL_ENVIDO':
      return 'CALL_REAL_ENVIDO';
    case 'FALTA_ENVIDO':
      return 'CALL_FALTA_ENVIDO';
  }
}

/** Indica si `actorUserId` cumple la ventana DR-01 para iniciar Envido en la mano actual. */
export function canInitiateEnvido(hand: HandState, actorUserId: UserId): boolean {
  return !hand.envidoResolved && isInFirstTrick(hand) && !hasPlayedFirstCard(hand, actorUserId);
}

function sequenceKey(sequence: readonly EnvidoStep[]): string {
  return sequence.join('>');
}

/** Indica si el jugador ya jugó su primera carta dentro de la primera baza. */
export function hasPlayedFirstCard(hand: HandState, userId: UserId): boolean {
  const firstTrick = hand.tricks[0];
  if (!firstTrick) {
    return false;
  }
  return firstTrick.plays.some((play) => play.actorUserId === userId);
}

/** Indica si la mano continúa en la primera baza (sin haberla cerrado). */
export function isInFirstTrick(hand: HandState): boolean {
  if (hand.tricks.length === 0) {
    return true;
  }
  return hand.tricks.length === 1 && hand.tricks[0]?.outcome === undefined;
}

/** Retorna los escalones de Envido permitidos como subida sobre la secuencia actual. */
export function getAllowedNextEnvidoSteps(sequence: readonly EnvidoStep[]): readonly EnvidoStep[] {
  return ENVIDO_SEQUENCE_TABLE[sequenceKey(sequence)]?.allowedNextSteps ?? [];
}

function resolveEnvidoAcceptedPoints(state: GameState, sequence: readonly EnvidoStep[]): number {
  const entry = ENVIDO_SEQUENCE_TABLE[sequenceKey(sequence)];
  if (!entry) {
    return 0;
  }
  if (entry.acceptedPoints === 'FALTA') {
    const [p0, p1] = state.participants;
    const maxScore = Math.max(state.scores[p0] ?? 0, state.scores[p1] ?? 0);
    return Math.max(1, state.targetScore - maxScore);
  }
  return entry.acceptedPoints;
}

function resolveEnvidoDeclinedPoints(sequence: readonly EnvidoStep[]): number {
  return ENVIDO_SEQUENCE_TABLE[sequenceKey(sequence)]?.declinedPoints ?? 0;
}

function validateEnvidoStartWindow(hand: HandState, actorUserId: UserId): DomainError | undefined {
  if (hand.envidoResolved) {
    return createDomainError('ILLEGAL_ACTION', 'El Envido ya fue resuelto en esta mano.');
  }

  if (!isInFirstTrick(hand) || hasPlayedFirstCard(hand, actorUserId)) {
    return createDomainError(
      'ILLEGAL_ACTION',
      'Solo se puede iniciar Envido en la primera baza antes de jugar la primera carta.',
    );
  }

  return undefined;
}

/**
 * Ejecuta `CALL_ENVIDO`, `CALL_REAL_ENVIDO` o `CALL_FALTA_ENVIDO`:
 * - En `AWAITING_ACTION`: inicia Envido en la primera baza antes de jugar carta propia.
 * - En `PENDING_TRUCO_RESPONSE`: suspende el Truco pendiente si aplica «Envido está primero» (DR-01).
 * - En `PENDING_ENVIDO_RESPONSE`: escala conforme a la tabla de secuencias.
 */
export function callEnvido(
  state: GameState,
  actorUserId: UserId,
  commandType: EnvidoCallCommandType,
): CommandResult {
  const { currentHand } = state;
  const step = commandTypeToStep(commandType);

  if (currentHand.phase === 'AWAITING_ACTION') {
    if (currentHand.cardTurnUserId !== actorUserId) {
      return {
        ok: false,
        error: createDomainError('NOT_YOUR_TURN', 'No es tu turno para cantar Envido.'),
      };
    }

    const windowError = validateEnvidoStartWindow(currentHand, actorUserId);
    if (windowError) {
      return { ok: false, error: windowError };
    }

    const responderUserId = getOpponentUserId(state.participants, actorUserId);
    const nextSequence: readonly EnvidoStep[] = [step];

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...currentHand,
          phase: 'PENDING_ENVIDO_RESPONSE',
          pendingChallenge: {
            kind: 'ENVIDO',
            sequence: nextSequence,
            callerUserId: actorUserId,
            responderUserId,
          },
        },
      },
      events: [
        {
          type: 'EnvidoCalled',
          handIndex: state.handIndex,
          callerUserId: actorUserId,
          responderUserId,
          step,
          sequence: nextSequence,
        },
      ],
    };
  }

  if (currentHand.phase === 'PENDING_TRUCO_RESPONSE') {
    const pending = currentHand.pendingChallenge;
    if (pending?.kind !== 'TRUCO') {
      return {
        ok: false,
        error: createDomainError('INVALID_PHASE', 'No hay un desafío de Truco pendiente.'),
      };
    }

    if (pending.responderUserId !== actorUserId) {
      return {
        ok: false,
        error: createDomainError(
          'NOT_YOUR_TURN',
          'Solo el destinatario del Truco puede anteponer «Envido está primero».',
        ),
      };
    }

    const windowError = validateEnvidoStartWindow(currentHand, actorUserId);
    if (windowError) {
      return { ok: false, error: windowError };
    }

    const nextSequence: readonly EnvidoStep[] = [step];
    const responderUserId = pending.callerUserId;

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...currentHand,
          phase: 'PENDING_ENVIDO_RESPONSE',
          suspendedChallenge: pending,
          pendingChallenge: {
            kind: 'ENVIDO',
            sequence: nextSequence,
            callerUserId: actorUserId,
            responderUserId,
          },
        },
      },
      events: [
        {
          type: 'EnvidoCalled',
          handIndex: state.handIndex,
          callerUserId: actorUserId,
          responderUserId,
          step,
          sequence: nextSequence,
          suspendedTrucoLevel: pending.proposedLevel,
        },
      ],
    };
  }

  if (currentHand.phase === 'PENDING_ENVIDO_RESPONSE') {
    const pending = currentHand.pendingChallenge;
    if (pending?.kind !== 'ENVIDO') {
      return {
        ok: false,
        error: createDomainError('INVALID_PHASE', 'No hay un desafío de Envido pendiente.'),
      };
    }

    if (pending.responderUserId !== actorUserId) {
      return {
        ok: false,
        error: createDomainError(
          'NOT_YOUR_TURN',
          'Solo el destinatario del Envido puede responder o elevar.',
        ),
      };
    }

    const allowedNext = getAllowedNextEnvidoSteps(pending.sequence);
    if (!allowedNext.includes(step)) {
      return {
        ok: false,
        error: createDomainError(
          'ILLEGAL_ACTION',
          `No se permite escalar '${step}' tras [${pending.sequence.join(', ')}].`,
        ),
      };
    }

    const nextSequence: readonly EnvidoStep[] = [...pending.sequence, step];
    const nextResponderUserId = pending.callerUserId;

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...currentHand,
          pendingChallenge: {
            kind: 'ENVIDO',
            sequence: nextSequence,
            callerUserId: actorUserId,
            responderUserId: nextResponderUserId,
          },
        },
      },
      events: [
        {
          type: 'EnvidoCalled',
          handIndex: state.handIndex,
          callerUserId: actorUserId,
          responderUserId: nextResponderUserId,
          step,
          sequence: nextSequence,
        },
      ],
    };
  }

  return {
    ok: false,
    error: createDomainError(
      'INVALID_PHASE',
      `No se puede cantar Envido en la fase actual (${currentHand.phase}).`,
    ),
  };
}

/** Resuelve `ACCEPT` o `DECLINE` sobre un Envido pendiente en `PENDING_ENVIDO_RESPONSE`. */
export function respondToEnvido(
  state: GameState,
  actorUserId: UserId,
  response: 'ACCEPT' | 'DECLINE',
): CommandResult {
  const { currentHand } = state;
  if (currentHand.phase !== 'PENDING_ENVIDO_RESPONSE') {
    return {
      ok: false,
      error: createDomainError('INVALID_PHASE', 'No hay un Envido pendiente de respuesta.'),
    };
  }

  const pending = currentHand.pendingChallenge;
  if (pending?.kind !== 'ENVIDO') {
    return {
      ok: false,
      error: createDomainError('INVALID_PHASE', 'No hay un desafío de Envido pendiente.'),
    };
  }

  if (pending.responderUserId !== actorUserId) {
    return {
      ok: false,
      error: createDomainError('NOT_YOUR_TURN', 'No sos el destinatario de este canto.'),
    };
  }

  const [p0, p1] = state.participants;
  let beneficiaryUserId: UserId;
  let awardedPoints: number;
  let resolutionEvent: DomainEvent;
  let pointsReason: 'ENVIDO_ACCEPTED' | 'ENVIDO_DECLINED';

  if (response === 'ACCEPT') {
    const hand0 = currentHand.originalHands[p0];
    const hand1 = currentHand.originalHands[p1];
    if (!hand0 || !hand1) {
      return {
        ok: false,
        error: createDomainError('INVALID_PHASE', 'Faltan cartas originales para calcular Envido.'),
      };
    }

    const tantos0 = calculateEnvido(hand0);
    const tantos1 = calculateEnvido(hand1);
    if (tantos0 > tantos1) {
      beneficiaryUserId = p0;
    } else if (tantos1 > tantos0) {
      beneficiaryUserId = p1;
    } else {
      beneficiaryUserId = state.manoUserId;
    }

    awardedPoints = resolveEnvidoAcceptedPoints(state, pending.sequence);
    pointsReason = 'ENVIDO_ACCEPTED';
    resolutionEvent = {
      type: 'EnvidoAccepted',
      handIndex: state.handIndex,
      responderUserId: actorUserId,
      sequence: pending.sequence,
      pointsByUserId: {
        [p0]: tantos0,
        [p1]: tantos1,
      },
      winnerUserId: beneficiaryUserId,
      awardedPoints,
    };
  } else {
    beneficiaryUserId = pending.callerUserId;
    awardedPoints = resolveEnvidoDeclinedPoints(pending.sequence);
    pointsReason = 'ENVIDO_DECLINED';
    resolutionEvent = {
      type: 'EnvidoDeclined',
      handIndex: state.handIndex,
      responderUserId: actorUserId,
      beneficiaryUserId,
      sequence: pending.sequence,
      awardedPoints,
    };
  }

  const award = applyPointsAward(state, beneficiaryUserId, awardedPoints, pointsReason);
  const { pendingChallenge: _clearedPending, ...handWithoutPending } = currentHand;

  if (award.reachedTarget) {
    const { suspendedChallenge: _clearedSuspended, ...handCleared } = handWithoutPending;
    const finishedHand: HandState = {
      ...handCleared,
      envidoResolved: true,
      phase: 'HAND_FINISHED',
    };

    const handFinishedEvent: DomainEvent = {
      type: 'HandFinished',
      handIndex: state.handIndex,
      winnerUserId: beneficiaryUserId,
      pointsAwarded: awardedPoints,
      reason: 'SCORE_REACHED',
    };
    const matchFinishedEvent: DomainEvent = {
      type: 'MatchFinished',
      winnerUserId: beneficiaryUserId,
      scores: award.scores,
      reason: 'SCORE_REACHED',
      ruleSetVersion: state.ruleSetVersion,
    };

    return {
      ok: true,
      nextState: {
        ...state,
        scores: award.scores,
        currentHand: finishedHand,
        status: 'FINISHED',
        winnerUserId: beneficiaryUserId,
        finishReason: 'SCORE_REACHED',
      },
      events: [resolutionEvent, ...award.events, handFinishedEvent, matchFinishedEvent],
    };
  }

  const suspended = handWithoutPending.suspendedChallenge;
  if (suspended) {
    const { suspendedChallenge: _clearedSuspended, ...handWithoutChallenges } = handWithoutPending;
    const trucoResumedEvent: DomainEvent = {
      type: 'TrucoResumed',
      handIndex: state.handIndex,
      callerUserId: suspended.callerUserId,
      responderUserId: suspended.responderUserId,
      proposedLevel: suspended.proposedLevel,
    };

    return {
      ok: true,
      nextState: {
        ...state,
        scores: award.scores,
        currentHand: {
          ...handWithoutChallenges,
          envidoResolved: true,
          phase: 'PENDING_TRUCO_RESPONSE',
          pendingChallenge: suspended,
        },
      },
      events: [resolutionEvent, ...award.events, trucoResumedEvent],
    };
  }

  return {
    ok: true,
    nextState: {
      ...state,
      scores: award.scores,
      currentHand: {
        ...handWithoutPending,
        envidoResolved: true,
        phase: 'AWAITING_ACTION',
      },
    },
    events: [resolutionEvent, ...award.events],
  };
}
