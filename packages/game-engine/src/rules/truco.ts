import { createDomainError } from '../state/errors.js';
import type { DomainEvent } from '../state/events.js';
import type { GameState, HandState, UserId } from '../state/game-state.js';
import type { CommandResult } from '../state/results.js';
import { finishHandWithAward } from './scoring.js';
import { getOpponentUserId } from './tricks.js';

export type TrucoCallCommandType = 'CALL_TRUCO' | 'CALL_RETRUCO' | 'CALL_VALE_CUATRO';

const COMMAND_TO_LEVEL: Readonly<Record<TrucoCallCommandType, 2 | 3 | 4>> = {
  CALL_TRUCO: 2,
  CALL_RETRUCO: 3,
  CALL_VALE_CUATRO: 4,
};

const LEVEL_TO_COMMAND: Readonly<Record<2 | 3 | 4, TrucoCallCommandType>> = {
  2: 'CALL_TRUCO',
  3: 'CALL_RETRUCO',
  4: 'CALL_VALE_CUATRO',
};

/** Retorna el comando de Truco habilitado para `actorUserId` en `AWAITING_ACTION`, si existe. */
export function getAvailableTrucoCommandInAwaiting(
  hand: HandState,
  actorUserId: UserId,
): TrucoCallCommandType | undefined {
  if (hand.phase !== 'AWAITING_ACTION' || hand.cardTurnUserId !== actorUserId) {
    return undefined;
  }
  if (hand.trucoLevel >= 4) {
    return undefined;
  }
  if (hand.trucoLevel > 1 && hand.trucoRaiseOwnerUserId !== actorUserId) {
    return undefined;
  }
  return LEVEL_TO_COMMAND[(hand.trucoLevel + 1) as 2 | 3 | 4];
}

/** Retorna la subida directa de Truco disponible frente a `proposedLevel`, si existe. */
export function getAvailableTrucoEscalationCommand(
  proposedLevel: 2 | 3 | 4,
): TrucoCallCommandType | undefined {
  if (proposedLevel >= 4) {
    return undefined;
  }
  return LEVEL_TO_COMMAND[(proposedLevel + 1) as 3 | 4];
}

/**
 * Ejecuta `CALL_TRUCO`, `CALL_RETRUCO` o `CALL_VALE_CUATRO`:
 * - En `AWAITING_ACTION`: inicia Truco (nivel 2) o eleva un Truco aceptado si el actor posee «el quiero» (`trucoRaiseOwnerUserId`) y tiene `cardTurnUserId`.
 * - En `PENDING_TRUCO_RESPONSE`: permite al destinatario elevar en respuesta directa (`2 -> 3` o `3 -> 4`), aceptando implícitamente el nivel previo.
 */
export function callTruco(
  state: GameState,
  actorUserId: UserId,
  commandType: TrucoCallCommandType,
): CommandResult {
  const { currentHand } = state;
  const requestedLevel = COMMAND_TO_LEVEL[commandType];

  if (currentHand.phase === 'AWAITING_ACTION') {
    if (currentHand.cardTurnUserId !== actorUserId) {
      return {
        ok: false,
        error: createDomainError('NOT_YOUR_TURN', 'No es tu turno para cantar Truco.'),
      };
    }

    if (currentHand.trucoLevel >= 4) {
      return {
        ok: false,
        error: createDomainError('ILLEGAL_ACTION', 'El Vale cuatro ya está en juego.'),
      };
    }

    const expectedNextLevel = (currentHand.trucoLevel + 1) as 2 | 3 | 4;
    if (requestedLevel !== expectedNextLevel) {
      return {
        ok: false,
        error: createDomainError(
          'ILLEGAL_ACTION',
          `Desde nivel ${currentHand.trucoLevel} solo se puede cantar nivel ${expectedNextLevel}.`,
        ),
      };
    }

    if (currentHand.trucoLevel > 1 && currentHand.trucoRaiseOwnerUserId !== actorUserId) {
      return {
        ok: false,
        error: createDomainError(
          'ILLEGAL_ACTION',
          'Solo quien aceptó el canto anterior («el quiero») puede elevarlo.',
        ),
      };
    }

    const responderUserId = getOpponentUserId(state.participants, actorUserId);

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...currentHand,
          phase: 'PENDING_TRUCO_RESPONSE',
          pendingChallenge: {
            kind: 'TRUCO',
            proposedLevel: requestedLevel,
            callerUserId: actorUserId,
            responderUserId,
          },
        },
      },
      events: [
        {
          type: 'TrucoCalled',
          handIndex: state.handIndex,
          callerUserId: actorUserId,
          responderUserId,
          proposedLevel: requestedLevel,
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
          'No podés re-subir o responder un canto pendiente propio.',
        ),
      };
    }

    if (pending.proposedLevel >= 4) {
      return {
        ok: false,
        error: createDomainError('ILLEGAL_ACTION', 'No existe un nivel superior a Vale cuatro.'),
      };
    }

    const expectedEscalation = (pending.proposedLevel + 1) as 3 | 4;
    if (requestedLevel !== expectedEscalation) {
      return {
        ok: false,
        error: createDomainError(
          'ILLEGAL_ACTION',
          `En respuesta directa a nivel ${pending.proposedLevel} solo se puede subir a nivel ${expectedEscalation}.`,
        ),
      };
    }

    const nextResponderUserId = pending.callerUserId;
    const acceptedPreviousLevel = pending.proposedLevel;

    const events: readonly DomainEvent[] = [
      {
        type: 'TrucoAccepted',
        handIndex: state.handIndex,
        responderUserId: actorUserId,
        acceptedLevel: acceptedPreviousLevel,
        trucoRaiseOwnerUserId: actorUserId,
      },
      {
        type: 'TrucoCalled',
        handIndex: state.handIndex,
        callerUserId: actorUserId,
        responderUserId: nextResponderUserId,
        proposedLevel: requestedLevel,
      },
    ];

    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...currentHand,
          trucoLevel: acceptedPreviousLevel,
          trucoRaiseOwnerUserId: actorUserId,
          pendingChallenge: {
            kind: 'TRUCO',
            proposedLevel: requestedLevel,
            callerUserId: actorUserId,
            responderUserId: nextResponderUserId,
          },
        },
      },
      events,
    };
  }

  return {
    ok: false,
    error: createDomainError(
      'INVALID_PHASE',
      `No se puede cantar Truco en la fase actual (${currentHand.phase}).`,
    ),
  };
}

/** Resuelve `ACCEPT` o `DECLINE` sobre un desafío pendiente de Truco/Retruco/Vale cuatro. */
export function respondToTruco(
  state: GameState,
  actorUserId: UserId,
  response: 'ACCEPT' | 'DECLINE',
): CommandResult {
  const { currentHand } = state;

  if (currentHand.phase !== 'PENDING_TRUCO_RESPONSE') {
    return {
      ok: false,
      error: createDomainError('INVALID_PHASE', 'No hay un Truco pendiente de respuesta.'),
    };
  }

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
      error: createDomainError('NOT_YOUR_TURN', 'No sos el destinatario de este canto.'),
    };
  }

  const { pendingChallenge: _clearedPending, ...handWithoutPending } = currentHand;

  if (response === 'ACCEPT') {
    return {
      ok: true,
      nextState: {
        ...state,
        currentHand: {
          ...handWithoutPending,
          phase: 'AWAITING_ACTION',
          trucoLevel: pending.proposedLevel,
          trucoRaiseOwnerUserId: actorUserId,
        },
      },
      events: [
        {
          type: 'TrucoAccepted',
          handIndex: state.handIndex,
          responderUserId: actorUserId,
          acceptedLevel: pending.proposedLevel,
          trucoRaiseOwnerUserId: actorUserId,
        },
      ],
    };
  }

  // DECLINE: adjudica (proposedLevel - 1) al emisor del canto y finaliza la mano
  const awardedPoints = pending.proposedLevel - 1;
  const beneficiaryUserId = pending.callerUserId;
  const trucoDeclinedEvent: DomainEvent = {
    type: 'TrucoDeclined',
    handIndex: state.handIndex,
    responderUserId: actorUserId,
    beneficiaryUserId,
    declinedLevel: pending.proposedLevel,
    awardedPoints,
  };

  const { nextState, events } = finishHandWithAward({
    state,
    updatedHand: handWithoutPending,
    winnerUserId: beneficiaryUserId,
    points: awardedPoints,
    pointsReason: 'TRUCO_DECLINED',
    handFinishReason: 'TRUCO_DECLINED',
    precedingEvents: [trucoDeclinedEvent],
  });

  return {
    ok: true,
    nextState,
    events,
  };
}
