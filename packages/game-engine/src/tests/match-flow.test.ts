import { describe, expect, it } from 'vitest';
import type { Card, DomainEvent, GameCommand, GameConfig, GameState, UserId } from '../index.js';
import {
  applyCommand,
  createDeck,
  createGame,
  dealNextHand,
  forfeitMatch,
  getLegalCommands,
  projectPlayerView,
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

function assertViewsPrivate(state: GameState): void {
  const [p0, p1] = state.participants;
  const view0 = projectPlayerView(state, p0);
  const view1 = projectPlayerView(state, p1);

  const hidden1 = state.currentHand.remainingHands[p1] ?? [];
  const hidden0 = state.currentHand.remainingHands[p0] ?? [];
  const serialized0 = JSON.stringify(view0);
  const serialized1 = JSON.stringify(view1);

  for (const card of hidden1) {
    expect(serialized0).not.toContain(`"${card.id}"`);
  }
  for (const card of hidden0) {
    expect(serialized1).not.toContain(`"${card.id}"`);
  }
}

class MatchDriver {
  public state: GameState;
  public readonly events: DomainEvent[] = [];

  constructor(config: GameConfig, initialDeck: readonly Card[]) {
    const created = createGame(deepFreeze(config), deepFreeze(initialDeck));
    expect(created.ok).toBe(true);
    if (!created.ok) {
      throw new Error(`${created.error.code}: ${created.error.message}`);
    }
    this.state = deepFreeze(created.state);
    this.events.push(...created.events);
    assertViewsPrivate(this.state);
  }

  public act(actor: UserId, command: GameCommand): this {
    const legal = getLegalCommands(this.state, actor);
    expect(legal).toContainEqual(command);

    const res = applyCommand(this.state, actor, deepFreeze(command));
    expect(res.ok, `Fallo inesperado para ${actor}: ${command.type}`).toBe(true);
    if (!res.ok) {
      throw new Error(`${res.error.code}: ${res.error.message}`);
    }

    this.state = deepFreeze(res.nextState);
    this.events.push(...res.events);
    assertViewsPrivate(this.state);
    return this;
  }

  public dealNext(
    manoCards: readonly [Card, Card, Card],
    dealerCards: readonly [Card, Card, Card],
  ): this {
    const deck = buildDeckWithHands(manoCards, dealerCards);
    const res = dealNextHand(this.state, deepFreeze(deck));
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error(`${res.error.code}: ${res.error.message}`);
    }

    this.state = deepFreeze(res.nextState);
    this.events.push(...res.events);
    assertViewsPrivate(this.state);
    return this;
  }

  public forfeit(forfeitingUserId: UserId): this {
    const res = forfeitMatch(this.state, forfeitingUserId);
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error(`${res.error.code}: ${res.error.message}`);
    }

    this.state = deepFreeze(res.nextState);
    this.events.push(...res.events);
    assertViewsPrivate(this.state);
    return this;
  }
}

const DEFAULT_CONFIG: GameConfig = {
  ruleSetVersion: RULE_SET_VERSION,
  targetScore: TARGET_SCORE,
  participants: ['user-a', 'user-b'],
  firstManoUserId: 'user-a',
};

describe('T017 — Secuencias completas de partidas multi-mano sin UI', () => {
  it('Escenario 1: partida completa multi-mano hasta 15 puntos con pardas, empate de Envido y Vale cuatro', () => {
    // Mano 0 (mano = user-a): parda en 1ra, gana B en 2da con Truco aceptado (0-2)
    const match = new MatchDriver(
      DEFAULT_CONFIG,
      buildDeckWithHands(
        [getCard('3_ESPADAS'), getCard('4_COPAS'), getCard('6_COPAS')],
        [getCard('3_OROS'), getCard('1_BASTOS'), getCard('5_OROS')],
      ),
    );

    match
      .act('user-a', { type: 'PLAY_CARD', cardId: '3_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '3_OROS' }) // parda -> vuelve a salir A
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '1_BASTOS' }); // P-B -> 2 pts a B

    expect(match.state.scores).toEqual({ 'user-a': 0, 'user-b': 2 });
    expect(match.state.currentHand.phase).toBe('HAND_FINISHED');

    // Mano 1 (mano = user-b): empate de Envido ganado por B (28 vs 28 -> +2 B) + Vale cuatro ganado por A (+4 A) => 4-4
    match.dealNext(
      [getCard('7_OROS'), getCard('1_OROS'), getCard('5_BASTOS')], // mano B: 28 envido
      [getCard('6_COPAS'), getCard('2_COPAS'), getCard('1_ESPADAS')], // pie A: 28 envido
    );
    expect(match.state.manoUserId).toBe('user-b');
    expect(match.state.handIndex).toBe(1);

    match
      .act('user-b', { type: 'CALL_ENVIDO' })
      .act('user-a', { type: 'ACCEPT' }) // 28 vs 28 -> gana mano B (+2) => 0-4
      .act('user-b', { type: 'PLAY_CARD', cardId: '5_BASTOS' })
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'CALL_RETRUCO' })
      .act('user-a', { type: 'CALL_VALE_CUATRO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' }) // gana A baza 0
      .act('user-a', { type: 'PLAY_CARD', cardId: '6_COPAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '7_OROS' }) // gana B baza 1
      .act('user-b', { type: 'PLAY_CARD', cardId: '1_OROS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '2_COPAS' }); // A-B-A -> gana A (+4) => 4-4

    expect(match.state.scores).toEqual({ 'user-a': 4, 'user-b': 4 });

    // Mano 2 (mano = user-a): A tira 1ra carta, B abre Envido, A re-sube Real Envido (+5 A), A gana Truco (+2 A) => 11-4
    match.dealNext(
      [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('1_ESPADAS')], // 33 envido
      [getCard('7_OROS'), getCard('12_OROS'), getCard('4_BASTOS')], // 27 envido
    );

    match
      .act('user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' })
      .act('user-b', { type: 'CALL_ENVIDO' })
      .act('user-a', { type: 'CALL_REAL_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' }) // 33 vs 27 -> +5 A => 9-4
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_BASTOS' }) // gana A baza 0
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '7_OROS' }); // A-A -> +2 A => 11-4

    expect(match.state.scores).toEqual({ 'user-a': 11, 'user-b': 4 });

    // Mano 3 (mano = user-b): Retruco ganado por A (+3 A) => 14-4
    match.dealNext(
      [getCard('4_OROS'), getCard('5_OROS'), getCard('6_OROS')],
      [getCard('1_ESPADAS'), getCard('1_BASTOS'), getCard('7_ESPADAS')],
    );

    match
      .act('user-b', { type: 'CALL_TRUCO' })
      .act('user-a', { type: 'CALL_RETRUCO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_OROS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_BASTOS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '5_OROS' });

    expect(match.state.scores).toEqual({ 'user-a': 14, 'user-b': 4 });

    // Mano 4 (mano = user-a): A gana la mano (+1) y alcanza 15 puntos exactos
    match.dealNext(
      [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );

    match
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_OROS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '5_BASTOS' });

    expect(match.state.status).toBe('FINISHED');
    expect(match.state.winnerUserId).toBe('user-a');
    expect(match.state.finishReason).toBe('SCORE_REACHED');
    expect(match.state.scores).toEqual({ 'user-a': 15, 'user-b': 4 });
    expect(match.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
    expect(getLegalCommands(match.state, 'user-a')).toEqual([]);
    expect(getLegalCommands(match.state, 'user-b')).toEqual([]);
  });

  it('Escenario 2: partida multi-mano definida por «Envido está primero» y corte por Falta Envido', () => {
    // Mano 0: A gana Envido+Real Envido+Falta rechazado (+5) y luego B gana por FOLD_HAND con Truco (+2) => 5-2
    const match = new MatchDriver(
      DEFAULT_CONFIG,
      buildDeckWithHands(
        [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('4_COPAS')],
        [getCard('5_OROS'), getCard('12_OROS'), getCard('1_BASTOS')],
      ),
    );

    match
      .act('user-a', { type: 'CALL_ENVIDO' })
      .act('user-b', { type: 'CALL_REAL_ENVIDO' })
      .act('user-a', { type: 'CALL_FALTA_ENVIDO' })
      .act('user-b', { type: 'DECLINE' }) // +5 A => 5-0
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'FOLD_HAND' }); // +2 B => 5-2

    expect(match.state.scores).toEqual({ 'user-a': 5, 'user-b': 2 });

    // Mano 1 (mano = user-b): B canta Truco -> A antepone Envido -> gana B (+2) -> retoma Truco -> A rechaza (+1 B) => 5-5
    match.dealNext(
      [getCard('7_OROS'), getCard('2_OROS'), getCard('4_COPAS')], // B: 29
      [getCard('5_BASTOS'), getCard('12_BASTOS'), getCard('6_ESPADAS')], // A: 25
    );

    match
      .act('user-b', { type: 'CALL_TRUCO' })
      .act('user-a', { type: 'CALL_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' }) // +2 B => 5-4, retoma Truco con A
      .act('user-a', { type: 'DECLINE' }); // +1 B => 5-5

    expect(match.state.scores).toEqual({ 'user-a': 5, 'user-b': 5 });

    // Mano 2 (mano = user-a): A gana Envido (+2) y Truco rechazado (+1) => 8-5
    match.dealNext(
      [getCard('7_ESPADAS'), getCard('5_ESPADAS'), getCard('4_COPAS')], // A: 32
      [getCard('4_OROS'), getCard('6_OROS'), getCard('1_BASTOS')], // B: 30
    );

    match
      .act('user-a', { type: 'CALL_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' }) // +2 A => 7-5
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'DECLINE' }); // +1 A => 8-5

    expect(match.state.scores).toEqual({ 'user-a': 8, 'user-b': 5 });

    // Mano 3 (mano = user-b): B canta Truco -> A antepone Falta Envido (15 - 8 = 7 pts) -> B acepta y gana A => 15-5
    match.dealNext(
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')], // B: 6
      [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('1_OROS')], // A: 33
    );

    match
      .act('user-b', { type: 'CALL_TRUCO' })
      .act('user-a', { type: 'CALL_FALTA_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' });

    expect(match.state.status).toBe('FINISHED');
    expect(match.state.winnerUserId).toBe('user-a');
    expect(match.state.finishReason).toBe('SCORE_REACHED');
    expect(match.state.scores).toEqual({ 'user-a': 15, 'user-b': 5 });
    expect(match.state.currentHand.suspendedChallenge).toBeUndefined();
    expect(match.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
    expect(projectPlayerView(match.state, 'user-a').publicResult).toEqual({
      winnerSeat: 0,
      reason: 'SCORE_REACHED',
    });
  });

  it('Escenario 3: partida cerrada con triple parda (PPP) y remontada 14-14 hasta 15-14', () => {
    const match = new MatchDriver(
      DEFAULT_CONFIG,
      buildDeckWithHands(
        [getCard('3_ESPADAS'), getCard('2_ESPADAS'), getCard('12_ESPADAS')],
        [getCard('3_BASTOS'), getCard('2_BASTOS'), getCard('12_BASTOS')],
      ),
    );

    // Mano 0 (mano = user-a): triple parda -> +1 A => 1-0
    match
      .act('user-a', { type: 'PLAY_CARD', cardId: '3_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '3_BASTOS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '2_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '2_BASTOS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '12_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '12_BASTOS' });
    expect(match.state.scores).toEqual({ 'user-a': 1, 'user-b': 0 });

    // Mano 1 (mano = user-b): B gana Envido+Envido+Real Envido (+7) y Truco (+2) => 1-9
    match.dealNext(
      [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('1_ESPADAS')], // B: 33
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')], // A: 6
    );
    match
      .act('user-b', { type: 'CALL_ENVIDO' })
      .act('user-a', { type: 'CALL_ENVIDO' })
      .act('user-b', { type: 'CALL_REAL_ENVIDO' })
      .act('user-a', { type: 'ACCEPT' })
      .act('user-b', { type: 'CALL_TRUCO' })
      .act('user-a', { type: 'ACCEPT' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '4_OROS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '7_ESPADAS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '5_BASTOS' });
    expect(match.state.scores).toEqual({ 'user-a': 1, 'user-b': 9 });

    // Mano 2 (mano = user-a): A gana Envido+Envido+Real Envido (+7) y Retruco (+3) => 11-9
    match.dealNext(
      [getCard('7_OROS'), getCard('6_OROS'), getCard('1_ESPADAS')],
      [getCard('4_COPAS'), getCard('5_BASTOS'), getCard('6_COPAS')],
    );
    match
      .act('user-a', { type: 'CALL_ENVIDO' })
      .act('user-b', { type: 'CALL_ENVIDO' })
      .act('user-a', { type: 'CALL_REAL_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'CALL_RETRUCO' })
      .act('user-a', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_COPAS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '7_OROS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '5_BASTOS' });
    expect(match.state.scores).toEqual({ 'user-a': 11, 'user-b': 9 });

    // Mano 3 (mano = user-b): B gana Envido+Real Envido (+5) => 11-14
    match.dealNext(
      [getCard('7_ESPADAS'), getCard('6_ESPADAS'), getCard('4_COPAS')],
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('1_ESPADAS')],
    );
    match
      .act('user-b', { type: 'CALL_ENVIDO' })
      .act('user-a', { type: 'CALL_REAL_ENVIDO' })
      .act('user-b', { type: 'ACCEPT' }) // 11-14
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_COPAS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' }) // gana A baza 0
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'CALL_RETRUCO' })
      .act('user-a', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '4_OROS' })
      .act('user-b', { type: 'FOLD_HAND' }); // +3 A => 14-14

    expect(match.state.scores).toEqual({ 'user-a': 14, 'user-b': 14 });
    expect(match.state.status).toBe('ACTIVE');

    // Mano 4 (mano = user-a): en 14-14, B canta Falta Envido (vale 1 punto por DR-02) y gana B -> 14-15
    match.dealNext(
      [getCard('4_COPAS'), getCard('5_OROS'), getCard('6_BASTOS')], // A: 6
      [getCard('7_ESPADAS'), getCard('12_ESPADAS'), getCard('1_BASTOS')], // B: 27
    );
    match
      .act('user-a', { type: 'PLAY_CARD', cardId: '4_COPAS' })
      .act('user-b', { type: 'CALL_FALTA_ENVIDO' })
      .act('user-a', { type: 'ACCEPT' });

    expect(match.state.status).toBe('FINISHED');
    expect(match.state.winnerUserId).toBe('user-b');
    expect(match.state.scores).toEqual({ 'user-a': 14, 'user-b': 15 });
    expect(match.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
  });

  it('Escenario 4: partida multi-mano finalizada por abandono tras desconexión (DR-05, AC-011)', () => {
    const match = new MatchDriver(
      DEFAULT_CONFIG,
      buildDeckWithHands(
        [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
        [getCard('4_OROS'), getCard('5_BASTOS'), getCard('6_COPAS')],
      ),
    );

    // Mano 0 completa (2-0 a favor de user-a)
    match
      .act('user-a', { type: 'CALL_TRUCO' })
      .act('user-b', { type: 'ACCEPT' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '4_OROS' })
      .act('user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' })
      .act('user-b', { type: 'PLAY_CARD', cardId: '5_BASTOS' });

    expect(match.state.scores).toEqual({ 'user-a': 2, 'user-b': 0 });

    // Mano 1 en progreso con carta jugada y Truco pendiente -> user-a se desconecta y vence plazo de gracia
    match.dealNext(
      [getCard('1_BASTOS'), getCard('3_OROS'), getCard('2_COPAS')],
      [getCard('7_OROS'), getCard('12_ESPADAS'), getCard('4_ESPADAS')],
    );
    match
      .act('user-b', { type: 'PLAY_CARD', cardId: '1_BASTOS' })
      .act('user-a', { type: 'CALL_TRUCO' })
      .forfeit('user-a');

    expect(match.state.status).toBe('ABANDONED');
    expect(match.state.winnerUserId).toBe('user-b');
    expect(match.state.finishReason).toBe('ABANDONED');
    expect(match.state.scores).toEqual({ 'user-a': 2, 'user-b': 0 });
    expect(match.events.filter((e) => e.type === 'MatchFinished')).toEqual([
      {
        type: 'MatchFinished',
        winnerUserId: 'user-b',
        scores: { 'user-a': 2, 'user-b': 0 },
        reason: 'ABANDONED',
        ruleSetVersion: RULE_SET_VERSION,
      },
    ]);

    const viewB = projectPlayerView(match.state, 'user-b');
    expect(viewB.status).toBe('ABANDONED');
    expect(viewB.publicResult).toEqual({ winnerSeat: 1, reason: 'ABANDONED' });
    expect(viewB.legalCommands).toEqual([]);

    const dealBlocked = dealNextHand(match.state, createDeck());
    expect(dealBlocked.ok).toBe(false);
    if (!dealBlocked.ok) expect(dealBlocked.error.code).toBe('MATCH_ALREADY_FINISHED');

    const cmdBlocked = applyCommand(match.state, 'user-b', { type: 'ACCEPT' });
    expect(cmdBlocked.ok).toBe(false);
    if (!cmdBlocked.ok) expect(cmdBlocked.error.code).toBe('MATCH_ALREADY_FINISHED');
  });
});
