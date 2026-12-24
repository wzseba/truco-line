/**
 * Paquete puro del motor de Truco Argentino (`@truco-online/game-engine`).
 */
export const GAME_ENGINE_PACKAGE = '@truco-online/game-engine' as const;
export const GAME_ENGINE_VERSION = '0.1.0' as const;

export {
  createDeck,
  type DeckValidationResult,
  validateDeck,
} from './cards/deck.js';
export { calculateEnvido } from './cards/envido-value.js';
export {
  type CardComparisonResult,
  compareCard,
} from './cards/ranking.js';
export {
  CARD_RANKS,
  type Card,
  type CardRank,
  SUITS,
  type Suit,
} from './cards/types.js';
export {
  type PlayerGameView,
  type PublicPendingChallenge,
  type PublicPlayedCard,
  type PublicSuspendedTrucoChallenge,
  type PublicTrickView,
  projectPlayerView,
  type Seat,
} from './projection/player-view.js';
export { createGame, dealNextHand } from './rules/deal.js';
export type { GameCommand, LegalCommand } from './state/commands.js';
export {
  createDomainError,
  DOMAIN_ERROR_CODES,
  type DomainError,
  type DomainErrorCode,
} from './state/errors.js';
export type {
  DomainEvent,
  HandFinishReason,
  PointsAwardReason,
} from './state/events.js';
export {
  type EnvidoStep,
  type GameConfig,
  type GameState,
  type HandPhase,
  type HandState,
  type MatchFinishReason,
  type MatchStatus,
  type PendingChallenge,
  RULE_SET_VERSION,
  type RuleSetVersion,
  type SuspendedTrucoChallenge,
  TARGET_SCORE,
  type TrickOutcome,
  type TrickPlay,
  type TrickState,
  type TrucoLevel,
  type UserId,
} from './state/game-state.js';
export { getLegalCommands } from './state/legal-commands.js';
export type { CommandResult, CreateGameResult } from './state/results.js';
export { applyCommand, forfeitMatch } from './state/transitions.js';
