import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, GameConfig, GameState, PlayerGameView, UserId } from '../index.js';
import {
  applyCommand,
  createDeck,
  createGame,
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

function createProjectionMatch(scores?: Readonly<Record<UserId, number>>): GameState {
  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['secret-user-a', 'secret-user-b'],
    firstManoUserId: 'secret-user-a',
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

function assertNoOpponentSecrets(
  state: GameState,
  viewerUserId: UserId,
  view: PlayerGameView,
): void {
  const opponentUserId =
    state.participants[0] === viewerUserId ? state.participants[1] : state.participants[0];
  const serialized = JSON.stringify(view);

  expect(serialized).not.toContain(state.participants[0]);
  expect(serialized).not.toContain(state.participants[1]);

  const unplayedOpponentCards = state.currentHand.remainingHands[opponentUserId] ?? [];
  for (const hiddenCard of unplayedOpponentCards) {
    expect(serialized).not.toContain(`"${hiddenCard.id}"`);
  }
}

describe('T015 — Proyección por jugador projectPlayerView (AC-009, FR-014)', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(projectPlayerView).parameters.toEqualTypeOf<[GameState, UserId]>();
    expectTypeOf(projectPlayerView).returns.toEqualTypeOf<PlayerGameView>();
  });

  it('expone solo ownCards, mesa pública, puntajes y legalCommands sin filtrar cartas del rival (AC-009)', () => {
    const state = createProjectionMatch({ 'secret-user-a': 4, 'secret-user-b': 7 });

    const viewA = projectPlayerView(state, 'secret-user-a');
    const viewB = projectPlayerView(state, 'secret-user-b');

    assertNoOpponentSecrets(state, 'secret-user-a', viewA);
    assertNoOpponentSecrets(state, 'secret-user-b', viewB);

    expect(viewA).toEqual({
      ruleSetVersion: RULE_SET_VERSION,
      targetScore: 15,
      status: 'ACTIVE',
      handIndex: 0,
      selfSeat: 0,
      manoSeat: 0,
      dealerSeat: 1,
      scores: { self: 4, opponent: 7 },
      phase: 'AWAITING_ACTION',
      trucoLevel: 1,
      envidoResolved: false,
      ownCards: [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
      opponentCardCount: 3,
      playedCards: [],
      tricks: [],
      currentTurnSeat: 0,
      legalCommands: getLegalCommands(state, 'secret-user-a'),
    });

    expect(viewB).toEqual({
      ruleSetVersion: RULE_SET_VERSION,
      targetScore: 15,
      status: 'ACTIVE',
      handIndex: 0,
      selfSeat: 1,
      manoSeat: 0,
      dealerSeat: 1,
      scores: { self: 7, opponent: 4 },
      phase: 'AWAITING_ACTION',
      trucoLevel: 1,
      envidoResolved: false,
      ownCards: [getCard('4_OROS'), getCard('5_BASTOS'), getCard('1_BASTOS')],
      opponentCardCount: 3,
      playedCards: [],
      tricks: [],
      currentTurnSeat: 0,
      legalCommands: [],
    });

    expect(viewA).not.toEqual(viewB);
    expect(JSON.parse(JSON.stringify(viewA))).toEqual(viewA);
    expect(JSON.parse(JSON.stringify(viewB))).toEqual(viewB);
  });

  it('proyecta cartas jugadas en mesa manteniendo ocultas las cartas restantes del rival', () => {
    const start = createProjectionMatch();

    // A juega 1_ESPADAS -> B juega 4_OROS (gana A baza 0)
    const r1 = applyCommand(start, 'secret-user-a', { type: 'PLAY_CARD', cardId: '1_ESPADAS' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = applyCommand(deepFreeze(r1.nextState), 'secret-user-b', {
      type: 'PLAY_CARD',
      cardId: '4_OROS',
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    const s2 = deepFreeze(r2.nextState);
    const viewA = projectPlayerView(s2, 'secret-user-a');
    const viewB = projectPlayerView(s2, 'secret-user-b');

    assertNoOpponentSecrets(s2, 'secret-user-a', viewA);
    assertNoOpponentSecrets(s2, 'secret-user-b', viewB);

    expect(viewA.ownCards).toEqual([getCard('7_ESPADAS'), getCard('4_COPAS')]);
    expect(viewA.opponentCardCount).toBe(2);
    expect(viewA.playedCards).toEqual([
      { trickIndex: 0, actorSeat: 0, card: getCard('1_ESPADAS') },
      { trickIndex: 0, actorSeat: 1, card: getCard('4_OROS') },
    ]);
    expect(viewA.tricks).toEqual([
      {
        trickIndex: 0,
        leadSeat: 0,
        plays: [
          { actorSeat: 0, card: getCard('1_ESPADAS') },
          { actorSeat: 1, card: getCard('4_OROS') },
        ],
        outcome: { kind: 'WINNER', winnerSeat: 0 },
      },
    ]);
    expect(viewB.ownCards).toEqual([getCard('5_BASTOS'), getCard('1_BASTOS')]);
    expect(viewB.opponentCardCount).toBe(2);
  });

  it('proyecta desafíos pendientes y suspendidos con asientos públicos y omite currentTurnSeat fuera de AWAITING_ACTION', () => {
    const start = createProjectionMatch();

    const truco = applyCommand(start, 'secret-user-a', { type: 'CALL_TRUCO' });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    const envidoFirst = applyCommand(deepFreeze(truco.nextState), 'secret-user-b', {
      type: 'CALL_ENVIDO',
    });
    expect(envidoFirst.ok).toBe(true);
    if (!envidoFirst.ok) return;

    const suspendedState = deepFreeze(envidoFirst.nextState);
    const viewA = projectPlayerView(suspendedState, 'secret-user-a');
    const viewB = projectPlayerView(suspendedState, 'secret-user-b');

    assertNoOpponentSecrets(suspendedState, 'secret-user-a', viewA);
    assertNoOpponentSecrets(suspendedState, 'secret-user-b', viewB);

    expect(viewA.currentTurnSeat).toBeUndefined();
    expect(viewA.pendingChallenge).toEqual({
      kind: 'ENVIDO',
      sequence: ['ENVIDO'],
      callerSeat: 1,
      responderSeat: 0,
    });
    expect(viewA.suspendedChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 2,
      callerSeat: 0,
      responderSeat: 1,
    });
    expect(viewA.legalCommands).toEqual(getLegalCommands(suspendedState, 'secret-user-a'));
    expect(viewB.legalCommands).toEqual([]);
  });

  it('proyecta publicResult al finalizar por puntaje o abandono sin currentTurnSeat ni comandos legales', () => {
    const start = createProjectionMatch({ 'secret-user-a': 14, 'secret-user-b': 10 });

    const truco = applyCommand(start, 'secret-user-a', { type: 'CALL_TRUCO' });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    const finished = applyCommand(deepFreeze(truco.nextState), 'secret-user-b', {
      type: 'DECLINE',
    });
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;

    const viewFinishedA = projectPlayerView(deepFreeze(finished.nextState), 'secret-user-a');
    expect(viewFinishedA.status).toBe('FINISHED');
    expect(viewFinishedA.currentTurnSeat).toBeUndefined();
    expect(viewFinishedA.legalCommands).toEqual([]);
    expect(viewFinishedA.publicResult).toEqual({ winnerSeat: 0, reason: 'SCORE_REACHED' });

    const forfeited = forfeitMatch(createProjectionMatch(), 'secret-user-a');
    expect(forfeited.ok).toBe(true);
    if (!forfeited.ok) return;

    const viewAbandonedB = projectPlayerView(deepFreeze(forfeited.nextState), 'secret-user-b');
    expect(viewAbandonedB.status).toBe('ABANDONED');
    expect(viewAbandonedB.publicResult).toEqual({ winnerSeat: 1, reason: 'ABANDONED' });
    expect(viewAbandonedB.legalCommands).toEqual([]);
  });

  it('rechaza espectador ajeno a la partida sin filtrar información privada', () => {
    const start = createProjectionMatch();

    let caughtError: Error | undefined;
    try {
      projectPlayerView(start, 'outsider-user');
    } catch (error) {
      caughtError = error as Error;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError?.message).not.toContain('secret-user-a');
    expect(caughtError?.message).not.toContain('secret-user-b');
    expect(caughtError?.message).not.toContain('1_ESPADAS');
  });
});
