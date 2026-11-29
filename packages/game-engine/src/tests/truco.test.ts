import { describe, expect, it } from 'vitest';
import type { Card, GameConfig, GameState, UserId } from '../index.js';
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

function createTrucoMatch(params?: {
  readonly manoCards?: readonly [Card, Card, Card];
  readonly dealerCards?: readonly [Card, Card, Card];
  readonly scores?: Readonly<Record<UserId, number>>;
}): GameState {
  const manoCards = params?.manoCards ?? [
    getCard('1_ESPADAS'),
    getCard('7_ESPADAS'),
    getCard('4_COPAS'),
  ];
  const dealerCards = params?.dealerCards ?? [
    getCard('4_OROS'),
    getCard('5_BASTOS'),
    getCard('6_COPAS'),
  ];

  const config: GameConfig = {
    ruleSetVersion: RULE_SET_VERSION,
    targetScore: TARGET_SCORE,
    participants: ['user-a', 'user-b'],
    firstManoUserId: 'user-a',
  };
  const created = createGame(config, buildDeckWithHands(manoCards, dealerCards));
  if (!created.ok) {
    throw new Error(`Fallo creando partida: ${created.error.code}`);
  }
  if (!params?.scores) {
    return deepFreeze(created.state);
  }
  return deepFreeze({
    ...created.state,
    scores: params.scores,
  });
}

describe('T010 — Truco, Retruco, Vale cuatro y propiedad de «el quiero»', () => {
  it('rechazar Truco adjudica 1 punto al emisor, conserva Envido previo y finaliza la mano (AC-003)', () => {
    const start = createTrucoMatch({ scores: { 'user-a': 2, 'user-b': 0 } });

    const trucoRes = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoRes.ok).toBe(true);
    if (!trucoRes.ok) return;

    expect(trucoRes.nextState.currentHand.phase).toBe('PENDING_TRUCO_RESPONSE');
    expect(trucoRes.nextState.currentHand.trucoLevel).toBe(1);
    expect(trucoRes.nextState.currentHand.cardTurnUserId).toBe('user-a');
    expect(trucoRes.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 2,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });

    const declineRes = applyCommand(deepFreeze(trucoRes.nextState), 'user-b', { type: 'DECLINE' });
    expect(declineRes.ok).toBe(true);
    if (!declineRes.ok) return;

    expect(declineRes.nextState.scores).toEqual({ 'user-a': 3, 'user-b': 0 });
    expect(declineRes.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(declineRes.nextState.currentHand.pendingChallenge).toBeUndefined();
    expect(declineRes.nextState.status).toBe('ACTIVE');
    expect(declineRes.events).toEqual([
      {
        type: 'TrucoDeclined',
        handIndex: 0,
        responderUserId: 'user-b',
        beneficiaryUserId: 'user-a',
        declinedLevel: 2,
        awardedPoints: 1,
      },
      {
        type: 'PointsAwarded',
        handIndex: 0,
        beneficiaryUserId: 'user-a',
        points: 1,
        reason: 'TRUCO_DECLINED',
        scoresAfter: { 'user-a': 3, 'user-b': 0 },
      },
      {
        type: 'HandFinished',
        handIndex: 0,
        winnerUserId: 'user-a',
        pointsAwarded: 1,
        reason: 'TRUCO_DECLINED',
      },
    ]);

    // No permite nuevas acciones en mano ya finalizada
    const afterHand = applyCommand(deepFreeze(declineRes.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(afterHand.ok).toBe(false);
    if (!afterHand.ok) expect(afterHand.error.code).toBe('INVALID_PHASE');
  });

  it('rechazar Retruco y Vale cuatro adjudica 2 y 3 puntos respectivamente (en respuesta directa y en turno)', () => {
    const start = createTrucoMatch();

    // Retruco rechazado en respuesta directa: A canta Truco -> B responde Retruco -> A rechaza (2 pts a B)
    const t1 = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;

    const r1 = applyCommand(deepFreeze(t1.nextState), 'user-b', { type: 'CALL_RETRUCO' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    expect(r1.nextState.currentHand.trucoLevel).toBe(2);
    expect(r1.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-b');
    expect(r1.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 3,
      callerUserId: 'user-b',
      responderUserId: 'user-a',
    });

    const dRetruco = applyCommand(deepFreeze(r1.nextState), 'user-a', { type: 'DECLINE' });
    expect(dRetruco.ok).toBe(true);
    if (!dRetruco.ok) return;

    expect(dRetruco.nextState.scores).toEqual({ 'user-a': 0, 'user-b': 2 });
    expect(dRetruco.nextState.currentHand.phase).toBe('HAND_FINISHED');

    // Vale cuatro rechazado en respuesta directa: A canta Truco -> B Retruco -> A Vale cuatro -> B rechaza (3 pts a A)
    const v1 = applyCommand(deepFreeze(r1.nextState), 'user-a', { type: 'CALL_VALE_CUATRO' });
    expect(v1.ok).toBe(true);
    if (!v1.ok) return;

    expect(v1.nextState.currentHand.trucoLevel).toBe(3);
    expect(v1.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-a');

    const dVale4 = applyCommand(deepFreeze(v1.nextState), 'user-b', { type: 'DECLINE' });
    expect(dVale4.ok).toBe(true);
    if (!dVale4.ok) return;

    expect(dVale4.nextState.scores).toEqual({ 'user-a': 3, 'user-b': 0 });
    expect(dVale4.nextState.currentHand.phase).toBe('HAND_FINISHED');
  });

  it('controla la propiedad de «el quiero» (trucoRaiseOwnerUserId) al escalar en turno propio', () => {
    const start = createTrucoMatch();

    // A canta Truco y B acepta -> B posee "el quiero" (trucoLevel = 2)
    const callT = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(callT.ok).toBe(true);
    if (!callT.ok) return;

    const accT = applyCommand(deepFreeze(callT.nextState), 'user-b', { type: 'ACCEPT' });
    expect(accT.ok).toBe(true);
    if (!accT.ok) return;

    expect(accT.nextState.currentHand.phase).toBe('AWAITING_ACTION');
    expect(accT.nextState.currentHand.trucoLevel).toBe(2);
    expect(accT.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-b');
    expect(accT.nextState.currentHand.cardTurnUserId).toBe('user-a');

    // A NO puede subir a Retruco porque no posee "el quiero" (auto-subida prohibida)
    const illegalRaiseByA = applyCommand(deepFreeze(accT.nextState), 'user-a', {
      type: 'CALL_RETRUCO',
    });
    expect(illegalRaiseByA.ok).toBe(false);
    if (!illegalRaiseByA.ok) expect(illegalRaiseByA.error.code).toBe('ILLEGAL_ACTION');

    // A juega su carta -> turno pasa a B, que ahora SÍ puede subir a Retruco en su turno
    const playA1 = applyCommand(deepFreeze(accT.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(playA1.ok).toBe(true);
    if (!playA1.ok) return;

    const callR = applyCommand(deepFreeze(playA1.nextState), 'user-b', { type: 'CALL_RETRUCO' });
    expect(callR.ok).toBe(true);
    if (!callR.ok) return;

    // A acepta Retruco -> A ahora posee "el quiero" (trucoLevel = 3)
    const accR = applyCommand(deepFreeze(callR.nextState), 'user-a', { type: 'ACCEPT' });
    expect(accR.ok).toBe(true);
    if (!accR.ok) return;

    expect(accR.nextState.currentHand.trucoLevel).toBe(3);
    expect(accR.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-a');
    expect(accR.nextState.currentHand.cardTurnUserId).toBe('user-b');

    // B NO puede subir a Vale cuatro (auto-subida prohibida)
    const illegalRaiseByB = applyCommand(deepFreeze(accR.nextState), 'user-b', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(illegalRaiseByB.ok).toBe(false);
    if (!illegalRaiseByB.ok) expect(illegalRaiseByB.error.code).toBe('ILLEGAL_ACTION');

    // B juega carta -> gana baza 0 para A -> turno pasa a A, quien ahora sube a Vale cuatro
    const playB1 = applyCommand(deepFreeze(accR.nextState), 'user-b', {
      type: 'PLAY_CARD',
      cardId: '4_OROS',
    });
    expect(playB1.ok).toBe(true);
    if (!playB1.ok) return;

    const callV4 = applyCommand(deepFreeze(playB1.nextState), 'user-a', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(callV4.ok).toBe(true);
    if (!callV4.ok) return;

    const accV4 = applyCommand(deepFreeze(callV4.nextState), 'user-b', { type: 'ACCEPT' });
    expect(accV4.ok).toBe(true);
    if (!accV4.ok) return;

    expect(accV4.nextState.currentHand.trucoLevel).toBe(4);
    expect(accV4.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-b');
  });

  it.each<{
    readonly targetLevel: 2 | 3 | 4;
    readonly expectedPoints: 2 | 3 | 4;
  }>([
    { targetLevel: 2, expectedPoints: 2 },
    { targetLevel: 3, expectedPoints: 3 },
    { targetLevel: 4, expectedPoints: 4 },
  ])(
    'cierra la mano con $expectedPoints puntos cuando se acepta nivel $targetLevel y se ganan bazas',
    ({ targetLevel, expectedPoints }) => {
      let state = createTrucoMatch();

      // Escalar hasta targetLevel desde turno de user-a
      const c2 = applyCommand(state, 'user-a', { type: 'CALL_TRUCO' });
      expect(c2.ok).toBe(true);
      if (!c2.ok) return;
      state = c2.nextState;

      if (targetLevel >= 3) {
        const c3 = applyCommand(deepFreeze(state), 'user-b', { type: 'CALL_RETRUCO' });
        expect(c3.ok).toBe(true);
        if (!c3.ok) return;
        state = c3.nextState;
      }

      if (targetLevel === 4) {
        const c4 = applyCommand(deepFreeze(state), 'user-a', { type: 'CALL_VALE_CUATRO' });
        expect(c4.ok).toBe(true);
        if (!c4.ok) return;
        state = c4.nextState;
      }

      const finalResponder = state.currentHand.pendingChallenge?.responderUserId;
      expect(finalResponder).toBeDefined();
      if (!finalResponder) return;

      const accepted = applyCommand(deepFreeze(state), finalResponder, { type: 'ACCEPT' });
      expect(accepted.ok).toBe(true);
      if (!accepted.ok) return;
      state = accepted.nextState;

      // A gana 2 bazas seguidas (A-A)
      const plays: ReadonlyArray<readonly [UserId, string]> = [
        ['user-a', '1_ESPADAS'],
        ['user-b', '4_OROS'],
        ['user-a', '7_ESPADAS'],
        ['user-b', '5_BASTOS'],
      ];
      for (const [actor, cardId] of plays) {
        const res = applyCommand(deepFreeze(state), actor, { type: 'PLAY_CARD', cardId });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.nextState;
      }

      expect(state.currentHand.phase).toBe('HAND_FINISHED');
      expect(state.scores).toEqual({ 'user-a': expectedPoints, 'user-b': 0 });
    },
  );

  it('permite elevar en respuesta directa aun cuando el destinatario ya jugó su última carta', () => {
    // A gana 1ra, B gana 2da, B sale en 3ra con su última carta, luego A canta Truco antes de tirar la suya -> B responde Retruco sin cartas
    const start = createTrucoMatch({
      manoCards: [getCard('1_ESPADAS'), getCard('4_COPAS'), getCard('7_ESPADAS')],
      dealerCards: [getCard('4_OROS'), getCard('1_BASTOS'), getCard('5_BASTOS')],
    });

    const seq: ReadonlyArray<readonly [UserId, string]> = [
      ['user-a', '1_ESPADAS'],
      ['user-b', '4_OROS'],
      ['user-a', '4_COPAS'],
      ['user-b', '1_BASTOS'],
      ['user-b', '5_BASTOS'], // última carta de B en 3ra baza
    ];

    let state = start;
    for (const [actor, cardId] of seq) {
      const res = applyCommand(deepFreeze(state), actor, { type: 'PLAY_CARD', cardId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.nextState;
    }

    expect(state.currentHand.remainingHands['user-b']).toHaveLength(0);
    expect(state.currentHand.cardTurnUserId).toBe('user-a');

    const trucoA = applyCommand(deepFreeze(state), 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoA.ok).toBe(true);
    if (!trucoA.ok) return;

    const retrucoB = applyCommand(deepFreeze(trucoA.nextState), 'user-b', {
      type: 'CALL_RETRUCO',
    });
    expect(retrucoB.ok).toBe(true);
    if (!retrucoB.ok) return;

    expect(retrucoB.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 3,
      callerUserId: 'user-b',
      responderUserId: 'user-a',
    });
  });

  it('rechaza auto-subida pendiente, saltos de nivel, cantos fuera de turno y jugadas en PENDING_TRUCO_RESPONSE', () => {
    const start = createTrucoMatch();

    // Fuera de turno en AWAITING_ACTION
    const outOfTurn = applyCommand(start, 'user-b', { type: 'CALL_TRUCO' });
    expect(outOfTurn.ok).toBe(false);
    if (!outOfTurn.ok) expect(outOfTurn.error.code).toBe('NOT_YOUR_TURN');

    // Salto de nivel sin pasar por Truco
    const skipToRetruco = applyCommand(start, 'user-a', { type: 'CALL_RETRUCO' });
    expect(skipToRetruco.ok).toBe(false);
    if (!skipToRetruco.ok) expect(skipToRetruco.error.code).toBe('ILLEGAL_ACTION');

    const skipToVale4 = applyCommand(start, 'user-a', { type: 'CALL_VALE_CUATRO' });
    expect(skipToVale4.ok).toBe(false);
    if (!skipToVale4.ok) expect(skipToVale4.error.code).toBe('ILLEGAL_ACTION');

    // A canta Truco -> queda pendiente respuesta de B
    const truco = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    // A intenta auto-subirse su propio Truco pendiente -> NOT_YOUR_TURN
    const selfRaise = applyCommand(deepFreeze(truco.nextState), 'user-a', {
      type: 'CALL_RETRUCO',
    });
    expect(selfRaise.ok).toBe(false);
    if (!selfRaise.ok) expect(selfRaise.error.code).toBe('NOT_YOUR_TURN');

    // A intenta aceptar su propio Truco -> NOT_YOUR_TURN
    const selfAccept = applyCommand(deepFreeze(truco.nextState), 'user-a', { type: 'ACCEPT' });
    expect(selfAccept.ok).toBe(false);
    if (!selfAccept.ok) expect(selfAccept.error.code).toBe('NOT_YOUR_TURN');

    // B intenta saltar de Truco a Vale cuatro -> ILLEGAL_ACTION
    const jumpFromTruco = applyCommand(deepFreeze(truco.nextState), 'user-b', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(jumpFromTruco.ok).toBe(false);
    if (!jumpFromTruco.ok) expect(jumpFromTruco.error.code).toBe('ILLEGAL_ACTION');

    // B intenta repetir Truco cuando ya está Truco pendiente -> ILLEGAL_ACTION
    const repeatTruco = applyCommand(deepFreeze(truco.nextState), 'user-b', {
      type: 'CALL_TRUCO',
    });
    expect(repeatTruco.ok).toBe(false);
    if (!repeatTruco.ok) expect(repeatTruco.error.code).toBe('ILLEGAL_ACTION');

    // A intenta jugar carta mientras Truco está pendiente -> INVALID_PHASE
    const playWhilePending = applyCommand(deepFreeze(truco.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '1_ESPADAS',
    });
    expect(playWhilePending.ok).toBe(false);
    if (!playWhilePending.ok) expect(playWhilePending.error.code).toBe('INVALID_PHASE');

    // No se puede subir más allá de Vale cuatro (nivel 4)
    const retruco = applyCommand(deepFreeze(truco.nextState), 'user-b', { type: 'CALL_RETRUCO' });
    expect(retruco.ok).toBe(true);
    if (!retruco.ok) return;

    const vale4 = applyCommand(deepFreeze(retruco.nextState), 'user-a', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(vale4.ok).toBe(true);
    if (!vale4.ok) return;

    const aboveVale4 = applyCommand(deepFreeze(vale4.nextState), 'user-b', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(aboveVale4.ok).toBe(false);
    if (!aboveVale4.ok) expect(aboveVale4.error.code).toBe('ILLEGAL_ACTION');

    const acceptVale4 = applyCommand(deepFreeze(vale4.nextState), 'user-b', { type: 'ACCEPT' });
    expect(acceptVale4.ok).toBe(true);
    if (!acceptVale4.ok) return;

    const raiseAfterVale4 = applyCommand(deepFreeze(acceptVale4.nextState), 'user-a', {
      type: 'CALL_VALE_CUATRO',
    });
    expect(raiseAfterVale4.ok).toBe(false);
    if (!raiseAfterVale4.ok) expect(raiseAfterVale4.error.code).toBe('ILLEGAL_ACTION');
  });

  it('finaliza la partida si el rechazo de Truco alcanza 15 puntos', () => {
    const start = createTrucoMatch({ scores: { 'user-a': 14, 'user-b': 12 } });

    const truco = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    const decline = applyCommand(deepFreeze(truco.nextState), 'user-b', { type: 'DECLINE' });
    expect(decline.ok).toBe(true);
    if (!decline.ok) return;

    expect(decline.nextState.status).toBe('FINISHED');
    expect(decline.nextState.winnerUserId).toBe('user-a');
    expect(decline.nextState.finishReason).toBe('SCORE_REACHED');
    expect(decline.nextState.scores).toEqual({ 'user-a': 15, 'user-b': 12 });
    expect(decline.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(decline))).toEqual(decline);
  });
});
