import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, GameCommand, GameConfig, GameState, LegalCommand, UserId } from '../index.js';
import {
  applyCommand,
  createDeck,
  createGame,
  forfeitMatch,
  getLegalCommands,
  RULE_SET_VERSION,
  TARGET_SCORE,
} from '../index.js';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== null && typeof prop === 'object' && !Object.isFrozen(prop)) {
        deepFreeze(prop);
      }
    }
  }
  return value;
}

const DECK_BY_ID = new Map(createDeck().map((c) => [c.id, c]));
function getCard(id: string): Card {
  const found = DECK_BY_ID.get(id);
  if (!found) throw new Error(`Carta no encontrada: ${id}`);
  return found;
}

function buildDeckWithHands(
  manoCards: readonly [Card, Card, Card],
  dealerCards: readonly [Card, Card, Card],
): readonly Card[] {
  const chosenIds = new Set([...manoCards, ...dealerCards].map((c) => c.id));
  const rest = createDeck().filter((c) => !chosenIds.has(c.id));

  return [
    manoCards[0],
    dealerCards[0],
    manoCards[1],
    dealerCards[1],
    manoCards[2],
    dealerCards[2],
    ...rest,
  ];
}

function createMatch(scores?: Readonly<Record<UserId, number>>): GameState {
  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId: 'user-a',
  };
  const created = createGame(
    config,
    buildDeckWithHands(
      [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('1_BASTOS')],
    ),
  );
  if (!created.ok) throw new Error(created.error.code);
  if (!scores) return deepFreeze(created.state);
  return deepFreeze({ ...created.state, scores });
}

function commandKey(cmd: GameCommand): string {
  return cmd.type === 'PLAY_CARD' ? `PLAY_CARD:${cmd.cardId}` : cmd.type;
}

function buildCandidateCommands(state: GameState): readonly GameCommand[] {
  const [p0, p1] = state.participants;
  const dealtCards = [
    ...(state.currentHand.originalHands[p0] ?? []),
    ...(state.currentHand.originalHands[p1] ?? []),
  ];
  const dealtIds = new Set(dealtCards.map((c) => c.id));
  const undealtCard = createDeck().find((c) => !dealtIds.has(c.id));

  const cardCommands: GameCommand[] = [
    ...dealtCards.map((card): GameCommand => ({ type: 'PLAY_CARD', cardId: card.id })),
    ...(undealtCard ? [{ type: 'PLAY_CARD' as const, cardId: undealtCard.id }] : []),
    { type: 'PLAY_CARD', cardId: 'NON_EXISTENT' },
  ];

  return [
    ...cardCommands,
    { type: 'CALL_ENVIDO' },
    { type: 'CALL_REAL_ENVIDO' },
    { type: 'CALL_FALTA_ENVIDO' },
    { type: 'CALL_TRUCO' },
    { type: 'CALL_RETRUCO' },
    { type: 'CALL_VALE_CUATRO' },
    { type: 'ACCEPT' },
    { type: 'DECLINE' },
    { type: 'FOLD_HAND' },
  ];
}

/**
 * Invariante 7 (`SPEC-001`, `FR-012`):
 * Todo comando devuelto por `getLegalCommands` retorna `ok: true` en `applyCommand`,
 * y todo comando fuera de `getLegalCommands` retorna `ok: false`.
 */
function assertStrictConsistency(state: GameState, label: string): void {
  const frozen = deepFreeze(state);
  const candidates = buildCandidateCommands(frozen);

  for (const actor of [...frozen.participants, 'intruder'] as const) {
    const legal = getLegalCommands(frozen, actor);
    expect(JSON.parse(JSON.stringify(legal))).toEqual(legal);

    const legalKeys = legal.map(commandKey);
    expect(new Set(legalKeys).size, `${label} (${actor}): sin duplicados`).toBe(legalKeys.length);

    for (const cmd of legal) {
      const res = applyCommand(frozen, actor, cmd);
      expect(
        res.ok,
        `${label} (${actor}): comando legal ${commandKey(cmd)} debe retornar ok: true`,
      ).toBe(true);
    }

    const legalSet = new Set(legalKeys);
    for (const candidate of candidates) {
      if (legalSet.has(commandKey(candidate))) continue;
      const res = applyCommand(frozen, actor, candidate);
      expect(
        res.ok,
        `${label} (${actor}): comando ilegal ${commandKey(candidate)} debe retornar ok: false`,
      ).toBe(false);
    }
  }
}

function mustApply(state: GameState, actor: UserId, command: GameCommand): GameState {
  const res = applyCommand(deepFreeze(state), actor, command);
  expect(res.ok, `Se esperaba ok: true para ${actor} -> ${commandKey(command)}`).toBe(true);
  if (!res.ok) {
    throw new Error(`${res.error.code}: ${res.error.message}`);
  }
  return res.nextState;
}

describe('T014 — getLegalCommands y consistencia estricta con applyCommand (FR-012)', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(getLegalCommands).parameters.toEqualTypeOf<[GameState, UserId]>();
    expectTypeOf(getLegalCommands).returns.toEqualTypeOf<readonly LegalCommand[]>();
  });

  it('mantiene consistencia estricta en AWAITING_ACTION (inicio, tras 1ra carta, en baza 2 y con Truco/Retruco/Vale4)', () => {
    const start = createMatch();
    assertStrictConsistency(start, 'Inicio de mano');
    expect(getLegalCommands(start, 'user-b')).toEqual([]);
    expect(getLegalCommands(start, 'user-a').map(commandKey)).toEqual([
      'PLAY_CARD:1_ESPADAS',
      'PLAY_CARD:7_ESPADAS',
      'PLAY_CARD:4_COPAS',
      'CALL_ENVIDO',
      'CALL_REAL_ENVIDO',
      'CALL_FALTA_ENVIDO',
      'CALL_TRUCO',
      'FOLD_HAND',
    ]);

    // A juega 1ra carta -> turno de B (puede jugar, cantar Envido, cantar Truco, o irse al mazo)
    const afterA1 = mustApply(start, 'user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' });
    assertStrictConsistency(afterA1, 'Tras 1ra carta de mano');
    expect(getLegalCommands(afterA1, 'user-a')).toEqual([]);
    expect(getLegalCommands(afterA1, 'user-b').map(commandKey)).toEqual([
      'PLAY_CARD:4_OROS',
      'PLAY_CARD:5_BASTOS',
      'PLAY_CARD:1_BASTOS',
      'CALL_ENVIDO',
      'CALL_REAL_ENVIDO',
      'CALL_FALTA_ENVIDO',
      'CALL_TRUCO',
      'FOLD_HAND',
    ]);

    // B juega 1ra carta -> baza 1 (A ganó baza 0): ya no se puede iniciar Envido
    const trick1 = mustApply(afterA1, 'user-b', { type: 'PLAY_CARD', cardId: '4_OROS' });
    assertStrictConsistency(trick1, 'Baza 1 sin Envido disponible');
    expect(getLegalCommands(trick1, 'user-a').map(commandKey)).toEqual([
      'PLAY_CARD:7_ESPADAS',
      'PLAY_CARD:4_COPAS',
      'CALL_TRUCO',
      'FOLD_HAND',
    ]);

    // A canta Truco y B acepta -> B posee «el quiero», A tiene cardTurnUserId (no puede subir Retruco)
    const trucoPending = mustApply(trick1, 'user-a', { type: 'CALL_TRUCO' });
    const trucoAccepted = mustApply(trucoPending, 'user-b', { type: 'ACCEPT' });
    assertStrictConsistency(trucoAccepted, 'Truco aceptado en turno de A (sin el quiero)');
    expect(getLegalCommands(trucoAccepted, 'user-a').some((c) => c.type === 'CALL_RETRUCO')).toBe(
      false,
    );

    // A juega 7_ESPADAS -> turno de B, que sí posee «el quiero» y puede subir a Retruco
    const turnBWithRaise = mustApply(trucoAccepted, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '7_ESPADAS',
    });
    assertStrictConsistency(turnBWithRaise, 'Turno de B con derecho a Retruco');
    expect(getLegalCommands(turnBWithRaise, 'user-b').some((c) => c.type === 'CALL_RETRUCO')).toBe(
      true,
    );

    // B sube a Retruco -> A responde Vale cuatro -> B acepta (nivel 4: sin más subidas)
    const retruco = mustApply(turnBWithRaise, 'user-b', { type: 'CALL_RETRUCO' });
    assertStrictConsistency(retruco, 'Retruco pendiente');
    const vale4 = mustApply(retruco, 'user-a', { type: 'CALL_VALE_CUATRO' });
    assertStrictConsistency(vale4, 'Vale cuatro pendiente');
    const vale4Accepted = mustApply(vale4, 'user-b', { type: 'ACCEPT' });
    assertStrictConsistency(vale4Accepted, 'Vale cuatro aceptado en turno de B');
    expect(getLegalCommands(vale4Accepted, 'user-b').map(commandKey)).toEqual([
      'PLAY_CARD:5_BASTOS',
      'PLAY_CARD:1_BASTOS',
      'FOLD_HAND',
    ]);
  });

  it('mantiene consistencia estricta en todas las escaladas de PENDING_ENVIDO_RESPONSE', () => {
    const start = createMatch();

    const envido1 = mustApply(start, 'user-a', { type: 'CALL_ENVIDO' });
    assertStrictConsistency(envido1, 'Envido simple pendiente');
    expect(getLegalCommands(envido1, 'user-b').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_ENVIDO',
      'CALL_REAL_ENVIDO',
      'CALL_FALTA_ENVIDO',
    ]);

    const envido2 = mustApply(envido1, 'user-b', { type: 'CALL_ENVIDO' });
    assertStrictConsistency(envido2, 'Envido, Envido pendiente');
    expect(getLegalCommands(envido2, 'user-a').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_REAL_ENVIDO',
    ]);

    const envido2Real = mustApply(envido2, 'user-a', { type: 'CALL_REAL_ENVIDO' });
    assertStrictConsistency(envido2Real, 'Envido, Envido, Real Envido pendiente');
    expect(getLegalCommands(envido2Real, 'user-b').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_FALTA_ENVIDO',
    ]);

    const envido2RealFalta = mustApply(envido2Real, 'user-b', { type: 'CALL_FALTA_ENVIDO' });
    assertStrictConsistency(envido2RealFalta, 'Falta Envido final pendiente');
    expect(getLegalCommands(envido2RealFalta, 'user-a').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
    ]);

    const realDirect = mustApply(start, 'user-a', { type: 'CALL_REAL_ENVIDO' });
    assertStrictConsistency(realDirect, 'Real Envido directo pendiente');
    expect(getLegalCommands(realDirect, 'user-b').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_FALTA_ENVIDO',
    ]);
  });

  it('mantiene consistencia estricta con «Envido está primero» (suspensión y reanudación de Truco)', () => {
    const start = createMatch();

    // Truco pendiente en 1ra baza: B puede aceptar, rechazar, subir Retruco o anteponer Envido
    const trucoPending = mustApply(start, 'user-a', { type: 'CALL_TRUCO' });
    assertStrictConsistency(trucoPending, 'Truco pendiente en 1ra baza');
    expect(getLegalCommands(trucoPending, 'user-b').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_RETRUCO',
      'CALL_ENVIDO',
      'CALL_REAL_ENVIDO',
      'CALL_FALTA_ENVIDO',
    ]);

    // B antepone Envido -> Truco suspendido
    const envidoFirst = mustApply(trucoPending, 'user-b', { type: 'CALL_ENVIDO' });
    assertStrictConsistency(envidoFirst, 'Envido pendiente con Truco suspendido');

    // A rechaza Envido -> se retoma Truco con B, ya sin opciones de Envido
    const envidoDeclined = mustApply(envidoFirst, 'user-a', { type: 'DECLINE' });
    assertStrictConsistency(envidoDeclined, 'Truco retomado tras Envido resuelto');
    expect(getLegalCommands(envidoDeclined, 'user-b').map(commandKey)).toEqual([
      'ACCEPT',
      'DECLINE',
      'CALL_RETRUCO',
    ]);
  });

  it('retorna lista vacía en HAND_FINISHED, FINISHED y ABANDONED con consistencia estricta', () => {
    const start = createMatch();
    const handFinished = mustApply(start, 'user-a', { type: 'FOLD_HAND' });
    assertStrictConsistency(handFinished, 'Mano finalizada (HAND_FINISHED)');
    expect(getLegalCommands(handFinished, 'user-a')).toEqual([]);
    expect(getLegalCommands(handFinished, 'user-b')).toEqual([]);

    const at14 = createMatch({ 'user-a': 14, 'user-b': 10 });
    const scoreReached = mustApply(at14, 'user-a', { type: 'CALL_TRUCO' });
    const declinedTo15 = mustApply(scoreReached, 'user-b', { type: 'DECLINE' });
    expect(declinedTo15.status).toBe('FINISHED');
    assertStrictConsistency(declinedTo15, 'Partida finalizada (FINISHED)');

    const forfeited = forfeitMatch(deepFreeze(start), 'user-a');
    expect(forfeited.ok).toBe(true);
    if (!forfeited.ok) return;
    assertStrictConsistency(forfeited.nextState, 'Partida abandonada (ABANDONED)');
  });
});
