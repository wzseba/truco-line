import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, CardRank, EnvidoStep, GameConfig, GameState, Suit, UserId } from '../index.js';
import {
  applyCommand,
  calculateEnvido,
  createDeck,
  createGame,
  RULE_SET_VERSION,
  TARGET_SCORE,
} from '../index.js';

function card(rank: CardRank, suit: Suit): Card {
  return Object.freeze({ id: `${rank}_${suit}`, suit, rank });
}

describe('T008 — Cálculo de tantos del Envido (calculateEnvido)', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(calculateEnvido).parameters.toEqualTypeOf<[readonly [Card, Card, Card]]>();
    expectTypeOf(calculateEnvido).returns.toEqualTypeOf<number>();
  });

  it.each<{
    readonly description: string;
    readonly hand: readonly [Card, Card, Card];
    readonly expected: number;
  }>([
    {
      description: 'tres palos distintos con figuras (mínimo 0)',
      hand: [card(10, 'ESPADAS'), card(11, 'BASTOS'), card(12, 'OROS')],
      expected: 0,
    },
    {
      description: 'tres palos distintos con 1 como mayor',
      hand: [card(1, 'ESPADAS'), card(12, 'OROS'), card(11, 'COPAS')],
      expected: 1,
    },
    {
      description: 'tres palos distintos con 7 como mayor (ejemplo domain-rules)',
      hand: [card(7, 'ESPADAS'), card(6, 'OROS'), card(5, 'BASTOS')],
      expected: 7,
    },
    {
      description: 'dos figuras del mismo palo (20) aunque la tercera sea un 7 de otro palo',
      hand: [card(12, 'ESPADAS'), card(11, 'ESPADAS'), card(7, 'OROS')],
      expected: 20,
    },
    {
      description: 'dos figuras del mismo palo y otra figura distinta (20)',
      hand: [card(10, 'COPAS'), card(12, 'COPAS'), card(11, 'BASTOS')],
      expected: 20,
    },
    {
      description: '7 y figura del mismo palo (27)',
      hand: [card(7, 'BASTOS'), card(12, 'BASTOS'), card(6, 'OROS')],
      expected: 27,
    },
    {
      description: '7 y 6 del mismo palo (máximo 33)',
      hand: [card(7, 'ESPADAS'), card(6, 'ESPADAS'), card(5, 'OROS')],
      expected: 33,
    },
    {
      description: 'tres cartas del mismo palo sin flor: toma las dos mayores (7 + 6 + 20 = 33)',
      hand: [card(5, 'OROS'), card(7, 'OROS'), card(6, 'OROS')],
      expected: 33,
    },
    {
      description: 'tres cartas del mismo palo sin flor: 1, 4 y 7 (7 + 4 + 20 = 31)',
      hand: [card(1, 'BASTOS'), card(4, 'BASTOS'), card(7, 'BASTOS')],
      expected: 31,
    },
    {
      description: 'tres figuras del mismo palo sin flor (0 + 0 + 20 = 20)',
      hand: [card(10, 'COPAS'), card(11, 'COPAS'), card(12, 'COPAS')],
      expected: 20,
    },
    {
      description: 'tres cartas del mismo palo con un 7 y dos figuras (7 + 0 + 20 = 27)',
      hand: [card(12, 'ESPADAS'), card(7, 'ESPADAS'), card(11, 'ESPADAS')],
      expected: 27,
    },
  ])('calcula $expected para $description', ({ hand, expected }) => {
    const frozenHand = Object.freeze([hand[0], hand[1], hand[2]]) as readonly [Card, Card, Card];
    const result = calculateEnvido(frozenHand);

    expect(result).toBe(expected);
    expect(Number.isInteger(result)).toBe(true);
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(33);
  });

  it('es invariante ante el orden de las tres cartas', () => {
    const a = card(4, 'BASTOS');
    const b = card(7, 'BASTOS');
    const c = card(1, 'BASTOS');

    const permutations: ReadonlyArray<readonly [Card, Card, Card]> = [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ];

    for (const permutation of permutations) {
      expect(calculateEnvido(permutation)).toBe(31);
    }
  });
});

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

function createEnvidoMatch(params: {
  readonly manoCards: readonly [Card, Card, Card];
  readonly dealerCards: readonly [Card, Card, Card];
  readonly firstManoUserId?: UserId;
  readonly scores?: Readonly<Record<UserId, number>>;
}): GameState {
  const firstManoUserId = params.firstManoUserId ?? 'user-a';
  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId,
  };
  const created = createGame(config, buildDeckWithHands(params.manoCards, params.dealerCards));
  if (!created.ok) {
    throw new Error(`Fallo creando partida de prueba: ${created.error.code}`);
  }
  if (!params.scores) {
    return deepFreeze(created.state);
  }
  return deepFreeze({
    ...created.state,
    scores: params.scores,
  });
}

type EnvidoCommandType = 'CALL_ENVIDO' | 'CALL_REAL_ENVIDO' | 'CALL_FALTA_ENVIDO';

function stepToCommand(step: EnvidoStep): EnvidoCommandType {
  switch (step) {
    case 'ENVIDO':
      return 'CALL_ENVIDO';
    case 'REAL_ENVIDO':
      return 'CALL_REAL_ENVIDO';
    case 'FALTA_ENVIDO':
      return 'CALL_FALTA_ENVIDO';
  }
}

function runEnvidoChain(
  initialState: GameState,
  sequence: readonly EnvidoStep[],
  starterUserId: UserId = initialState.manoUserId,
): { readonly state: GameState; readonly responderUserId: UserId } {
  let state = initialState;
  let currentActor = starterUserId;

  for (const step of sequence) {
    const res = applyCommand(deepFreeze(state), currentActor, { type: stepToCommand(step) });
    expect(res.ok, `El canto ${step} por ${currentActor} debía aceptarse`).toBe(true);
    if (!res.ok) {
      throw new Error(`${res.error.code}: ${res.error.message}`);
    }
    state = res.nextState;
    currentActor = currentActor === 'user-a' ? 'user-b' : 'user-a';
  }

  return { state, responderUserId: currentActor };
}

describe('T009 — Estados, ventanas y escaladas de Envido (DR-01, DR-02, DR-03)', () => {
  // 29 tantos para mano ('user-a'), 25 tantos para pie ('user-b')
  const mano29: readonly [Card, Card, Card] = [
    getCard('7_ESPADAS'),
    getCard('2_ESPADAS'),
    getCard('4_COPAS'),
  ];
  const pie25: readonly [Card, Card, Card] = [
    getCard('5_OROS'),
    getCard('12_OROS'),
    getCard('6_BASTOS'),
  ];

  it.each<{
    readonly label: string;
    readonly sequence: readonly EnvidoStep[];
    readonly initialScores: Readonly<Record<UserId, number>>;
    readonly expectedAcceptedPoints: number;
    readonly expectedDeclinedPoints: number;
  }>([
    {
      label: 'Envido',
      sequence: ['ENVIDO'],
      initialScores: { 'user-a': 2, 'user-b': 3 },
      expectedAcceptedPoints: 2,
      expectedDeclinedPoints: 1,
    },
    {
      label: 'Envido, Envido',
      sequence: ['ENVIDO', 'ENVIDO'],
      initialScores: { 'user-a': 2, 'user-b': 3 },
      expectedAcceptedPoints: 4,
      expectedDeclinedPoints: 2,
    },
    {
      label: 'Real Envido',
      sequence: ['REAL_ENVIDO'],
      initialScores: { 'user-a': 2, 'user-b': 3 },
      expectedAcceptedPoints: 3,
      expectedDeclinedPoints: 1,
    },
    {
      label: 'Envido, Real Envido (AC-004)',
      sequence: ['ENVIDO', 'REAL_ENVIDO'],
      initialScores: { 'user-a': 2, 'user-b': 3 },
      expectedAcceptedPoints: 5,
      expectedDeclinedPoints: 2,
    },
    {
      label: 'Envido, Envido, Real Envido',
      sequence: ['ENVIDO', 'ENVIDO', 'REAL_ENVIDO'],
      initialScores: { 'user-a': 2, 'user-b': 3 },
      expectedAcceptedPoints: 7,
      expectedDeclinedPoints: 4,
    },
    {
      label: 'Falta Envido directo (desde 10-12 -> vale 3)',
      sequence: ['FALTA_ENVIDO'],
      initialScores: { 'user-a': 10, 'user-b': 12 },
      expectedAcceptedPoints: 3,
      expectedDeclinedPoints: 1,
    },
    {
      label: 'Envido, Falta Envido (desde 6-11 -> vale 4)',
      sequence: ['ENVIDO', 'FALTA_ENVIDO'],
      initialScores: { 'user-a': 6, 'user-b': 11 },
      expectedAcceptedPoints: 4,
      expectedDeclinedPoints: 2,
    },
    {
      label: 'Real Envido, Falta Envido (desde 14-5 -> vale 1)',
      sequence: ['REAL_ENVIDO', 'FALTA_ENVIDO'],
      initialScores: { 'user-a': 14, 'user-b': 5 },
      expectedAcceptedPoints: 1,
      expectedDeclinedPoints: 3,
    },
    {
      label: 'Envido, Real Envido, Falta Envido (desde 0-0 -> vale 15)',
      sequence: ['ENVIDO', 'REAL_ENVIDO', 'FALTA_ENVIDO'],
      initialScores: { 'user-a': 0, 'user-b': 0 },
      expectedAcceptedPoints: 15,
      expectedDeclinedPoints: 5,
    },
    {
      label: 'Envido, Envido, Real Envido, Falta Envido (desde 8-10 -> vale 5)',
      sequence: ['ENVIDO', 'ENVIDO', 'REAL_ENVIDO', 'FALTA_ENVIDO'],
      initialScores: { 'user-a': 8, 'user-b': 10 },
      expectedAcceptedPoints: 5,
      expectedDeclinedPoints: 7,
    },
  ])(
    'resuelve la fila "$label" al aceptar ($expectedAcceptedPoints) y al rechazar ($expectedDeclinedPoints)',
    ({ sequence, initialScores, expectedAcceptedPoints, expectedDeclinedPoints }) => {
      const start = createEnvidoMatch({
        manoCards: mano29,
        dealerCards: pie25,
        scores: initialScores,
      });

      const { state: pendingState, responderUserId } = runEnvidoChain(start, sequence);
      expect(pendingState.currentHand.phase).toBe('PENDING_ENVIDO_RESPONSE');
      expect(pendingState.currentHand.pendingChallenge).toEqual({
        kind: 'ENVIDO',
        sequence,
        callerUserId: responderUserId === 'user-a' ? 'user-b' : 'user-a',
        responderUserId,
      });

      // Caso ACCEPT: gana user-a (29 vs 25)
      const accepted = applyCommand(deepFreeze(pendingState), responderUserId, { type: 'ACCEPT' });
      expect(accepted.ok).toBe(true);
      if (!accepted.ok) return;

      expect(accepted.nextState.scores['user-a']).toBe(
        (initialScores['user-a'] ?? 0) + expectedAcceptedPoints,
      );
      expect(accepted.nextState.scores['user-b']).toBe(initialScores['user-b']);
      expect(accepted.nextState.currentHand.envidoResolved).toBe(true);
      expect(accepted.nextState.currentHand.pendingChallenge).toBeUndefined();

      if ((accepted.nextState.scores['user-a'] ?? 0) >= 15) {
        expect(accepted.nextState.status).toBe('FINISHED');
        expect(accepted.nextState.winnerUserId).toBe('user-a');
        expect(accepted.nextState.finishReason).toBe('SCORE_REACHED');
        expect(accepted.nextState.currentHand.phase).toBe('HAND_FINISHED');
        expect(accepted.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
      } else {
        expect(accepted.nextState.status).toBe('ACTIVE');
        expect(accepted.nextState.currentHand.phase).toBe('AWAITING_ACTION');
        expect(accepted.nextState.currentHand.cardTurnUserId).toBe('user-a');
      }

      // Caso DECLINE: suma al emisor del último canto
      const lastCallerUserId = responderUserId === 'user-a' ? 'user-b' : 'user-a';
      const otherUserId = responderUserId;
      const declined = applyCommand(deepFreeze(pendingState), responderUserId, { type: 'DECLINE' });
      expect(declined.ok).toBe(true);
      if (!declined.ok) return;

      expect(declined.nextState.scores[lastCallerUserId]).toBe(
        (initialScores[lastCallerUserId] ?? 0) + expectedDeclinedPoints,
      );
      expect(declined.nextState.scores[otherUserId]).toBe(initialScores[otherUserId]);
      expect(declined.nextState.currentHand.envidoResolved).toBe(true);
      expect(declined.nextState.currentHand.pendingChallenge).toBeUndefined();
      expect(declined.nextState.currentHand.phase).toBe(
        (declined.nextState.scores[lastCallerUserId] ?? 0) >= 15
          ? 'HAND_FINISHED'
          : 'AWAITING_ACTION',
      );
      expect(JSON.parse(JSON.stringify(accepted))).toEqual(accepted);
      expect(JSON.parse(JSON.stringify(declined))).toEqual(declined);
    },
  );

  it('desempata a favor del jugador mano tanto cuando mano es user-a como user-b', () => {
    const tieHandA: readonly [Card, Card, Card] = [
      getCard('7_ESPADAS'),
      getCard('1_ESPADAS'),
      getCard('4_COPAS'),
    ]; // 28
    const tieHandB: readonly [Card, Card, Card] = [
      getCard('6_OROS'),
      getCard('2_OROS'),
      getCard('5_BASTOS'),
    ]; // 28

    for (const manoUserId of ['user-a', 'user-b'] as const) {
      const start = createEnvidoMatch({
        manoCards: manoUserId === 'user-a' ? tieHandA : tieHandB,
        dealerCards: manoUserId === 'user-a' ? tieHandB : tieHandA,
        firstManoUserId: manoUserId,
      });

      const { state: pending, responderUserId } = runEnvidoChain(
        start,
        ['ENVIDO', 'REAL_ENVIDO'],
        manoUserId,
      );
      const res = applyCommand(deepFreeze(pending), responderUserId, { type: 'ACCEPT' });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const loserUserId = manoUserId === 'user-a' ? 'user-b' : 'user-a';
      expect(res.nextState.scores[manoUserId]).toBe(5);
      expect(res.nextState.scores[loserUserId]).toBe(0);
    }
  });

  it('permite al pie iniciar Envido tras 1.ª carta del mano y al mano re-subir usando su mano original (DR-01)', () => {
    // user-a (mano) tiene 33 (7+6 espadas, aunque tira 7_ESPADAS primero); user-b (pie) tiene 27
    const start = createEnvidoMatch({
      manoCards: [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('4_COPAS')],
      dealerCards: [getCard('7_OROS'), getCard('12_OROS'), getCard('5_BASTOS')],
    });

    // 1. Mano juega su 1.ª carta (7_ESPADAS) sin cantar Envido
    const play1 = applyCommand(start, 'user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' });
    expect(play1.ok).toBe(true);
    if (!play1.ok) return;

    // 2. Pie (user-b) todavía no jugó su 1.ª carta -> inicia Envido en su turno
    const envido1 = applyCommand(deepFreeze(play1.nextState), 'user-b', { type: 'CALL_ENVIDO' });
    expect(envido1.ok).toBe(true);
    if (!envido1.ok) return;

    expect(envido1.nextState.currentHand.phase).toBe('PENDING_ENVIDO_RESPONSE');
    expect(envido1.nextState.currentHand.cardTurnUserId).toBe('user-b');
    expect(envido1.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'ENVIDO',
      sequence: ['ENVIDO'],
      callerUserId: 'user-b',
      responderUserId: 'user-a',
    });

    // 3. Mano (user-a) YA jugó su 1.ª carta, pero según DR-01 puede elevar a Real Envido
    const raise = applyCommand(deepFreeze(envido1.nextState), 'user-a', {
      type: 'CALL_REAL_ENVIDO',
    });
    expect(raise.ok).toBe(true);
    if (!raise.ok) return;

    expect(raise.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'ENVIDO',
      sequence: ['ENVIDO', 'REAL_ENVIDO'],
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });

    // 4. Pie acepta -> los tantos de user-a siguen siendo 33 (de originalHands, incluye el 7_ESPADAS jugado)
    const accepted = applyCommand(deepFreeze(raise.nextState), 'user-b', { type: 'ACCEPT' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;

    expect(accepted.nextState.scores).toEqual({ 'user-a': 5, 'user-b': 0 });
    expect(accepted.nextState.currentHand.phase).toBe('AWAITING_ACTION');
    expect(accepted.nextState.currentHand.cardTurnUserId).toBe('user-b');
    expect(accepted.nextState.currentHand.envidoResolved).toBe(true);

    const acceptedEvent = accepted.events.find((e) => e.type === 'EnvidoAccepted');
    expect(acceptedEvent).toEqual({
      type: 'EnvidoAccepted',
      handIndex: 0,
      responderUserId: 'user-b',
      sequence: ['ENVIDO', 'REAL_ENVIDO'],
      pointsByUserId: { 'user-a': 33, 'user-b': 27 },
      winnerUserId: 'user-a',
      awardedPoints: 5,
    });
  });

  it('rechaza cantos de Envido fuera de ventana, fuera de turno, repetidos o escaladas inválidas sin mutar estado', () => {
    const start = createEnvidoMatch({ manoCards: mano29, dealerCards: pie25 });

    // Pie intenta cantar Envido antes de su turno cuando cardTurnUserId === mano
    const pieEarly = applyCommand(start, 'user-b', { type: 'CALL_ENVIDO' });
    expect(pieEarly.ok).toBe(false);
    if (!pieEarly.ok) expect(pieEarly.error.code).toBe('NOT_YOUR_TURN');

    // Mano juega 1.ª carta e intenta cantar Envido después (ya jugó y no es su turno)
    const p1 = applyCommand(start, 'user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const manoLate = applyCommand(deepFreeze(p1.nextState), 'user-a', { type: 'CALL_ENVIDO' });
    expect(manoLate.ok).toBe(false);
    if (!manoLate.ok) expect(manoLate.error.code).toBe('NOT_YOUR_TURN');

    // Pie también juega 1.ª carta -> termina baza 0, en baza 1 ya no se puede iniciar Envido
    const p2 = applyCommand(deepFreeze(p1.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '5_OROS',
    });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;

    const trick1Actor = p2.nextState.currentHand.cardTurnUserId;
    const trick1Envido = applyCommand(deepFreeze(p2.nextState), trick1Actor, {
      type: 'CALL_ENVIDO',
    });
    expect(trick1Envido.ok).toBe(false);
    if (!trick1Envido.ok) expect(trick1Envido.error.code).toBe('ILLEGAL_ACTION');

    // No permite volver a cantar Envido en la misma mano tras resolverlo
    const e1 = applyCommand(start, 'user-a', { type: 'CALL_ENVIDO' });
    expect(e1.ok).toBe(true);
    if (!e1.ok) return;

    // El emisor no puede responder su propio Envido
    const selfAccept = applyCommand(deepFreeze(e1.nextState), 'user-a', { type: 'ACCEPT' });
    expect(selfAccept.ok).toBe(false);
    if (!selfAccept.ok) expect(selfAccept.error.code).toBe('NOT_YOUR_TURN');

    // No se puede jugar carta con Envido pendiente (AC-006)
    const playWhilePending = applyCommand(deepFreeze(e1.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '5_OROS',
    });
    expect(playWhilePending.ok).toBe(false);
    if (!playWhilePending.ok) expect(playWhilePending.error.code).toBe('INVALID_PHASE');

    const resolved = applyCommand(deepFreeze(e1.nextState), 'user-b', { type: 'DECLINE' });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const secondEnvido = applyCommand(deepFreeze(resolved.nextState), 'user-a', {
      type: 'CALL_ENVIDO',
    });
    expect(secondEnvido.ok).toBe(false);
    if (!secondEnvido.ok) expect(secondEnvido.error.code).toBe('ILLEGAL_ACTION');

    // ACCEPT / DECLINE en AWAITING_ACTION -> INVALID_PHASE
    const acceptInAwaiting = applyCommand(start, 'user-a', { type: 'ACCEPT' });
    expect(acceptInAwaiting.ok).toBe(false);
    if (!acceptInAwaiting.ok) expect(acceptInAwaiting.error.code).toBe('INVALID_PHASE');
  });

  it('rechaza escaladas inválidas de Envido (3er Envido, Envido tras Real Envido, o tras Falta Envido)', () => {
    const start = createEnvidoMatch({ manoCards: mano29, dealerCards: pie25 });

    // Envido -> Envido -> Envido (prohibido)
    const twoEnvidos = runEnvidoChain(start, ['ENVIDO', 'ENVIDO']);
    const thirdEnvido = applyCommand(deepFreeze(twoEnvidos.state), twoEnvidos.responderUserId, {
      type: 'CALL_ENVIDO',
    });
    expect(thirdEnvido.ok).toBe(false);
    if (!thirdEnvido.ok) expect(thirdEnvido.error.code).toBe('ILLEGAL_ACTION');

    // Envido -> Envido -> Falta Envido (fuera de tabla habilitada MVP)
    const twoThenFalta = applyCommand(deepFreeze(twoEnvidos.state), twoEnvidos.responderUserId, {
      type: 'CALL_FALTA_ENVIDO',
    });
    expect(twoThenFalta.ok).toBe(false);
    if (!twoThenFalta.ok) expect(twoThenFalta.error.code).toBe('ILLEGAL_ACTION');

    // Real Envido -> Envido / Real Envido (prohibido)
    const realEnvido = runEnvidoChain(start, ['REAL_ENVIDO']);
    for (const invalidCmd of ['CALL_ENVIDO', 'CALL_REAL_ENVIDO'] as const) {
      const res = applyCommand(deepFreeze(realEnvido.state), realEnvido.responderUserId, {
        type: invalidCmd,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('ILLEGAL_ACTION');
    }

    // Falta Envido -> cualquier subida (prohibido)
    const faltaEnvido = runEnvidoChain(start, ['FALTA_ENVIDO']);
    for (const invalidCmd of ['CALL_ENVIDO', 'CALL_REAL_ENVIDO', 'CALL_FALTA_ENVIDO'] as const) {
      const res = applyCommand(deepFreeze(faltaEnvido.state), faltaEnvido.responderUserId, {
        type: invalidCmd,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('ILLEGAL_ACTION');
    }
  });

  it('corta la partida de inmediato si Envido rechazado alcanza 15 puntos (DR-03)', () => {
    const start = createEnvidoMatch({
      manoCards: mano29,
      dealerCards: pie25,
      scores: { 'user-a': 14, 'user-b': 10 },
    });

    const { state: pending, responderUserId } = runEnvidoChain(start, ['ENVIDO']);
    const declined = applyCommand(deepFreeze(pending), responderUserId, { type: 'DECLINE' });
    expect(declined.ok).toBe(true);
    if (!declined.ok) return;

    expect(declined.nextState.status).toBe('FINISHED');
    expect(declined.nextState.winnerUserId).toBe('user-a');
    expect(declined.nextState.finishReason).toBe('SCORE_REACHED');
    expect(declined.nextState.scores).toEqual({ 'user-a': 15, 'user-b': 10 });
    expect(declined.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(declined.events.filter((e) => e.type === 'MatchFinished')).toEqual([
      {
        type: 'MatchFinished',
        winnerUserId: 'user-a',
        scores: { 'user-a': 15, 'user-b': 10 },
        reason: 'SCORE_REACHED',
        ruleSetVersion: RULE_SET_VERSION,
      },
    ]);

    const postMatch = applyCommand(deepFreeze(declined.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '7_ESPADAS',
    });
    expect(postMatch.ok).toBe(false);
    if (!postMatch.ok) expect(postMatch.error.code).toBe('MATCH_ALREADY_FINISHED');
  });
});
