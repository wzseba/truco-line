import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, CreateGameResult, GameConfig, Suit } from '../index.js';
import { createDeck, createGame, RULE_SET_VERSION, TARGET_SCORE } from '../index.js';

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
