import type { DomainEvent, HandFinishReason, PointsAwardReason } from '../state/events.js';
import type { GameState, HandState, UserId } from '../state/game-state.js';

export type AwardPointsOutcome = {
  readonly scores: Readonly<Record<UserId, number>>;
  readonly reachedTarget: boolean;
  readonly events: readonly DomainEvent[];
  readonly winnerUserId?: UserId;
};

/**
 * Suma puntos al marcador de `beneficiaryUserId`, emite `PointsAwarded`
 * y determina si la partida alcanzó `targetScore` (DR-03).
 */
export function applyPointsAward(
  state: GameState,
  beneficiaryUserId: UserId,
  points: number,
  reason: PointsAwardReason,
): AwardPointsOutcome {
  const previousScore = state.scores[beneficiaryUserId] ?? 0;
  const nextScore = previousScore + points;
  const nextScores: Readonly<Record<UserId, number>> = {
    ...state.scores,
    [beneficiaryUserId]: nextScore,
  };

  const pointsAwardedEvent: DomainEvent = {
    type: 'PointsAwarded',
    handIndex: state.handIndex,
    beneficiaryUserId,
    points,
    reason,
    scoresAfter: nextScores,
  };

  if (nextScore >= state.targetScore) {
    return {
      scores: nextScores,
      reachedTarget: true,
      winnerUserId: beneficiaryUserId,
      events: [pointsAwardedEvent],
    };
  }

  return {
    scores: nextScores,
    reachedTarget: false,
    events: [pointsAwardedEvent],
  };
}

/**
 * Cierra la mano actual adjudicando puntos al ganador de la mano y finalizando
 * la partida inmediatamente si se alcanza `targetScore`.
 */
export function finishHandWithAward(params: {
  readonly state: GameState;
  readonly updatedHand: HandState;
  readonly winnerUserId: UserId;
  readonly points: number;
  readonly pointsReason: PointsAwardReason;
  readonly handFinishReason: HandFinishReason;
  readonly precedingEvents: readonly DomainEvent[];
}): { readonly nextState: GameState; readonly events: readonly DomainEvent[] } {
  const {
    state,
    updatedHand,
    winnerUserId,
    points,
    pointsReason,
    handFinishReason,
    precedingEvents,
  } = params;

  const award = applyPointsAward(state, winnerUserId, points, pointsReason);
  const finishedHand: HandState = {
    ...updatedHand,
    phase: 'HAND_FINISHED',
  };

  const handFinishedEvent: DomainEvent = {
    type: 'HandFinished',
    handIndex: state.handIndex,
    winnerUserId,
    pointsAwarded: points,
    reason: handFinishReason,
  };

  if (award.reachedTarget) {
    const matchFinishedEvent: DomainEvent = {
      type: 'MatchFinished',
      winnerUserId,
      scores: award.scores,
      reason: 'SCORE_REACHED',
      ruleSetVersion: state.ruleSetVersion,
    };

    return {
      nextState: {
        ...state,
        scores: award.scores,
        currentHand: finishedHand,
        status: 'FINISHED',
        winnerUserId,
        finishReason: 'SCORE_REACHED',
      },
      events: [...precedingEvents, ...award.events, handFinishedEvent, matchFinishedEvent],
    };
  }

  return {
    nextState: {
      ...state,
      scores: award.scores,
      currentHand: finishedHand,
    },
    events: [...precedingEvents, ...award.events, handFinishedEvent],
  };
}
