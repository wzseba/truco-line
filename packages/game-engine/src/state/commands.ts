/** Comandos invocables por un participante durante una partida. */
export type GameCommand =
  | { readonly type: 'PLAY_CARD'; readonly cardId: string }
  | { readonly type: 'CALL_ENVIDO' | 'CALL_REAL_ENVIDO' | 'CALL_FALTA_ENVIDO' }
  | { readonly type: 'CALL_TRUCO' | 'CALL_RETRUCO' | 'CALL_VALE_CUATRO' }
  | { readonly type: 'ACCEPT' | 'DECLINE' }
  | { readonly type: 'FOLD_HAND' };

/** Comando habilitado para un actor en el estado actual. */
export type LegalCommand = GameCommand;
