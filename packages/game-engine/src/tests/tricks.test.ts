import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, CommandResult, GameCommand, GameConfig, GameState, UserId } from '../index.js';
import { applyCommand, createDeck, createGame, RULE_SET_VERSION, TARGET_SCORE } from '../index.js';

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

function buildDeckWithHands(
  manoCards: readonly [Card, Card, Card],
  dealerCards: readonly [Card, Card, Card],
): readonly Card[] {
  const chosenIds = new Set([...manoCards, ...dealerCards].map((c) => c.id));
  const rest = createDeck().filter((c) => !chosenIds.has(c.id));

  // buildDealtHand reparte índices 0,2,4 al mano y 1,3,5 al repartidor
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

function createStartedMatch(
  manoCards: readonly [Card, Card, Card],
  dealerCards: readonly [Card, Card, Card],
  firstManoUserId: UserId = 'user-a',
): GameState {
  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId,
  };
  const result = createGame(config, buildDeckWithHands(manoCards, dealerCards));
  if (!result.ok) {
    throw new Error(`Fallo inesperado creando partida de prueba: ${result.error.code}`);
  }
  return deepFreeze(result.state);
}

function assertCardInvariants(state: GameState): void {
  const [p0, p1] = state.participants;
  const orig0 = state.currentHand.originalHands[p0] ?? [];
  const orig1 = state.currentHand.originalHands[p1] ?? [];
  const rem0 = state.currentHand.remainingHands[p0] ?? [];
  const rem1 = state.currentHand.remainingHands[p1] ?? [];

  expect(orig0).toHaveLength(3);
  expect(orig1).toHaveLength(3);

  const plays0 = state.currentHand.tricks.flatMap((t) =>
    t.plays.filter((p) => p.actorUserId === p0).map((p) => p.card),
  );
  const plays1 = state.currentHand.tricks.flatMap((t) =>
    t.plays.filter((p) => p.actorUserId === p1).map((p) => p.card),
  );

  expect(rem0.length + plays0.length).toBe(3);
  expect(rem1.length + plays1.length).toBe(3);

  const allAccountedIds = [...rem0, ...plays0, ...rem1, ...plays1].map((c) => c.id);
  expect(new Set(allAccountedIds).size).toBe(6);
  expect(new Set([...orig0, ...orig1].map((c) => c.id)).size).toBe(6);
}

const DECK_BY_ID = new Map(createDeck().map((c) => [c.id, c]));
function getCard(id: string): Card {
  const found = DECK_BY_ID.get(id);
  if (!found) throw new Error(`Carta no encontrada: ${id}`);
  return found;
}

describe('T006 — Turno de carta (cardTurnUserId), PLAY_CARD y rechazos', () => {
  it('expone la firma exacta de applyCommand esperada en SPEC-001', () => {
    expectTypeOf(applyCommand).parameters.toEqualTypeOf<[GameState, UserId, GameCommand]>();
    expectTypeOf(applyCommand).returns.toEqualTypeOf<CommandResult>();
  });

  it('permite jugar carta al jugador con cardTurnUserId, actualiza mano/baza y alterna el turno', () => {
    const initialState = createStartedMatch(
      [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('1_ESPADAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    assertCardInvariants(initialState);

    // Mano (user-a) juega 4_COPAS en baza 0
    const play1 = applyCommand(initialState, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '4_COPAS',
    });

    expect(play1.ok).toBe(true);
    if (!play1.ok) return;

    assertCardInvariants(play1.nextState);
    expect(play1.nextState.currentHand.cardTurnUserId).toBe('user-b');
    expect(play1.nextState.currentHand.remainingHands['user-a']).toEqual([
      getCard('7_ESPADAS'),
      getCard('12_OROS'),
    ]);
    expect(play1.nextState.currentHand.remainingHands['user-b']).toHaveLength(3);
    expect(play1.nextState.currentHand.tricks).toEqual([
      {
        trickIndex: 0,
        leadUserId: 'user-a',
        plays: [{ actorUserId: 'user-a', card: getCard('4_COPAS') }],
      },
    ]);
    expect(play1.events).toEqual([
      {
        type: 'CardPlayed',
        handIndex: 0,
        trickIndex: 0,
        actorUserId: 'user-a',
        card: getCard('4_COPAS'),
      },
    ]);

    // Pie (user-b) responde con 1_ESPADAS y gana la baza 0 -> user-b sale en baza 1
    const frozenAfter1 = deepFreeze(play1.nextState);
    const play2 = applyCommand(frozenAfter1, 'user-b', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });

    expect(play2.ok).toBe(true);
    if (!play2.ok) return;

    assertCardInvariants(play2.nextState);
    expect(play2.nextState.currentHand.cardTurnUserId).toBe('user-b');
    expect(play2.nextState.currentHand.remainingHands['user-b']).toEqual([
      getCard('5_BASTOS'),
      getCard('6_COPAS'),
    ]);
    expect(play2.nextState.currentHand.tricks[0]).toEqual({
      trickIndex: 0,
      leadUserId: 'user-a',
      plays: [
        { actorUserId: 'user-a', card: getCard('4_COPAS') },
        { actorUserId: 'user-b', card: getCard('1_ESPADAS') },
      ],
      outcome: { kind: 'WINNER', winnerUserId: 'user-b' },
    });
    expect(play2.events).toEqual([
      {
        type: 'CardPlayed',
        handIndex: 0,
        trickIndex: 0,
        actorUserId: 'user-b',
        card: getCard('1_ESPADAS'),
      },
      {
        type: 'TrickFinished',
        handIndex: 0,
        trickIndex: 0,
        outcome: { kind: 'WINNER', winnerUserId: 'user-b' },
      },
    ]);

    // En baza 1 sale el ganador de la baza 0 (user-b)
    const play3 = applyCommand(deepFreeze(play2.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '5_BASTOS',
    });
    expect(play3.ok).toBe(true);
    if (!play3.ok) return;

    assertCardInvariants(play3.nextState);
    expect(play3.nextState.currentHand.cardTurnUserId).toBe('user-a');
    expect(play3.nextState.currentHand.tricks[1]).toEqual({
      trickIndex: 1,
      leadUserId: 'user-b',
      plays: [{ actorUserId: 'user-b', card: getCard('5_BASTOS') }],
    });
    expect(JSON.parse(JSON.stringify(play3))).toEqual(play3);
  });

  it('mantiene el derecho de salida en leadUserId tras una baza parda (DR-06)', () => {
    const initialState = createStartedMatch(
      [getCard('3_ESPADAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('3_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    const p1 = applyCommand(initialState, 'user-a', { type: 'PLAY_CARD', cardId: '3_ESPADAS' });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const p2 = applyCommand(deepFreeze(p1.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '3_OROS',
    });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;

    expect(p2.nextState.currentHand.tricks[0]?.outcome).toEqual({ kind: 'PARDA' });
    expect(p2.nextState.currentHand.cardTurnUserId).toBe('user-a');
  });

  it('rechaza carta ajena, carta ya usada y carta inexistente con INVALID_CARD sin mutar estado (AC-002)', () => {
    const initialState = createStartedMatch(
      [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('1_ESPADAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    // A intenta jugar carta de B
    const opponentCardResult = applyCommand(initialState, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(opponentCardResult.ok).toBe(false);
    if (!opponentCardResult.ok) {
      expect(opponentCardResult.error.code).toBe('INVALID_CARD');
    }

    // A intenta jugar una carta del mazo descartado (no repartida)
    const discardedCardResult = applyCommand(initialState, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_BASTOS',
    });
    expect(discardedCardResult.ok).toBe(false);
    if (!discardedCardResult.ok) {
      expect(discardedCardResult.error.code).toBe('INVALID_CARD');
    }

    // A juega 4_COPAS y B juega 1_ESPADAS -> gana B y vuelve a salir B, pero luego juega A e intenta repetir 4_COPAS
    const r1 = applyCommand(initialState, 'user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = applyCommand(deepFreeze(r1.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    const r3 = applyCommand(deepFreeze(r2.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '5_BASTOS',
    });
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;

    const reusedCardResult = applyCommand(deepFreeze(r3.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '4_COPAS',
    });
    expect(reusedCardResult.ok).toBe(false);
    if (!reusedCardResult.ok) {
      expect(reusedCardResult.error.code).toBe('INVALID_CARD');
    }
    assertCardInvariants(r3.nextState);
  });

  it('rechaza jugar fuera de turno con NOT_YOUR_TURN sin mutar el estado', () => {
    const initialState = createStartedMatch(
      [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('1_ESPADAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    // Pie intenta jugar antes que el mano
    const outOfTurn1 = applyCommand(initialState, 'user-b', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(outOfTurn1.ok).toBe(false);
    if (!outOfTurn1.ok) {
      expect(outOfTurn1.error.code).toBe('NOT_YOUR_TURN');
    }

    // Mano juega 4_COPAS y luego intenta jugar de nuevo inmediatamente
    const r1 = applyCommand(initialState, 'user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const outOfTurn2 = applyCommand(deepFreeze(r1.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '7_ESPADAS',
    });
    expect(outOfTurn2.ok).toBe(false);
    if (!outOfTurn2.ok) {
      expect(outOfTurn2.error.code).toBe('NOT_YOUR_TURN');
    }
  });

  it('rechaza PLAY_CARD fuera de fase AWAITING_ACTION (AC-006), en partida finalizada o por tercero', () => {
    const base = createStartedMatch(
      [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('1_ESPADAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    const pendingEnvidoState: GameState = deepFreeze({
      ...base,
      currentHand: {
        ...base.currentHand,
        phase: 'PENDING_ENVIDO_RESPONSE',
        pendingChallenge: {
          kind: 'ENVIDO',
          sequence: ['ENVIDO'],
          callerUserId: 'user-a',
          responderUserId: 'user-b',
        },
      },
    });

    const wrongPhaseEnvido = applyCommand(pendingEnvidoState, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '4_COPAS',
    });
    expect(wrongPhaseEnvido.ok).toBe(false);
    if (!wrongPhaseEnvido.ok) {
      expect(wrongPhaseEnvido.error.code).toBe('INVALID_PHASE');
    }

    const finishedState: GameState = deepFreeze({
      ...base,
      status: 'FINISHED',
      winnerUserId: 'user-a',
      finishReason: 'SCORE_REACHED',
    });

    const finishedResult = applyCommand(finishedState, 'user-a', {
      type: 'PLAY_CARD',
      cardId: '4_COPAS',
    });
    expect(finishedResult.ok).toBe(false);
    if (!finishedResult.ok) {
      expect(finishedResult.error.code).toBe('MATCH_ALREADY_FINISHED');
    }

    const intruderResult = applyCommand(base, 'intruder', {
      type: 'PLAY_CARD',
      cardId: '4_COPAS',
    });
    expect(intruderResult.ok).toBe(false);
    if (!intruderResult.ok) {
      expect(intruderResult.error.code).toBe('INVALID_PLAYER');
    }
  });

  it('es determinista ante entradas idénticas inmutables (AC-008)', () => {
    const initialState = createStartedMatch(
      [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_OROS')],
      [getCard('1_ESPADAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    const first = applyCommand(initialState, 'user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' });
    const second = applyCommand(initialState, 'user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' });

    expect(first).toEqual(second);
  });
});
