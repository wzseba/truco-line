import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Card,
  CommandResult,
  CreateGameResult,
  GameConfig,
  GameState,
  Suit,
  UserId,
} from '../index.js';
import {
  applyCommand,
  createDeck,
  createGame,
  dealNextHand,
  forfeitMatch,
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

function createBaseConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId: 'user-a',
    ...overrides,
  };
}

describe('T005 — createGame y reparto determinista desde mazo inyectado', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(createGame).parameters.toEqualTypeOf<[GameConfig, readonly Card[]]>();
    expectTypeOf(createGame).returns.toEqualTypeOf<CreateGameResult>();
  });

  it('reparte 3 cartas únicas por jugador sin persistir las 34 cartas sobrantes (AC-001, FR-003)', () => {
    const config = deepFreeze(createBaseConfig({ firstManoUserId: 'user-b' }));
    const deck = deepFreeze([...createDeck()].reverse());

    const result = createGame(config, deck);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { state, events } = result;

    expect(state.ruleSetVersion).toBe(RULE_SET_VERSION);
    expect(state.targetScore).toBe(15);
    expect(state.participants).toEqual(['user-a', 'user-b']);
    expect(state.scores).toEqual({ 'user-a': 0, 'user-b': 0 });
    expect(state.handIndex).toBe(0);
    expect(state.manoUserId).toBe('user-b');
    expect(state.dealerUserId).toBe('user-a');
    expect(state.status).toBe('ACTIVE');
    expect(state.winnerUserId).toBeUndefined();
    expect(state.finishReason).toBeUndefined();

    const { currentHand } = state;
    expect(currentHand.cardTurnUserId).toBe('user-b');
    expect(currentHand.phase).toBe('AWAITING_ACTION');
    expect(currentHand.trucoLevel).toBe(1);
    expect(currentHand.envidoResolved).toBe(false);
    expect(currentHand.tricks).toEqual([]);
    expect(currentHand.pendingChallenge).toBeUndefined();
    expect(currentHand.suspendedChallenge).toBeUndefined();

    const manoCards = currentHand.originalHands['user-b'];
    const dealerCards = currentHand.originalHands['user-a'];
    expect(manoCards).toHaveLength(3);
    expect(dealerCards).toHaveLength(3);
    expect(currentHand.remainingHands['user-b']).toEqual(manoCards);
    expect(currentHand.remainingHands['user-a']).toEqual(dealerCards);
    expect(currentHand.remainingHands['user-b']).not.toBe(manoCards);
    expect(currentHand.remainingHands['user-a']).not.toBe(dealerCards);

    // Las 6 cartas repartidas son distintas entre sí y provienen del mazo inyectado
    const dealtIds = new Set([...(manoCards ?? []), ...(dealerCards ?? [])].map((c) => c.id));
    expect(dealtIds.size).toBe(6);

    // Las 34 cartas sobrantes NO se persisten ni en GameState ni en DomainEvent[]
    const serializedState = JSON.stringify(state);
    const serializedEvents = JSON.stringify(events);
    const discardedCards = deck.filter((card) => !dealtIds.has(card.id));
    expect(discardedCards).toHaveLength(34);

    for (const discarded of discardedCards) {
      expect(serializedState).not.toContain(`"${discarded.id}"`);
      expect(serializedEvents).not.toContain(`"${discarded.id}"`);
    }

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      type: 'MatchStarted',
      ruleSetVersion: RULE_SET_VERSION,
      targetScore: 15,
      participants: ['user-a', 'user-b'],
      firstManoUserId: 'user-b',
    });
    expect(events[1]).toEqual({
      type: 'HandDealt',
      handIndex: 0,
      manoUserId: 'user-b',
      dealerUserId: 'user-a',
      dealtHands: {
        'user-b': manoCards,
        'user-a': dealerCards,
      },
    });

    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it('es determinista y no muta las entradas', () => {
    const config = deepFreeze(createBaseConfig());
    const deck = deepFreeze(createDeck());

    const first = createGame(config, deck);
    const second = createGame(config, deck);

    expect(first).toEqual(second);
    expect(first.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.state).not.toBe(second.state);
      expect(first.state.currentHand).not.toBe(second.state.currentHand);
    }
  });

  it('rechaza un mazo inválido (incompleto o con duplicados) con INVALID_DECK', () => {
    const config = createBaseConfig();
    const baseDeck = createDeck();

    const incompleteResult = createGame(config, baseDeck.slice(0, 39));
    expect(incompleteResult.ok).toBe(false);
    if (!incompleteResult.ok) {
      expect(incompleteResult.error.code).toBe('INVALID_DECK');
    }

    const firstCard = baseDeck[0];
    expect(firstCard).toBeDefined();
    if (!firstCard) return;

    const duplicatedDeck: readonly Card[] = [
      ...baseDeck.slice(0, 39),
      { id: 'dup', suit: firstCard.suit, rank: firstCard.rank },
    ];
    const duplicatedResult = createGame(config, duplicatedDeck);
    expect(duplicatedResult.ok).toBe(false);
    if (!duplicatedResult.ok) {
      expect(duplicatedResult.error.code).toBe('INVALID_DECK');
    }
  });

  it('rechaza participantes inválidos, duplicados o firstManoUserId ajeno con INVALID_PLAYER', () => {
    const deck = createDeck();

    const duplicateParticipants = createGame(
      createBaseConfig({ participants: ['user-a', 'user-a'] }),
      deck,
    );
    expect(duplicateParticipants.ok).toBe(false);
    if (!duplicateParticipants.ok) {
      expect(duplicateParticipants.error.code).toBe('INVALID_PLAYER');
    }

    const emptyParticipant = createGame(
      createBaseConfig({ participants: ['   ', 'user-b'] }),
      deck,
    );
    expect(emptyParticipant.ok).toBe(false);
    if (!emptyParticipant.ok) {
      expect(emptyParticipant.error.code).toBe('INVALID_PLAYER');
    }

    const unknownMano = createGame(createBaseConfig({ firstManoUserId: 'intruder' }), deck);
    expect(unknownMano.ok).toBe(false);
    if (!unknownMano.ok) {
      expect(unknownMano.error.code).toBe('INVALID_PLAYER');
    }

    const wrongCountConfig = {
      ...createBaseConfig(),
      participants: ['user-a'] as unknown as readonly [string, string],
    };
    const wrongCountResult = createGame(wrongCountConfig, deck);
    expect(wrongCountResult.ok).toBe(false);
    if (!wrongCountResult.ok) {
      expect(wrongCountResult.error.code).toBe('INVALID_PLAYER');
    }
  });

  it('rechaza configuración de reglas o targetScore inválidos con INVALID_RULE_SET', () => {
    const deck = createDeck();

    const invalidRuleSet = createGame(
      {
        ...createBaseConfig(),
        ruleSetVersion: 'AR-1V1-30-FLOR-v1' as unknown as typeof RULE_SET_VERSION,
      },
      deck,
    );
    expect(invalidRuleSet.ok).toBe(false);
    if (!invalidRuleSet.ok) {
      expect(invalidRuleSet.error.code).toBe('INVALID_RULE_SET');
    }

    const invalidTargetScore = createGame(
      {
        ...createBaseConfig(),
        targetScore: 30 as unknown as typeof TARGET_SCORE,
      },
      deck,
    );
    expect(invalidTargetScore.ok).toBe(false);
    if (!invalidTargetScore.ok) {
      expect(invalidTargetScore.error.code).toBe('INVALID_RULE_SET');
    }

    // Verifica que no se usó Suit en falso en el archivo
    const validSuitsCheck: Suit = 'ESPADAS';
    expect(validSuitsCheck).toBe('ESPADAS');
  });
});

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

describe('T013 — dealNextHand (alternancia mano/repartidor), corte a 15 y forfeitMatch (DR-05)', () => {
  it('expone las firmas exactas de dealNextHand y forfeitMatch esperadas en SPEC-001', () => {
    expectTypeOf(dealNextHand).parameters.toEqualTypeOf<[GameState, readonly Card[]]>();
    expectTypeOf(dealNextHand).returns.toEqualTypeOf<CommandResult>();

    expectTypeOf(forfeitMatch).parameters.toEqualTypeOf<[GameState, UserId]>();
    expectTypeOf(forfeitMatch).returns.toEqualTypeOf<CommandResult>();
  });

  it('alterna manoUserId y dealerUserId, reinicia estado de mano e incrementa handIndex en dealNextHand', () => {
    const startRes = createGame(
      createBaseConfig({ firstManoUserId: 'user-a' }),
      buildDeckWithHands(
        [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('1_ESPADAS')],
        [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')],
      ),
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    // Mano 0: Envido rechazado (1 pt para A), Truco aceptado y FOLD_HAND de B (2 pts para A -> 3-0)
    const envido = applyCommand(deepFreeze(startRes.state), 'user-a', { type: 'CALL_ENVIDO' });
    expect(envido.ok).toBe(true);
    if (!envido.ok) return;

    const declineEnvido = applyCommand(deepFreeze(envido.nextState), 'user-b', {
      type: 'DECLINE',
    });
    expect(declineEnvido.ok).toBe(true);
    if (!declineEnvido.ok) return;

    const truco = applyCommand(deepFreeze(declineEnvido.nextState), 'user-a', {
      type: 'CALL_TRUCO',
    });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    const acceptTruco = applyCommand(deepFreeze(truco.nextState), 'user-b', { type: 'ACCEPT' });
    expect(acceptTruco.ok).toBe(true);
    if (!acceptTruco.ok) return;

    const playA = applyCommand(deepFreeze(acceptTruco.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(playA.ok).toBe(true);
    if (!playA.ok) return;

    const foldB = applyCommand(deepFreeze(playA.nextState), 'user-b', { type: 'FOLD_HAND' });
    expect(foldB.ok).toBe(true);
    if (!foldB.ok) return;

    expect(foldB.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(foldB.nextState.scores).toEqual({ 'user-a': 3, 'user-b': 0 });

    // Mano 1: se reparte un nuevo mazo -> alterna mano a user-b y repartidor a user-a
    const deckHand1 = deepFreeze([...createDeck()].reverse());
    const hand1 = dealNextHand(deepFreeze(foldB.nextState), deckHand1);
    expect(hand1.ok).toBe(true);
    if (!hand1.ok) return;

    const s1 = hand1.nextState;
    expect(s1.handIndex).toBe(1);
    expect(s1.manoUserId).toBe('user-b');
    expect(s1.dealerUserId).toBe('user-a');
    expect(s1.scores).toEqual({ 'user-a': 3, 'user-b': 0 });
    expect(s1.ruleSetVersion).toBe(RULE_SET_VERSION);
    expect(s1.status).toBe('ACTIVE');

    expect(s1.currentHand.phase).toBe('AWAITING_ACTION');
    expect(s1.currentHand.cardTurnUserId).toBe('user-b');
    expect(s1.currentHand.trucoLevel).toBe(1);
    expect(s1.currentHand.trucoRaiseOwnerUserId).toBeUndefined();
    expect(s1.currentHand.envidoResolved).toBe(false);
    expect(s1.currentHand.tricks).toEqual([]);
    expect(s1.currentHand.pendingChallenge).toBeUndefined();
    expect(s1.currentHand.suspendedChallenge).toBeUndefined();

    const dealtB = s1.currentHand.originalHands['user-b'];
    const dealtA = s1.currentHand.originalHands['user-a'];
    expect(dealtB).toHaveLength(3);
    expect(dealtA).toHaveLength(3);
    const dealtIds = new Set([...(dealtB ?? []), ...(dealtA ?? [])].map((c) => c.id));
    expect(dealtIds.size).toBe(6);

    // No se persisten las 34 cartas sobrantes del nuevo mazo
    const serializedHand1 = JSON.stringify(s1);
    for (const discarded of deckHand1.filter((c) => !dealtIds.has(c.id))) {
      expect(serializedHand1).not.toContain(`"${discarded.id}"`);
    }

    expect(hand1.events).toEqual([
      {
        type: 'HandDealt',
        handIndex: 1,
        manoUserId: 'user-b',
        dealerUserId: 'user-a',
        dealtHands: {
          'user-b': dealtB,
          'user-a': dealtA,
        },
      },
    ]);

    // Cierra mano 1 y verifica que en mano 2 vuelve a alternar a user-a como mano
    const foldHand1 = applyCommand(deepFreeze(s1), 'user-b', { type: 'FOLD_HAND' });
    expect(foldHand1.ok).toBe(true);
    if (!foldHand1.ok) return;

    const hand2 = dealNextHand(deepFreeze(foldHand1.nextState), createDeck());
    expect(hand2.ok).toBe(true);
    if (!hand2.ok) return;

    expect(hand2.nextState.handIndex).toBe(2);
    expect(hand2.nextState.manoUserId).toBe('user-a');
    expect(hand2.nextState.dealerUserId).toBe('user-b');
  });

  it('rechaza dealNextHand si la mano no terminó, si el mazo es inválido o si la partida finalizó', () => {
    const startRes = createGame(createBaseConfig(), createDeck());
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    // Mano en curso (AWAITING_ACTION)
    const activeDeal = dealNextHand(deepFreeze(startRes.state), createDeck());
    expect(activeDeal.ok).toBe(false);
    if (!activeDeal.ok) expect(activeDeal.error.code).toBe('INVALID_PHASE');

    // Mano finalizada pero mazo inválido
    const folded = applyCommand(deepFreeze(startRes.state), 'user-a', { type: 'FOLD_HAND' });
    expect(folded.ok).toBe(true);
    if (!folded.ok) return;

    const badDeckDeal = dealNextHand(deepFreeze(folded.nextState), createDeck().slice(0, 39));
    expect(badDeckDeal.ok).toBe(false);
    if (!badDeckDeal.ok) expect(badDeckDeal.error.code).toBe('INVALID_DECK');

    // Partida finalizada por puntaje (15)
    const at14: GameState = deepFreeze({
      ...folded.nextState,
      scores: { 'user-a': 14, 'user-b': 15 },
      status: 'FINISHED',
      winnerUserId: 'user-b',
      finishReason: 'SCORE_REACHED',
    });

    const finishedDeal = dealNextHand(at14, createDeck());
    expect(finishedDeal.ok).toBe(false);
    if (!finishedDeal.ok) expect(finishedDeal.error.code).toBe('MATCH_ALREADY_FINISHED');
  });

  it('corta de inmediato en partido 14–x tanto por Envido como por baza sin admitir dealNextHand', () => {
    // Caso 1: 14-12, corte por Envido (DR-03)
    const base1 = createGame(
      createBaseConfig(),
      buildDeckWithHands(
        [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('4_COPAS')],
        [getCard('5_OROS'), getCard('12_OROS'), getCard('6_COPAS')],
      ),
    );
    expect(base1.ok).toBe(true);
    if (!base1.ok) return;

    const state14Envido: GameState = deepFreeze({
      ...base1.state,
      scores: { 'user-a': 14, 'user-b': 12 },
    });

    const e = applyCommand(state14Envido, 'user-a', { type: 'CALL_ENVIDO' });
    expect(e.ok).toBe(true);
    if (!e.ok) return;

    const acc = applyCommand(deepFreeze(e.nextState), 'user-b', { type: 'ACCEPT' });
    expect(acc.ok).toBe(true);
    if (!acc.ok) return;

    expect(acc.nextState.status).toBe('FINISHED');
    expect(acc.nextState.scores['user-a']).toBe(16);
    expect(acc.events.filter((ev) => ev.type === 'MatchFinished')).toHaveLength(1);
    expect(dealNextHand(deepFreeze(acc.nextState), createDeck()).ok).toBe(false);

    // Caso 2: 14-11, corte por baza (A-A)
    const base2 = createGame(
      createBaseConfig(),
      buildDeckWithHands(
        [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
        [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')],
      ),
    );
    expect(base2.ok).toBe(true);
    if (!base2.ok) return;

    let state14Trick: GameState = deepFreeze({
      ...base2.state,
      scores: { 'user-a': 14, 'user-b': 11 },
    });

    for (const [actor, cardId] of [
      ['user-a', '1_ESPADAS'],
      ['user-b', '4_OROS'],
      ['user-a', '7_ESPADAS'],
      ['user-b', '5_BASTOS'],
    ] as const) {
      const res = applyCommand(deepFreeze(state14Trick), actor, { type: 'PLAY_CARD', cardId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state14Trick = res.nextState;
    }

    expect(state14Trick.status).toBe('FINISHED');
    expect(state14Trick.winnerUserId).toBe('user-a');
    expect(state14Trick.scores).toEqual({ 'user-a': 15, 'user-b': 11 });
    expect(dealNextHand(deepFreeze(state14Trick), createDeck()).ok).toBe(false);
  });

  it('forfeitMatch pasa a ABANDONED, emite MatchFinished único y bloquea acciones futuras (DR-05, AC-011)', () => {
    const startRes = createGame(createBaseConfig(), createDeck());
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    // Incluso con un canto pendiente y marcador 6-4
    const withTruco = applyCommand(
      deepFreeze({ ...startRes.state, scores: { 'user-a': 6, 'user-b': 4 } }),
      'user-a',
      { type: 'CALL_TRUCO' },
    );
    expect(withTruco.ok).toBe(true);
    if (!withTruco.ok) return;

    const forfeited = forfeitMatch(deepFreeze(withTruco.nextState), 'user-a');
    expect(forfeited.ok).toBe(true);
    if (!forfeited.ok) return;

    expect(forfeited.nextState.status).toBe('ABANDONED');
    expect(forfeited.nextState.winnerUserId).toBe('user-b');
    expect(forfeited.nextState.finishReason).toBe('ABANDONED');
    expect(forfeited.nextState.scores).toEqual({ 'user-a': 6, 'user-b': 4 });
    expect(forfeited.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(forfeited.nextState.currentHand.pendingChallenge).toBeUndefined();
    expect(forfeited.nextState.currentHand.suspendedChallenge).toBeUndefined();
    expect(forfeited.events).toEqual([
      {
        type: 'MatchFinished',
        winnerUserId: 'user-b',
        scores: { 'user-a': 6, 'user-b': 4 },
        reason: 'ABANDONED',
        ruleSetVersion: RULE_SET_VERSION,
      },
    ]);
    expect(JSON.parse(JSON.stringify(forfeited))).toEqual(forfeited);

    // Bloquea un segundo forfeitMatch, dealNextHand y applyCommand
    const secondForfeit = forfeitMatch(deepFreeze(forfeited.nextState), 'user-b');
    expect(secondForfeit.ok).toBe(false);
    if (!secondForfeit.ok) expect(secondForfeit.error.code).toBe('MATCH_ALREADY_FINISHED');

    const dealAfterForfeit = dealNextHand(deepFreeze(forfeited.nextState), createDeck());
    expect(dealAfterForfeit.ok).toBe(false);
    if (!dealAfterForfeit.ok) expect(dealAfterForfeit.error.code).toBe('MATCH_ALREADY_FINISHED');

    const cmdAfterForfeit = applyCommand(deepFreeze(forfeited.nextState), 'user-b', {
      type: 'ACCEPT',
    });
    expect(cmdAfterForfeit.ok).toBe(false);
    if (!cmdAfterForfeit.ok) expect(cmdAfterForfeit.error.code).toBe('MATCH_ALREADY_FINISHED');

    // Rechaza jugador ajeno a la partida sin mutar estado
    const unknownForfeit = forfeitMatch(deepFreeze(startRes.state), 'intruder');
    expect(unknownForfeit.ok).toBe(false);
    if (!unknownForfeit.ok) expect(unknownForfeit.error.code).toBe('INVALID_PLAYER');
  });
});
