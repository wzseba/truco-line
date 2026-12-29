import { callEnvido, respondToEnvido } from '../rules/envido.js';
import { foldHand, getOpponentUserId, playCard } from '../rules/tricks.js';
import { callTruco, respondToTruco } from '../rules/truco.js';
import type { GameCommand } from './commands.js';
import { createDomainError } from './errors.js';
import type { GameState, HandState, UserId } from './game-state.js';
import type { CommandResult } from './results.js';

/**
 * Reductor principal puro del motor: valida estado de partida, pertenencia del actor
 * y delega la transición al módulo correspondiente sin mutar el estado de entrada.
 */
export function applyCommand(
  state: GameState,
  actorUserId: UserId,
  command: GameCommand,
): CommandResult {
  if (state.status !== 'ACTIVE') {
    return {
      ok: false,
      error: createDomainError(
        'MATCH_ALREADY_FINISHED',
        'La partida ya finalizó y no admite nuevos comandos.',
      ),
    };
  }

  if (typeof actorUserId !== 'string' || !state.participants.includes(actorUserId)) {
    return {
      ok: false,
      error: createDomainError('INVALID_PLAYER', 'El actor indicado no participa en esta partida.'),
    };
  }

  if (command === null || typeof command !== 'object') {
    return {
      ok: false,
      error: createDomainError('ILLEGAL_ACTION', 'El comando recibido es inválido.'),
    };
  }

  switch (command.type) {
    case 'PLAY_CARD':
      return playCard(state, actorUserId, command.cardId);
    case 'CALL_ENVIDO':
    case 'CALL_REAL_ENVIDO':
    case 'CALL_FALTA_ENVIDO':
      return callEnvido(state, actorUserId, command.type);
    case 'CALL_TRUCO':
    case 'CALL_RETRUCO':
    case 'CALL_VALE_CUATRO':
      return callTruco(state, actorUserId, command.type);
    case 'ACCEPT':
    case 'DECLINE':
      if (state.currentHand.phase === 'PENDING_ENVIDO_RESPONSE') {
        return respondToEnvido(state, actorUserId, command.type);
      }
      if (state.currentHand.phase === 'PENDING_TRUCO_RESPONSE') {
        return respondToTruco(state, actorUserId, command.type);
      }
      return {
        ok: false,
        error: createDomainError(
          'INVALID_PHASE',
          `No hay un desafío pendiente para responder '${command.type}' en la fase actual (${state.currentHand.phase}).`,
        ),
      };
    case 'FOLD_HAND':
      return foldHand(state, actorUserId);
    default:
      return {
        ok: false,
        error: createDomainError('ILLEGAL_ACTION', 'El tipo de comando recibido es inválido.'),
      };
  }
}

/**
 * Operación exclusiva de servidor (DR-05): ante vencimiento del plazo de desconexión/gracia,
 * finaliza la partida en estado `ABANDONED`, adjudica victoria al rival y emite `MatchFinished` único.
 */
export function forfeitMatch(state: GameState, forfeitingUserId: UserId): CommandResult {
  if (state.status !== 'ACTIVE') {
    return {
      ok: false,
      error: createDomainError(
        'MATCH_ALREADY_FINISHED',
        'La partida ya finalizó y no puede abandonarse nuevamente.',
      ),
    };
  }

  if (typeof forfeitingUserId !== 'string' || !state.participants.includes(forfeitingUserId)) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_PLAYER',
        'El jugador indicado para el abandono no participa en esta partida.',
      ),
    };
  }

  const winnerUserId = getOpponentUserId(state.participants, forfeitingUserId);
  const {
    pendingChallenge: _clearedPending,
    suspendedChallenge: _clearedSuspended,
    ...handWithoutChallenges
  } = state.currentHand;

  const finishedHand: HandState = {
    ...handWithoutChallenges,
    phase: 'HAND_FINISHED',
  };

  return {
    ok: true,
    nextState: {
      ...state,
      currentHand: finishedHand,
      status: 'ABANDONED',
      winnerUserId,
      finishReason: 'ABANDONED',
    },
    events: [
      {
        type: 'MatchFinished',
        winnerUserId,
        scores: { ...state.scores },
        reason: 'ABANDONED',
        ruleSetVersion: state.ruleSetVersion,
      },
    ],
  };
}
