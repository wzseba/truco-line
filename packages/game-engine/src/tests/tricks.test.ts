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

type TrickStep = {
  readonly actorUserId: UserId;
  readonly cardId: string;
};

function playSequence(
  initialState: GameState,
  steps: readonly TrickStep[],
): {
  readonly state: GameState;
  readonly allEvents: readonly import('../index.js').DomainEvent[];
} {
  let current = initialState;
  const allEvents: import('../index.js').DomainEvent[] = [];

  for (const step of steps) {
    const res = applyCommand(deepFreeze(current), step.actorUserId, {
      type: 'PLAY_CARD',
      cardId: step.cardId,
    });
    expect(res.ok, `Jugada ${step.actorUserId}:${step.cardId} debía ser válida`).toBe(true);
    if (!res.ok) {
      throw new Error(`Fallo en secuencia: ${res.error.code} - ${res.error.message}`);
    }
    current = res.nextState;
    allEvents.push(...res.events);
  }

  return { state: current, allEvents };
}

describe('T007 — Resolución de bazas, pardas (DR-06), finalización anticipada y adjudicación', () => {
  it.each<{
    readonly pattern: string;
    readonly firstManoUserId: UserId;
    readonly manoCards: readonly [Card, Card, Card];
    readonly dealerCards: readonly [Card, Card, Card];
    readonly steps: readonly TrickStep[];
    readonly expectedWinnerUserId: UserId;
    readonly expectedTricksCount: 2 | 3;
    readonly expectedRemainingPerPlayer: 0 | 1;
  }>([
    {
      pattern: 'PPP (triple parda con user-a mano)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('3_ESPADAS'), getCard('2_ESPADAS'), getCard('12_ESPADAS')],
      dealerCards: [getCard('3_BASTOS'), getCard('2_BASTOS'), getCard('12_BASTOS')],
      steps: [
        { actorUserId: 'user-a', cardId: '3_ESPADAS' },
        { actorUserId: 'user-b', cardId: '3_BASTOS' },
        { actorUserId: 'user-a', cardId: '2_ESPADAS' },
        { actorUserId: 'user-b', cardId: '2_BASTOS' },
        { actorUserId: 'user-a', cardId: '12_ESPADAS' },
        { actorUserId: 'user-b', cardId: '12_BASTOS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 3,
      expectedRemainingPerPlayer: 0,
    },
    {
      pattern: 'PPP (triple parda con user-b mano)',
      firstManoUserId: 'user-b',
      manoCards: [getCard('3_OROS'), getCard('2_OROS'), getCard('12_OROS')],
      dealerCards: [getCard('3_COPAS'), getCard('2_COPAS'), getCard('12_COPAS')],
      steps: [
        { actorUserId: 'user-b', cardId: '3_OROS' },
        { actorUserId: 'user-a', cardId: '3_COPAS' },
        { actorUserId: 'user-b', cardId: '2_OROS' },
        { actorUserId: 'user-a', cardId: '2_COPAS' },
        { actorUserId: 'user-b', cardId: '12_OROS' },
        { actorUserId: 'user-a', cardId: '12_COPAS' },
      ],
      expectedWinnerUserId: 'user-b',
      expectedTricksCount: 3,
      expectedRemainingPerPlayer: 0,
    },
    {
      pattern: 'P-A (1ra parda, 2da gana mano -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('3_ESPADAS'), getCard('1_ESPADAS'), getCard('4_ESPADAS')],
      dealerCards: [getCard('3_OROS'), getCard('4_OROS'), getCard('1_BASTOS')],
      steps: [
        { actorUserId: 'user-a', cardId: '3_ESPADAS' },
        { actorUserId: 'user-b', cardId: '3_OROS' },
        { actorUserId: 'user-a', cardId: '1_ESPADAS' },
        { actorUserId: 'user-b', cardId: '4_OROS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
    {
      pattern: 'P-B (1ra parda, 2da gana pie -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('3_ESPADAS'), getCard('4_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('3_OROS'), getCard('1_BASTOS'), getCard('4_OROS')],
      steps: [
        { actorUserId: 'user-a', cardId: '3_ESPADAS' },
        { actorUserId: 'user-b', cardId: '3_OROS' },
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '1_BASTOS' },
      ],
      expectedWinnerUserId: 'user-b',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
    {
      pattern: 'A-P (1ra gana mano, 2da parda -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('1_ESPADAS'), getCard('2_ESPADAS'), getCard('4_ESPADAS')],
      dealerCards: [getCard('4_COPAS'), getCard('2_OROS'), getCard('1_BASTOS')],
      steps: [
        { actorUserId: 'user-a', cardId: '1_ESPADAS' },
        { actorUserId: 'user-b', cardId: '4_COPAS' },
        { actorUserId: 'user-a', cardId: '2_ESPADAS' },
        { actorUserId: 'user-b', cardId: '2_OROS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
    {
      pattern: 'B-P (1ra gana pie, 2da parda -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('4_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('1_BASTOS'), getCard('2_OROS'), getCard('4_COPAS')],
      steps: [
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '1_BASTOS' },
        { actorUserId: 'user-b', cardId: '2_OROS' },
        { actorUserId: 'user-a', cardId: '2_ESPADAS' },
      ],
      expectedWinnerUserId: 'user-b',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
    {
      pattern: 'A-B-P (ganadores distintos y 3ra parda -> gana quien ganó la 1ra)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('1_ESPADAS'), getCard('4_ESPADAS'), getCard('12_ESPADAS')],
      dealerCards: [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('12_COPAS')],
      steps: [
        { actorUserId: 'user-a', cardId: '1_ESPADAS' },
        { actorUserId: 'user-b', cardId: '4_COPAS' },
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '7_ESPADAS' },
        { actorUserId: 'user-b', cardId: '12_COPAS' },
        { actorUserId: 'user-a', cardId: '12_ESPADAS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 3,
      expectedRemainingPerPlayer: 0,
    },
    {
      pattern: 'A-B-A (1ra mano, 2da pie, 3ra mano)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('1_ESPADAS'), getCard('4_ESPADAS'), getCard('7_OROS')],
      dealerCards: [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('5_COPAS')],
      steps: [
        { actorUserId: 'user-a', cardId: '1_ESPADAS' },
        { actorUserId: 'user-b', cardId: '4_COPAS' },
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '7_ESPADAS' },
        { actorUserId: 'user-b', cardId: '5_COPAS' },
        { actorUserId: 'user-a', cardId: '7_OROS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 3,
      expectedRemainingPerPlayer: 0,
    },
    {
      pattern: 'A-B-B (1ra mano, 2da pie, 3ra pie)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('7_OROS'), getCard('4_ESPADAS'), getCard('5_ESPADAS')],
      dealerCards: [getCard('4_COPAS'), getCard('7_ESPADAS'), getCard('1_BASTOS')],
      steps: [
        { actorUserId: 'user-a', cardId: '7_OROS' },
        { actorUserId: 'user-b', cardId: '4_COPAS' },
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '7_ESPADAS' },
        { actorUserId: 'user-b', cardId: '1_BASTOS' },
        { actorUserId: 'user-a', cardId: '5_ESPADAS' },
      ],
      expectedWinnerUserId: 'user-b',
      expectedTricksCount: 3,
      expectedRemainingPerPlayer: 0,
    },
    {
      pattern: 'A-A (dos bazas seguidas del mano -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_ESPADAS')],
      dealerCards: [getCard('4_COPAS'), getCard('5_COPAS'), getCard('1_BASTOS')],
      steps: [
        { actorUserId: 'user-a', cardId: '1_ESPADAS' },
        { actorUserId: 'user-b', cardId: '4_COPAS' },
        { actorUserId: 'user-a', cardId: '7_ESPADAS' },
        { actorUserId: 'user-b', cardId: '5_COPAS' },
      ],
      expectedWinnerUserId: 'user-a',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
    {
      pattern: 'B-B (dos bazas seguidas del pie -> finalización anticipada)',
      firstManoUserId: 'user-a',
      manoCards: [getCard('4_ESPADAS'), getCard('5_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('1_BASTOS'), getCard('7_OROS'), getCard('4_COPAS')],
      steps: [
        { actorUserId: 'user-a', cardId: '4_ESPADAS' },
        { actorUserId: 'user-b', cardId: '1_BASTOS' },
        { actorUserId: 'user-b', cardId: '7_OROS' },
        { actorUserId: 'user-a', cardId: '5_ESPADAS' },
      ],
      expectedWinnerUserId: 'user-b',
      expectedTricksCount: 2,
      expectedRemainingPerPlayer: 1,
    },
  ])(
    'resuelve patrón $pattern según reglas de bazas y pardas',
    ({
      firstManoUserId,
      manoCards,
      dealerCards,
      steps,
      expectedWinnerUserId,
      expectedTricksCount,
      expectedRemainingPerPlayer,
    }) => {
      const initial = createStartedMatch(manoCards, dealerCards, firstManoUserId);
      const { state, allEvents } = playSequence(initial, steps);

      assertCardInvariants(state);
      expect(state.currentHand.phase).toBe('HAND_FINISHED');
      expect(state.currentHand.tricks).toHaveLength(expectedTricksCount);
      expect(state.currentHand.remainingHands['user-a']).toHaveLength(expectedRemainingPerPlayer);
      expect(state.currentHand.remainingHands['user-b']).toHaveLength(expectedRemainingPerPlayer);

      const loserUserId = expectedWinnerUserId === 'user-a' ? 'user-b' : 'user-a';
      expect(state.scores[expectedWinnerUserId]).toBe(1);
      expect(state.scores[loserUserId]).toBe(0);
      expect(state.status).toBe('ACTIVE');

      const pointsEvents = allEvents.filter((e) => e.type === 'PointsAwarded');
      const handFinishedEvents = allEvents.filter((e) => e.type === 'HandFinished');
      expect(pointsEvents).toEqual([
        {
          type: 'PointsAwarded',
          handIndex: 0,
          beneficiaryUserId: expectedWinnerUserId,
          points: 1,
          reason: 'HAND_WON',
          scoresAfter: state.scores,
        },
      ]);
      expect(handFinishedEvents).toEqual([
        {
          type: 'HandFinished',
          handIndex: 0,
          winnerUserId: expectedWinnerUserId,
          pointsAwarded: 1,
          reason: 'TRICKS_WON',
        },
      ]);

      // Si hubo finalización anticipada, rechaza jugar la carta sobrante en HAND_FINISHED
      if (expectedRemainingPerPlayer === 1) {
        const leftover = state.currentHand.remainingHands['user-a']?.[0];
        expect(leftover).toBeDefined();
        if (leftover) {
          const rejected = applyCommand(deepFreeze(state), 'user-a', {
            type: 'PLAY_CARD',
            cardId: leftover.id,
          });
          expect(rejected.ok).toBe(false);
          if (!rejected.ok) {
            expect(rejected.error.code).toBe('INVALID_PHASE');
          }
        }
      }
    },
  );

  it('mantiene salida del mano tras doble parda (P-P -> 3ra baza, DR-06) y resuelve si el pie gana la 3ra', () => {
    const initial = createStartedMatch(
      [getCard('3_ESPADAS'), getCard('2_ESPADAS'), getCard('4_ESPADAS')],
      [getCard('3_BASTOS'), getCard('2_BASTOS'), getCard('1_BASTOS')],
    );

    const { state } = playSequence(initial, [
      { actorUserId: 'user-a', cardId: '3_ESPADAS' },
      { actorUserId: 'user-b', cardId: '3_BASTOS' },
      { actorUserId: 'user-a', cardId: '2_ESPADAS' },
      { actorUserId: 'user-b', cardId: '2_BASTOS' },
      { actorUserId: 'user-a', cardId: '4_ESPADAS' },
      { actorUserId: 'user-b', cardId: '1_BASTOS' },
    ]);

    expect(state.currentHand.tricks[2]?.leadUserId).toBe('user-a');
    expect(state.currentHand.phase).toBe('HAND_FINISHED');
    expect(state.scores).toEqual({ 'user-a': 0, 'user-b': 1 });
  });

  it('adjudica el nivel de Truco vigente al ganar la mano y finaliza la partida al alcanzar 15 puntos (AC-007)', () => {
    const base = createStartedMatch(
      [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_ESPADAS')],
      [getCard('4_COPAS'), getCard('5_COPAS'), getCard('1_BASTOS')],
    );

    // Escenario AC-007: marcador 14-10 y mano ganada por user-a con trucoLevel = 1
    const matchPointState: GameState = deepFreeze({
      ...base,
      scores: { 'user-a': 14, 'user-b': 10 },
    });

    const { state: finishedState, allEvents } = playSequence(matchPointState, [
      { actorUserId: 'user-a', cardId: '1_ESPADAS' },
      { actorUserId: 'user-b', cardId: '4_COPAS' },
      { actorUserId: 'user-a', cardId: '7_ESPADAS' },
      { actorUserId: 'user-b', cardId: '5_COPAS' },
    ]);

    expect(finishedState.status).toBe('FINISHED');
    expect(finishedState.winnerUserId).toBe('user-a');
    expect(finishedState.finishReason).toBe('SCORE_REACHED');
    expect(finishedState.scores).toEqual({ 'user-a': 15, 'user-b': 10 });
    expect(finishedState.currentHand.phase).toBe('HAND_FINISHED');

    const matchFinishedEvents = allEvents.filter((e) => e.type === 'MatchFinished');
    expect(matchFinishedEvents).toEqual([
      {
        type: 'MatchFinished',
        winnerUserId: 'user-a',
        scores: { 'user-a': 15, 'user-b': 10 },
        reason: 'SCORE_REACHED',
        ruleSetVersion: RULE_SET_VERSION,
      },
    ]);

    // La partida finalizada rechaza nuevas jugadas
    const afterMatchEnd = applyCommand(deepFreeze(finishedState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '4_ESPADAS',
    });
    expect(afterMatchEnd.ok).toBe(false);
    if (!afterMatchEnd.ok) {
      expect(afterMatchEnd.error.code).toBe('MATCH_ALREADY_FINISHED');
    }

    // Escenario con trucoLevel = 3 (Retruco aceptado) desde 13-14 -> 16-14
    const retrucoState: GameState = deepFreeze({
      ...base,
      scores: { 'user-a': 13, 'user-b': 14 },
      currentHand: {
        ...base.currentHand,
        trucoLevel: 3,
        trucoRaiseOwnerUserId: 'user-b',
      },
    });

    const { state: retrucoFinished } = playSequence(retrucoState, [
      { actorUserId: 'user-a', cardId: '1_ESPADAS' },
      { actorUserId: 'user-b', cardId: '4_COPAS' },
      { actorUserId: 'user-a', cardId: '7_ESPADAS' },
      { actorUserId: 'user-b', cardId: '5_COPAS' },
    ]);

    expect(retrucoFinished.status).toBe('FINISHED');
    expect(retrucoFinished.winnerUserId).toBe('user-a');
    expect(retrucoFinished.scores).toEqual({ 'user-a': 16, 'user-b': 14 });
  });
});
