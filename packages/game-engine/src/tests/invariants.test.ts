import { describe, expect, it } from 'vitest';
import type {
  Card,
  CommandResult,
  DomainEvent,
  GameCommand,
  GameConfig,
  GameState,
  UserId,
} from '../index.js';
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

function assertStateInvariants(state: GameState, allEvents: readonly DomainEvent[]): void {
  const [p0, p1] = state.participants;

  // Invariante 5: serializable JSON puro
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  expect(JSON.parse(JSON.stringify(allEvents))).toEqual(allEvents);

  // Invariante 2: score >= 0 y consistente con la suma de PointsAwarded
  const score0 = state.scores[p0] ?? -1;
  const score1 = state.scores[p1] ?? -1;
  expect(score0).toBeGreaterThanOrEqual(0);
  expect(score1).toBeGreaterThanOrEqual(0);

  const eventSum: Record<UserId, number> = { [p0]: 0, [p1]: 0 };
  for (const event of allEvents) {
    if (event.type === 'PointsAwarded') {
      eventSum[event.beneficiaryUserId] = (eventSum[event.beneficiaryUserId] ?? 0) + event.points;
    }
  }
  expect(state.scores).toEqual(eventSum);

  // Invariante 1: 3 cartas originales por jugador, conteos consistentes y sin duplicados
  const orig0 = state.currentHand.originalHands[p0] ?? [];
  const orig1 = state.currentHand.originalHands[p1] ?? [];
  const rem0 = state.currentHand.remainingHands[p0] ?? [];
  const rem1 = state.currentHand.remainingHands[p1] ?? [];
  expect(orig0).toHaveLength(3);
  expect(orig1).toHaveLength(3);

  const played0 = state.currentHand.tricks.flatMap((t) =>
    t.plays.filter((p) => p.actorUserId === p0).map((p) => p.card),
  );
  const played1 = state.currentHand.tricks.flatMap((t) =>
    t.plays.filter((p) => p.actorUserId === p1).map((p) => p.card),
  );
  expect(rem0.length + played0.length).toBe(3);
  expect(rem1.length + played1.length).toBe(3);
  expect(new Set([...rem0, ...played0, ...rem1, ...played1].map((c) => c.id)).size).toBe(6);
  expect(new Set([...orig0, ...orig1].map((c) => c.id)).size).toBe(6);

  // Invariante 3: único destinatario válido para canto pendiente
  if (state.status === 'ACTIVE' && state.currentHand.pendingChallenge) {
    const responder = state.currentHand.pendingChallenge.responderUserId;
    const caller = state.currentHand.pendingChallenge.callerUserId;
    expect(responder).not.toBe(caller);
    expect(getLegalCommands(state, responder).length).toBeGreaterThan(0);
    expect(getLegalCommands(state, caller)).toEqual([]);
  }

  // Invariante 4: a lo sumo un HandFinished por reparto y un único MatchFinished
  const handFinishIndices = allEvents
    .filter((e): e is Extract<DomainEvent, { type: 'HandFinished' }> => e.type === 'HandFinished')
    .map((e) => e.handIndex);
  expect(new Set(handFinishIndices).size).toBe(handFinishIndices.length);

  const matchFinishedEvents = allEvents.filter((e) => e.type === 'MatchFinished');
  if (state.status === 'ACTIVE') {
    expect(matchFinishedEvents).toHaveLength(0);
  } else {
    expect(matchFinishedEvents).toHaveLength(1);
  }
}

type ScriptedAction =
  | { readonly kind: 'CMD'; readonly actorUserId: UserId; readonly command: GameCommand }
  | { readonly kind: 'DEAL'; readonly deck: readonly Card[] }
  | { readonly kind: 'FORFEIT'; readonly forfeitingUserId: UserId };

function runDeterministicScript(
  config: GameConfig,
  initialDeck: readonly Card[],
  script: readonly ScriptedAction[],
): {
  readonly states: readonly GameState[];
  readonly events: readonly DomainEvent[];
} {
  const created = createGame(deepFreeze(config), deepFreeze(initialDeck));
  expect(created.ok).toBe(true);
  if (!created.ok) {
    throw new Error(created.error.code);
  }

  let currentState = deepFreeze(created.state);
  const states: GameState[] = [currentState];
  const allEvents: DomainEvent[] = [...created.events];
  assertStateInvariants(currentState, allEvents);

  for (const step of script) {
    let result: CommandResult;
    if (step.kind === 'CMD') {
      result = applyCommand(currentState, step.actorUserId, deepFreeze(step.command));
    } else if (step.kind === 'DEAL') {
      result = dealNextHand(currentState, deepFreeze(step.deck));
    } else {
      result = forfeitMatch(currentState, step.forfeitingUserId);
    }

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(`${result.error.code}: ${result.error.message}`);
    }

    // Rehidratación desde JSON puro antes de continuar para verificar serializabilidad
    currentState = deepFreeze(JSON.parse(JSON.stringify(result.nextState)) as GameState);
    states.push(currentState);
    allEvents.push(...(JSON.parse(JSON.stringify(result.events)) as DomainEvent[]));

    assertStateInvariants(currentState, allEvents);
  }

  return { states, events: allEvents };
}

describe('T016 — Inmutabilidad (deepFreeze), determinismo, serializabilidad JSON e invariantes', () => {
  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId: 'user-a',
  };

  it('reproduce exactamente los mismos estados, eventos y vistas ante entradas idénticas (AC-008)', () => {
    const deck0 = buildDeckWithHands(
      [getCard('7_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      [getCard('5_OROS'), getCard('12_OROS'), getCard('4_COPAS')],
    );
    const deck1 = buildDeckWithHands(
      [getCard('1_BASTOS'), getCard('3_OROS'), getCard('6_COPAS')],
      [getCard('7_OROS'), getCard('6_OROS'), getCard('4_ESPADAS')],
    );

    const script: readonly ScriptedAction[] = [
      // Mano 0: Truco -> Envido primero -> Real Envido -> Acepta -> Retoma Truco -> Retruco -> Acepta -> FOLD_HAND
      { kind: 'CMD', actorUserId: 'user-a', command: { type: 'CALL_TRUCO' } },
      { kind: 'CMD', actorUserId: 'user-b', command: { type: 'CALL_ENVIDO' } },
      { kind: 'CMD', actorUserId: 'user-a', command: { type: 'CALL_REAL_ENVIDO' } },
      { kind: 'CMD', actorUserId: 'user-b', command: { type: 'ACCEPT' } },
      { kind: 'CMD', actorUserId: 'user-b', command: { type: 'CALL_RETRUCO' } },
      { kind: 'CMD', actorUserId: 'user-a', command: { type: 'ACCEPT' } },
      { kind: 'CMD', actorUserId: 'user-a', command: { type: 'FOLD_HAND' } },
      // Mano 1: reparte (alterna mano a user-b) y B abandona por servidor
      { kind: 'DEAL', deck: deck1 },
      { kind: 'FORFEIT', forfeitingUserId: 'user-b' },
    ];

    const run1 = runDeterministicScript(config, deck0, script);
    const run2 = runDeterministicScript(config, deck0, script);

    expect(run1).toEqual(run2);

    const finalState = run1.states[run1.states.length - 1];
    expect(finalState).toBeDefined();
    if (!finalState) return;

    expect(finalState.status).toBe('ABANDONED');
    expect(finalState.winnerUserId).toBe('user-a');
    expect(finalState.scores).toEqual({ 'user-a': 5, 'user-b': 3 });

    for (const state of run1.states) {
      expect(projectPlayerView(state, 'user-a')).toEqual(projectPlayerView(state, 'user-a'));
      expect(projectPlayerView(state, 'user-b')).toEqual(projectPlayerView(state, 'user-b'));
    }
  });

  it('rechaza comandos inválidos y malformados en cualquier fase sin mutar estado ni emitir eventos', () => {
    const deck = buildDeckWithHands(
      [getCard('1_ESPADAS'), getCard('7_ESPADAS'), getCard('4_COPAS')],
      [getCard('4_OROS'), getCard('5_BASTOS'), getCard('1_BASTOS')],
    );
    const created = createGame(deepFreeze(config), deepFreeze(deck));
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const awaitingState = deepFreeze(created.state);
    const trucoRes = applyCommand(awaitingState, 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoRes.ok).toBe(true);
    if (!trucoRes.ok) return;
    const trucoPendingState = deepFreeze(trucoRes.nextState);

    const envidoRes = applyCommand(awaitingState, 'user-a', { type: 'CALL_ENVIDO' });
    expect(envidoRes.ok).toBe(true);
    if (!envidoRes.ok) return;
    const envidoPendingState = deepFreeze(envidoRes.nextState);

    const foldedRes = applyCommand(awaitingState, 'user-a', { type: 'FOLD_HAND' });
    expect(foldedRes.ok).toBe(true);
    if (!foldedRes.ok) return;
    const handFinishedState = deepFreeze(foldedRes.nextState);

    const forfeitedRes = forfeitMatch(awaitingState, 'user-a');
    expect(forfeitedRes.ok).toBe(true);
    if (!forfeitedRes.ok) return;
    const abandonedState = deepFreeze(forfeitedRes.nextState);

    const illegalAttempts: ReadonlyArray<{
      readonly state: GameState;
      readonly actor: UserId;
      readonly command: GameCommand;
    }> = [
      { state: awaitingState, actor: 'user-b', command: { type: 'PLAY_CARD', cardId: '4_OROS' } },
      { state: awaitingState, actor: 'user-a', command: { type: 'PLAY_CARD', cardId: '4_OROS' } },
      { state: awaitingState, actor: 'user-a', command: { type: 'ACCEPT' } },
      { state: awaitingState, actor: 'intruder', command: { type: 'FOLD_HAND' } },
      {
        state: awaitingState,
        actor: 'user-a',
        command: null as unknown as GameCommand,
      },
      {
        state: awaitingState,
        actor: 'user-a',
        command: { type: 'UNKNOWN_CMD' } as unknown as GameCommand,
      },
      {
        state: trucoPendingState,
        actor: 'user-a',
        command: { type: 'CALL_RETRUCO' },
      },
      {
        state: trucoPendingState,
        actor: 'user-b',
        command: { type: 'FOLD_HAND' },
      },
      {
        state: envidoPendingState,
        actor: 'user-a',
        command: { type: 'PLAY_CARD', cardId: '1_ESPADAS' },
      },
      {
        state: handFinishedState,
        actor: 'user-b',
        command: { type: 'PLAY_CARD', cardId: '4_OROS' },
      },
      {
        state: abandonedState,
        actor: 'user-b',
        command: { type: 'CALL_TRUCO' },
      },
    ];

    for (const attempt of illegalAttempts) {
      const snapshotBefore = JSON.stringify(attempt.state);
      const res = applyCommand(attempt.state, attempt.actor, attempt.command);

      expect(res.ok).toBe(false);
      expect('events' in res).toBe(false);
      if (!res.ok) {
        expect(Object.keys(res.error).sort()).toEqual(['code', 'message']);
      }
      expect(JSON.stringify(attempt.state)).toBe(snapshotBefore);
    }
  });
});
