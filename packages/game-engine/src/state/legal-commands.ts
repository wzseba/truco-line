import {
  canInitiateEnvido,
  envidoStepToCommandType,
  getAllowedNextEnvidoSteps,
  INITIAL_ENVIDO_STEPS,
} from '../rules/envido.js';
import {
  getAvailableTrucoCommandInAwaiting,
  getAvailableTrucoEscalationCommand,
} from '../rules/truco.js';
import type { LegalCommand } from './commands.js';
import type { GameState, UserId } from './game-state.js';

/**
 * Deriva la lista determinista y sin duplicados de comandos legales para `actorUserId`
 * en el estado actual, garantizando consistencia estricta con `applyCommand` (`FR-012`).
 */
export function getLegalCommands(state: GameState, actorUserId: UserId): readonly LegalCommand[] {
  if (state.status !== 'ACTIVE' || !state.participants.includes(actorUserId)) {
    return [];
  }

  const { currentHand } = state;

  switch (currentHand.phase) {
    case 'HAND_FINISHED':
      return [];

    case 'AWAITING_ACTION': {
      if (currentHand.cardTurnUserId !== actorUserId) {
        return [];
      }

      const lastTrick = currentHand.tricks[currentHand.tricks.length - 1];
      if (currentHand.tricks.length >= 3 && lastTrick?.outcome !== undefined) {
        return [];
      }

      const commands: LegalCommand[] = [];
      const remainingCards = currentHand.remainingHands[actorUserId] ?? [];
      for (const card of remainingCards) {
        commands.push({ type: 'PLAY_CARD', cardId: card.id });
      }

      if (canInitiateEnvido(currentHand, actorUserId)) {
        for (const step of INITIAL_ENVIDO_STEPS) {
          commands.push({ type: envidoStepToCommandType(step) });
        }
      }

      const trucoCommand = getAvailableTrucoCommandInAwaiting(currentHand, actorUserId);
      if (trucoCommand) {
        commands.push({ type: trucoCommand });
      }

      if (
        currentHand.pendingChallenge === undefined &&
        currentHand.suspendedChallenge === undefined
      ) {
        commands.push({ type: 'FOLD_HAND' });
      }

      return commands;
    }

    case 'PENDING_ENVIDO_RESPONSE': {
      const pending = currentHand.pendingChallenge;
      if (pending?.kind !== 'ENVIDO' || pending.responderUserId !== actorUserId) {
        return [];
      }

      const commands: LegalCommand[] = [{ type: 'ACCEPT' }, { type: 'DECLINE' }];
      for (const step of getAllowedNextEnvidoSteps(pending.sequence)) {
        commands.push({ type: envidoStepToCommandType(step) });
      }
      return commands;
    }

    case 'PENDING_TRUCO_RESPONSE': {
      const pending = currentHand.pendingChallenge;
      if (pending?.kind !== 'TRUCO' || pending.responderUserId !== actorUserId) {
        return [];
      }

      const commands: LegalCommand[] = [{ type: 'ACCEPT' }, { type: 'DECLINE' }];
      const escalation = getAvailableTrucoEscalationCommand(pending.proposedLevel);
      if (escalation) {
        commands.push({ type: escalation });
      }

      if (canInitiateEnvido(currentHand, actorUserId)) {
        for (const step of INITIAL_ENVIDO_STEPS) {
          commands.push({ type: envidoStepToCommandType(step) });
        }
      }

      return commands;
    }
  }
}
