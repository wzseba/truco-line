import type { DomainError } from './errors.js';
import type { DomainEvent } from './events.js';
import type { GameState } from './game-state.js';

/** Resultado discriminado de una transición o comando sobre una partida existente. */
export type CommandResult =
  | {
      readonly ok: true;
      readonly nextState: GameState;
      readonly events: readonly DomainEvent[];
    }
  | {
      readonly ok: false;
      readonly error: DomainError;
    };

/** Resultado discriminado de la creación inicial de una partida. */
export type CreateGameResult =
  | {
      readonly ok: true;
      readonly state: GameState;
      readonly events: readonly DomainEvent[];
    }
  | {
      readonly ok: false;
      readonly error: DomainError;
    };
