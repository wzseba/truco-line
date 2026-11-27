import type { Card } from '../cards/types.js';
import type {
  EnvidoStep,
  MatchFinishReason,
  RuleSetVersion,
  TARGET_SCORE,
  TrickOutcome,
  TrucoLevel,
  UserId,
} from './game-state.js';

/** Motivo de una adjudicación de puntos en el marcador. */
export type PointsAwardReason =
  | 'ENVIDO_ACCEPTED'
  | 'ENVIDO_DECLINED'
  | 'TRUCO_DECLINED'
  | 'HAND_WON'
  | 'HAND_FOLDED';

/** Motivo de cierre de una mano. */
export type HandFinishReason = 'TRICKS_WON' | 'TRUCO_DECLINED' | 'HAND_FOLDED' | 'SCORE_REACHED';

/** Eventos de dominio emitidos por el motor (en pasado, inmutables y JSON-serializables). */
export type DomainEvent =
  | {
      readonly type: 'MatchStarted';
      readonly ruleSetVersion: RuleSetVersion;
      readonly targetScore: typeof TARGET_SCORE;
      readonly participants: readonly [UserId, UserId];
      readonly firstManoUserId: UserId;
    }
  | {
      readonly type: 'HandDealt';
      readonly handIndex: number;
      readonly manoUserId: UserId;
      readonly dealerUserId: UserId;
      readonly dealtHands: Readonly<Record<UserId, readonly [Card, Card, Card]>>;
    }
  | {
      readonly type: 'CardPlayed';
      readonly handIndex: number;
      readonly trickIndex: 0 | 1 | 2;
      readonly actorUserId: UserId;
      readonly card: Card;
    }
  | {
      readonly type: 'TrickFinished';
      readonly handIndex: number;
      readonly trickIndex: 0 | 1 | 2;
      readonly outcome: TrickOutcome;
    }
  | {
      readonly type: 'EnvidoCalled';
      readonly handIndex: number;
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
      readonly step: EnvidoStep;
      readonly sequence: readonly EnvidoStep[];
      readonly suspendedTrucoLevel?: 2 | 3 | 4;
    }
  | {
      readonly type: 'EnvidoAccepted';
      readonly handIndex: number;
      readonly responderUserId: UserId;
      readonly sequence: readonly EnvidoStep[];
      readonly pointsByUserId: Readonly<Record<UserId, number>>;
      readonly winnerUserId: UserId;
      readonly awardedPoints: number;
    }
  | {
      readonly type: 'EnvidoDeclined';
      readonly handIndex: number;
      readonly responderUserId: UserId;
      readonly beneficiaryUserId: UserId;
      readonly sequence: readonly EnvidoStep[];
      readonly awardedPoints: number;
    }
  | {
      readonly type: 'TrucoCalled';
      readonly handIndex: number;
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
      readonly proposedLevel: 2 | 3 | 4;
    }
  | {
      readonly type: 'TrucoAccepted';
      readonly handIndex: number;
      readonly responderUserId: UserId;
      readonly acceptedLevel: 2 | 3 | 4;
      readonly trucoRaiseOwnerUserId: UserId;
    }
  | {
      readonly type: 'TrucoDeclined';
      readonly handIndex: number;
      readonly responderUserId: UserId;
      readonly beneficiaryUserId: UserId;
      readonly declinedLevel: 2 | 3 | 4;
      readonly awardedPoints: number;
    }
  | {
      readonly type: 'TrucoResumed';
      readonly handIndex: number;
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
      readonly proposedLevel: 2 | 3 | 4;
    }
  | {
      readonly type: 'HandFolded';
      readonly handIndex: number;
      readonly actorUserId: UserId;
      readonly beneficiaryUserId: UserId;
      readonly trucoLevel: TrucoLevel;
    }
  | {
      readonly type: 'PointsAwarded';
      readonly handIndex: number;
      readonly beneficiaryUserId: UserId;
      readonly points: number;
      readonly reason: PointsAwardReason;
      readonly scoresAfter: Readonly<Record<UserId, number>>;
    }
  | {
      readonly type: 'HandFinished';
      readonly handIndex: number;
      readonly winnerUserId: UserId;
      readonly pointsAwarded: number;
      readonly reason: HandFinishReason;
    }
  | {
      readonly type: 'MatchFinished';
      readonly winnerUserId: UserId;
      readonly scores: Readonly<Record<UserId, number>>;
      readonly reason: MatchFinishReason;
      readonly ruleSetVersion: RuleSetVersion;
    };
