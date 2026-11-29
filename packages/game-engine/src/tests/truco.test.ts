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

describe('T011 — Suspensión y reanudación por «Envido está primero» (DR-01, DR-03, AC-010)', () => {
  it('suspende Truco pendiente al cantar Envido, permite escalar Envido y retoma el Truco con el mismo destinatario (AC-010)', () => {
    // A tiene 29 de envido, B tiene 25
    const start = createTrucoMatch({
      manoCards: [getCard('7_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('5_OROS'), getCard('12_OROS'), getCard('4_COPAS')],
    });

    // A canta Truco en 1ra baza antes de tirar carta
    const trucoA = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoA.ok).toBe(true);
    if (!trucoA.ok) return;

    // B (destinatario sin carta jugada) canta Envido -> «Envido está primero»
    const envidoB = applyCommand(deepFreeze(trucoA.nextState), 'user-b', {
      type: 'CALL_ENVIDO',
    });
    expect(envidoB.ok).toBe(true);
    if (!envidoB.ok) return;

    expect(envidoB.nextState.currentHand.phase).toBe('PENDING_ENVIDO_RESPONSE');
    expect(envidoB.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'ENVIDO',
      sequence: ['ENVIDO'],
      callerUserId: 'user-b',
      responderUserId: 'user-a',
    });
    expect(envidoB.nextState.currentHand.suspendedChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 2,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });
    expect(envidoB.events).toEqual([
      {
        type: 'EnvidoCalled',
        handIndex: 0,
        callerUserId: 'user-b',
        responderUserId: 'user-a',
        step: 'ENVIDO',
        sequence: ['ENVIDO'],
        suspendedTrucoLevel: 2,
      },
    ]);

    // Mientras Envido está pendiente no se puede responder o escalar Truco ni jugar carta
    const trucoWhileSuspended = applyCommand(deepFreeze(envidoB.nextState), 'user-a', {
      type: 'CALL_RETRUCO',
    });
    expect(trucoWhileSuspended.ok).toBe(false);
    if (!trucoWhileSuspended.ok) expect(trucoWhileSuspended.error.code).toBe('INVALID_PHASE');

    // A eleva a Real Envido y B acepta (sin llegar a 15 -> 5 pts para A)
    const realEnvidoA = applyCommand(deepFreeze(envidoB.nextState), 'user-a', {
      type: 'CALL_REAL_ENVIDO',
    });
    expect(realEnvidoA.ok).toBe(true);
    if (!realEnvidoA.ok) return;

    const acceptEnvidoB = applyCommand(deepFreeze(realEnvidoA.nextState), 'user-b', {
      type: 'ACCEPT',
    });
    expect(acceptEnvidoB.ok).toBe(true);
    if (!acceptEnvidoB.ok) return;

    // El Truco pendiente se retoma automáticamente con B como destinatario
    expect(acceptEnvidoB.nextState.scores).toEqual({ 'user-a': 5, 'user-b': 0 });
    expect(acceptEnvidoB.nextState.currentHand.envidoResolved).toBe(true);
    expect(acceptEnvidoB.nextState.currentHand.phase).toBe('PENDING_TRUCO_RESPONSE');
    expect(acceptEnvidoB.nextState.currentHand.suspendedChallenge).toBeUndefined();
    expect(acceptEnvidoB.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 2,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });
    expect(acceptEnvidoB.nextState.currentHand.cardTurnUserId).toBe('user-a');
    expect(acceptEnvidoB.events.at(-1)).toEqual({
      type: 'TrucoResumed',
      handIndex: 0,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
      proposedLevel: 2,
    });

    // B no puede volver a cantar Envido al retomarse el Truco
    const secondEnvido = applyCommand(deepFreeze(acceptEnvidoB.nextState), 'user-b', {
      type: 'CALL_ENVIDO',
    });
    expect(secondEnvido.ok).toBe(false);
    if (!secondEnvido.ok) expect(secondEnvido.error.code).toBe('ILLEGAL_ACTION');

    // B ahora acepta el Truco retomado y A conserva el turno para tirar su 1.ª carta
    const acceptTrucoB = applyCommand(deepFreeze(acceptEnvidoB.nextState), 'user-b', {
      type: 'ACCEPT',
    });
    expect(acceptTrucoB.ok).toBe(true);
    if (!acceptTrucoB.ok) return;

    expect(acceptTrucoB.nextState.currentHand.phase).toBe('AWAITING_ACTION');
    expect(acceptTrucoB.nextState.currentHand.trucoLevel).toBe(2);
    expect(acceptTrucoB.nextState.currentHand.trucoRaiseOwnerUserId).toBe('user-b');
    expect(acceptTrucoB.nextState.currentHand.cardTurnUserId).toBe('user-a');
    expect(JSON.parse(JSON.stringify(acceptTrucoB))).toEqual(acceptTrucoB);
  });

  it('retoma el Truco suspendido cuando el Envido es rechazado sin alcanzar 15 puntos', () => {
    const start = createTrucoMatch();

    const trucoA = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoA.ok).toBe(true);
    if (!trucoA.ok) return;

    const envidoB = applyCommand(deepFreeze(trucoA.nextState), 'user-b', {
      type: 'CALL_REAL_ENVIDO',
    });
    expect(envidoB.ok).toBe(true);
    if (!envidoB.ok) return;

    const declineEnvidoA = applyCommand(deepFreeze(envidoB.nextState), 'user-a', {
      type: 'DECLINE',
    });
    expect(declineEnvidoA.ok).toBe(true);
    if (!declineEnvidoA.ok) return;

    expect(declineEnvidoA.nextState.scores).toEqual({ 'user-a': 0, 'user-b': 1 });
    expect(declineEnvidoA.nextState.currentHand.phase).toBe('PENDING_TRUCO_RESPONSE');
    expect(declineEnvidoA.nextState.currentHand.suspendedChallenge).toBeUndefined();
    expect(declineEnvidoA.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 2,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });
    expect(declineEnvidoA.events.some((e) => e.type === 'TrucoResumed')).toBe(true);

    // Al retomarse, B rechaza el Truco -> A suma 1 punto y conserva B su punto de Envido
    const declineTrucoB = applyCommand(deepFreeze(declineEnvidoA.nextState), 'user-b', {
      type: 'DECLINE',
    });
    expect(declineTrucoB.ok).toBe(true);
    if (!declineTrucoB.ok) return;

    expect(declineTrucoB.nextState.scores).toEqual({ 'user-a': 1, 'user-b': 1 });
    expect(declineTrucoB.nextState.currentHand.phase).toBe('HAND_FINISHED');
  });

  it('permite a A responder/elevar aunque ya jugó su 1.ª carta si B suspende Retruco con Envido (DR-01)', () => {
    const start = createTrucoMatch({
      manoCards: [getCard('7_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('5_OROS'), getCard('12_OROS'), getCard('4_COPAS')],
    });

    // A juega su 1.ª carta -> B canta Truco -> A ya jugó su 1.ª carta (no puede iniciar Envido) y responde Retruco
    const playA1 = applyCommand(start, 'user-a', { type: 'PLAY_CARD', cardId: '7_ESPADAS' });
    expect(playA1.ok).toBe(true);
    if (!playA1.ok) return;

    const trucoB = applyCommand(deepFreeze(playA1.nextState), 'user-b', { type: 'CALL_TRUCO' });
    expect(trucoB.ok).toBe(true);
    if (!trucoB.ok) return;

    const aTriesEnvido = applyCommand(deepFreeze(trucoB.nextState), 'user-a', {
      type: 'CALL_ENVIDO',
    });
    expect(aTriesEnvido.ok).toBe(false);
    if (!aTriesEnvido.ok) expect(aTriesEnvido.error.code).toBe('ILLEGAL_ACTION');

    const retrucoA = applyCommand(deepFreeze(trucoB.nextState), 'user-a', {
      type: 'CALL_RETRUCO',
    });
    expect(retrucoA.ok).toBe(true);
    if (!retrucoA.ok) return;

    // B aún no jugó su 1.ª carta -> suspende Retruco con Envido
    const envidoB = applyCommand(deepFreeze(retrucoA.nextState), 'user-b', {
      type: 'CALL_ENVIDO',
    });
    expect(envidoB.ok).toBe(true);
    if (!envidoB.ok) return;

    expect(envidoB.nextState.currentHand.suspendedChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 3,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });

    // A, aunque ya jugó su 1.ª carta, puede elevar a Real Envido
    const realEnvidoA = applyCommand(deepFreeze(envidoB.nextState), 'user-a', {
      type: 'CALL_REAL_ENVIDO',
    });
    expect(realEnvidoA.ok).toBe(true);
    if (!realEnvidoA.ok) return;

    const acceptEnvidoB = applyCommand(deepFreeze(realEnvidoA.nextState), 'user-b', {
      type: 'ACCEPT',
    });
    expect(acceptEnvidoB.ok).toBe(true);
    if (!acceptEnvidoB.ok) return;

    expect(acceptEnvidoB.nextState.scores).toEqual({ 'user-a': 5, 'user-b': 0 });
    expect(acceptEnvidoB.nextState.currentHand.phase).toBe('PENDING_TRUCO_RESPONSE');
    expect(acceptEnvidoB.nextState.currentHand.pendingChallenge).toEqual({
      kind: 'TRUCO',
      proposedLevel: 3,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    });
  });

  it('corta la partida de inmediato sin retomar el Truco suspendido si el Envido alcanza 15 puntos (DR-03)', () => {
    // Escenario 1: por ACCEPT (Falta Envido con marcador 11-10 -> vale 4, B gana o A gana -> 15)
    const startAccept = createTrucoMatch({
      manoCards: [getCard('7_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('5_OROS'), getCard('12_OROS'), getCard('4_COPAS')],
      scores: { 'user-a': 11, 'user-b': 10 },
    });

    const truco1 = applyCommand(startAccept, 'user-a', { type: 'CALL_TRUCO' });
    expect(truco1.ok).toBe(true);
    if (!truco1.ok) return;

    const faltaB = applyCommand(deepFreeze(truco1.nextState), 'user-b', {
      type: 'CALL_FALTA_ENVIDO',
    });
    expect(faltaB.ok).toBe(true);
    if (!faltaB.ok) return;

    const acceptFaltaA = applyCommand(deepFreeze(faltaB.nextState), 'user-a', { type: 'ACCEPT' });
    expect(acceptFaltaA.ok).toBe(true);
    if (!acceptFaltaA.ok) return;

    expect(acceptFaltaA.nextState.status).toBe('FINISHED');
    expect(acceptFaltaA.nextState.winnerUserId).toBe('user-a');
    expect(acceptFaltaA.nextState.finishReason).toBe('SCORE_REACHED');
    expect(acceptFaltaA.nextState.scores).toEqual({ 'user-a': 15, 'user-b': 10 });
    expect(acceptFaltaA.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(acceptFaltaA.nextState.currentHand.pendingChallenge).toBeUndefined();
    expect(acceptFaltaA.nextState.currentHand.suspendedChallenge).toBeUndefined();
    expect(acceptFaltaA.events.some((e) => e.type === 'TrucoResumed')).toBe(false);
    expect(acceptFaltaA.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);

    // Escenario 2: por DECLINE cuando el emisor del Envido tiene 14
    const startDecline = createTrucoMatch({ scores: { 'user-a': 10, 'user-b': 14 } });
    const truco2 = applyCommand(startDecline, 'user-a', { type: 'CALL_TRUCO' });
    expect(truco2.ok).toBe(true);
    if (!truco2.ok) return;

    const envidoB = applyCommand(deepFreeze(truco2.nextState), 'user-b', { type: 'CALL_ENVIDO' });
    expect(envidoB.ok).toBe(true);
    if (!envidoB.ok) return;

    const declineEnvidoA = applyCommand(deepFreeze(envidoB.nextState), 'user-a', {
      type: 'DECLINE',
    });
    expect(declineEnvidoA.ok).toBe(true);
    if (!declineEnvidoA.ok) return;

    expect(declineEnvidoA.nextState.status).toBe('FINISHED');
    expect(declineEnvidoA.nextState.winnerUserId).toBe('user-b');
    expect(declineEnvidoA.nextState.scores).toEqual({ 'user-a': 10, 'user-b': 15 });
    expect(declineEnvidoA.nextState.currentHand.suspendedChallenge).toBeUndefined();
    expect(declineEnvidoA.events.some((e) => e.type === 'TrucoResumed')).toBe(false);
    expect(declineEnvidoA.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
  });

  it('rechaza «Envido está primero» fuera de 1.ª baza o por el emisor del Truco sin mutar estado', () => {
    const start = createTrucoMatch();

    // Emisor del Truco no puede cantar Envido mientras espera respuesta del rival
    const trucoA = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoA.ok).toBe(true);
    if (!trucoA.ok) return;

    const callerTriesEnvido = applyCommand(deepFreeze(trucoA.nextState), 'user-a', {
      type: 'CALL_ENVIDO',
    });
    expect(callerTriesEnvido.ok).toBe(false);
    if (!callerTriesEnvido.ok) expect(callerTriesEnvido.error.code).toBe('NOT_YOUR_TURN');

    // En 2.ª baza (baza 0 ya cerrada), B responde a Truco de A -> no puede cantar Envido
    let state = start;
    const plays: ReadonlyArray<readonly [UserId, string]> = [
      ['user-a', '1_ESPADAS'],
      ['user-b', '4_OROS'],
    ];
    for (const [actor, cardId] of plays) {
      const res = applyCommand(deepFreeze(state), actor, { type: 'PLAY_CARD', cardId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.nextState;
    }

    const trucoInTrick1 = applyCommand(deepFreeze(state), 'user-a', { type: 'CALL_TRUCO' });
    expect(trucoInTrick1.ok).toBe(true);
    if (!trucoInTrick1.ok) return;

    const envidoInTrick1 = applyCommand(deepFreeze(trucoInTrick1.nextState), 'user-b', {
      type: 'CALL_ENVIDO',
    });
    expect(envidoInTrick1.ok).toBe(false);
    if (!envidoInTrick1.ok) expect(envidoInTrick1.error.code).toBe('ILLEGAL_ACTION');
  });
});

describe('T012 — Irse al mazo (FOLD_HAND) según DR-04 y AC-011', () => {
  it('en AWAITING_ACTION sin cantos en primera baza adjudica 1 punto al rival sin penalidad extra (DR-04)', () => {
    const start = createTrucoMatch();

    const foldRes = applyCommand(start, 'user-a', { type: 'FOLD_HAND' });
    expect(foldRes.ok).toBe(true);
    if (!foldRes.ok) return;

    expect(foldRes.nextState.scores).toEqual({ 'user-a': 0, 'user-b': 1 });
    expect(foldRes.nextState.currentHand.phase).toBe('HAND_FINISHED');
    expect(foldRes.nextState.status).toBe('ACTIVE');
    expect(foldRes.events).toEqual([
      {
        type: 'HandFolded',
        handIndex: 0,
        actorUserId: 'user-a',
        beneficiaryUserId: 'user-b',
        trucoLevel: 1,
      },
      {
        type: 'PointsAwarded',
        handIndex: 0,
        beneficiaryUserId: 'user-b',
        points: 1,
        reason: 'HAND_FOLDED',
        scoresAfter: { 'user-a': 0, 'user-b': 1 },
      },
      {
        type: 'HandFinished',
        handIndex: 0,
        winnerUserId: 'user-b',
        pointsAwarded: 1,
        reason: 'HAND_FOLDED',
      },
    ]);
    expect(JSON.parse(JSON.stringify(foldRes))).toEqual(foldRes);
  });

  it('conserva los puntos de Envido ya resueltos cuando un jugador se va al mazo', () => {
    const start = createTrucoMatch({
      manoCards: [getCard('7_ESPADAS'), getCard('2_ESPADAS'), getCard('1_ESPADAS')],
      dealerCards: [getCard('5_OROS'), getCard('12_OROS'), getCard('4_COPAS')],
    });

    // Real Envido aceptado por B -> A suma 3 puntos
    const re = applyCommand(start, 'user-a', { type: 'CALL_REAL_ENVIDO' });
    expect(re.ok).toBe(true);
    if (!re.ok) return;

    const acc = applyCommand(deepFreeze(re.nextState), 'user-b', { type: 'ACCEPT' });
    expect(acc.ok).toBe(true);
    if (!acc.ok) return;

    // A juega carta -> turno pasa a B -> B se va al mazo -> A suma 1 punto adicional (total 4)
    const playA = applyCommand(deepFreeze(acc.nextState), 'user-a', {
      type: 'PLAY_CARD',
      cardId: '7_ESPADAS',
    });
    expect(playA.ok).toBe(true);
    if (!playA.ok) return;

    const foldB = applyCommand(deepFreeze(playA.nextState), 'user-b', { type: 'FOLD_HAND' });
    expect(foldB.ok).toBe(true);
    if (!foldB.ok) return;

    expect(foldB.nextState.scores).toEqual({ 'user-a': 4, 'user-b': 0 });
    expect(foldB.nextState.currentHand.phase).toBe('HAND_FINISHED');
  });

  it.each<{ readonly level: 2 | 3 | 4 }>([{ level: 2 }, { level: 3 }, { level: 4 }])(
    'adjudica $level puntos cuando hay Truco aceptado de nivel $level y el jugador en turno se va al mazo',
    ({ level }) => {
      let state = createTrucoMatch();

      const c2 = applyCommand(state, 'user-a', { type: 'CALL_TRUCO' });
      expect(c2.ok).toBe(true);
      if (!c2.ok) return;
      state = c2.nextState;

      if (level >= 3) {
        const c3 = applyCommand(deepFreeze(state), 'user-b', { type: 'CALL_RETRUCO' });
        expect(c3.ok).toBe(true);
        if (!c3.ok) return;
        state = c3.nextState;
      }

      if (level === 4) {
        const c4 = applyCommand(deepFreeze(state), 'user-a', { type: 'CALL_VALE_CUATRO' });
        expect(c4.ok).toBe(true);
        if (!c4.ok) return;
        state = c4.nextState;
      }

      const responder = state.currentHand.pendingChallenge?.responderUserId;
      expect(responder).toBeDefined();
      if (!responder) return;

      const accepted = applyCommand(deepFreeze(state), responder, { type: 'ACCEPT' });
      expect(accepted.ok).toBe(true);
      if (!accepted.ok) return;

      // El turno sigue siendo de user-a, quien se va al mazo -> user-b suma `level` puntos
      const folded = applyCommand(deepFreeze(accepted.nextState), 'user-a', { type: 'FOLD_HAND' });
      expect(folded.ok).toBe(true);
      if (!folded.ok) return;

      expect(folded.nextState.scores).toEqual({ 'user-a': 0, 'user-b': level });
      expect(folded.nextState.currentHand.phase).toBe('HAND_FINISHED');
      expect(folded.events[0]).toEqual({
        type: 'HandFolded',
        handIndex: 0,
        actorUserId: 'user-a',
        beneficiaryUserId: 'user-b',
        trucoLevel: level,
      });
    },
  );

  it('finaliza la partida si FOLD_HAND lleva al rival a 15 o más puntos', () => {
    const start = createTrucoMatch({ scores: { 'user-a': 10, 'user-b': 14 } });

    const folded = applyCommand(start, 'user-a', { type: 'FOLD_HAND' });
    expect(folded.ok).toBe(true);
    if (!folded.ok) return;

    expect(folded.nextState.status).toBe('FINISHED');
    expect(folded.nextState.winnerUserId).toBe('user-b');
    expect(folded.nextState.finishReason).toBe('SCORE_REACHED');
    expect(folded.nextState.scores).toEqual({ 'user-a': 10, 'user-b': 15 });
    expect(folded.events.filter((e) => e.type === 'MatchFinished')).toHaveLength(1);
  });

  it('rechaza FOLD_HAND fuera de turno o ante cantos pendientes sin mutar estado (AC-011)', () => {
    const start = createTrucoMatch();

    // Fuera de turno en AWAITING_ACTION
    const outOfTurn = applyCommand(start, 'user-b', { type: 'FOLD_HAND' });
    expect(outOfTurn.ok).toBe(false);
    if (!outOfTurn.ok) expect(outOfTurn.error.code).toBe('NOT_YOUR_TURN');

    // Con Truco pendiente (ni caller ni responder pueden usar FOLD_HAND; deben responder DECLINE)
    const truco = applyCommand(start, 'user-a', { type: 'CALL_TRUCO' });
    expect(truco.ok).toBe(true);
    if (!truco.ok) return;

    for (const actor of ['user-a', 'user-b'] as const) {
      const foldWithTruco = applyCommand(deepFreeze(truco.nextState), actor, {
        type: 'FOLD_HAND',
      });
      expect(foldWithTruco.ok).toBe(false);
      if (!foldWithTruco.ok) expect(foldWithTruco.error.code).toBe('INVALID_PHASE');
    }

    // Con Envido pendiente
    const envido = applyCommand(start, 'user-a', { type: 'CALL_ENVIDO' });
    expect(envido.ok).toBe(true);
    if (!envido.ok) return;

    for (const actor of ['user-a', 'user-b'] as const) {
      const foldWithEnvido = applyCommand(deepFreeze(envido.nextState), actor, {
        type: 'FOLD_HAND',
      });
      expect(foldWithEnvido.ok).toBe(false);
      if (!foldWithEnvido.ok) expect(foldWithEnvido.error.code).toBe('INVALID_PHASE');
    }

    // Con mano ya finalizada (HAND_FINISHED)
    const foldedOnce = applyCommand(start, 'user-a', { type: 'FOLD_HAND' });
    expect(foldedOnce.ok).toBe(true);
    if (!foldedOnce.ok) return;

    const foldAgain = applyCommand(deepFreeze(foldedOnce.nextState), 'user-b', {
      type: 'FOLD_HAND',
    });
    expect(foldAgain.ok).toBe(false);
    if (!foldAgain.ok) expect(foldAgain.error.code).toBe('INVALID_PHASE');
  });
});
