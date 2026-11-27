import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Card,
  CardRank,
  CommandResult,
  CreateGameResult,
  DomainError,
  DomainErrorCode,
  DomainEvent,
  EnvidoStep,
  GameCommand,
  GameConfig,
  GameState,
  HandPhase,
  LegalCommand,
  MatchFinishReason,
  MatchStatus,
  PendingChallenge,
  PlayerGameView,
  RuleSetVersion,
  Seat,
  Suit,
  SuspendedTrucoChallenge,
  TrickOutcome,
  TrickState,
  TrucoLevel,
  UserId,
} from '../index.js';
import {
  CARD_RANKS,
  createDomainError,
  DOMAIN_ERROR_CODES,
  RULE_SET_VERSION,
  SUITS,
  TARGET_SCORE,
} from '../index.js';

type IsAny<T> = 0 extends 1 & T ? true : false;

function assertJsonRoundtrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('T002 — Contratos de tipos, estado, comandos, eventos, vista y errores', () => {
  it('define las constantes y tipos base de baraja y configuración del reglamento', () => {
    expect(SUITS).toEqual(['ESPADAS', 'BASTOS', 'OROS', 'COPAS']);
    expect(CARD_RANKS).toEqual([1, 2, 3, 4, 5, 6, 7, 10, 11, 12]);
    expect(SUITS.length * CARD_RANKS.length).toBe(40);
    expect(RULE_SET_VERSION).toBe('AR-1V1-15-NOFLOR-v1');
    expect(TARGET_SCORE).toBe(15);

    const config: GameConfig = {
      ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
      targetScore: 15,
      participants: ['user-a', 'user-b'],
      firstManoUserId: 'user-a',
    };

    expect(assertJsonRoundtrip(config)).toEqual(config);

    expectTypeOf<IsAny<Suit>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<CardRank>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<Card>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<RuleSetVersion>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<GameConfig>>().toEqualTypeOf<false>();
  });

  it('modela GameState inmutable, JSON-serializable y con separación de turno de carta y respuesta de canto', () => {
    const cardA1: Card = { id: '1_ESPADAS', suit: 'ESPADAS', rank: 1 };
    const cardA2: Card = { id: '7_ESPADAS', suit: 'ESPADAS', rank: 7 };
    const cardA3: Card = { id: '3_OROS', suit: 'OROS', rank: 3 };
    const cardB1: Card = { id: '1_BASTOS', suit: 'BASTOS', rank: 1 };
    const cardB2: Card = { id: '7_OROS', suit: 'OROS', rank: 7 };
    const cardB3: Card = { id: '2_COPAS', suit: 'COPAS', rank: 2 };

    const trick0: TrickState = {
      trickIndex: 0,
      leadUserId: 'user-a',
      plays: [{ actorUserId: 'user-a', card: cardA1 }],
    };

    const suspendedTruco: SuspendedTrucoChallenge = {
      kind: 'TRUCO',
      proposedLevel: 2,
      callerUserId: 'user-a',
      responderUserId: 'user-b',
    };

    const pendingEnvido: PendingChallenge = {
      kind: 'ENVIDO',
      sequence: ['ENVIDO', 'REAL_ENVIDO'],
      callerUserId: 'user-b',
      responderUserId: 'user-a',
    };

    const state: GameState = {
      ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
      targetScore: 15,
      participants: ['user-a', 'user-b'],
      scores: {
        'user-a': 4,
        'user-b': 2,
      },
      handIndex: 1,
      manoUserId: 'user-a',
      dealerUserId: 'user-b',
      currentHand: {
        originalHands: {
          'user-a': [cardA1, cardA2, cardA3],
          'user-b': [cardB1, cardB2, cardB3],
        },
        remainingHands: {
          'user-a': [cardA2, cardA3],
          'user-b': [cardB1, cardB2, cardB3],
        },
        tricks: [trick0],
        cardTurnUserId: 'user-b',
        phase: 'PENDING_ENVIDO_RESPONSE',
        trucoLevel: 1,
        envidoResolved: false,
        pendingChallenge: pendingEnvido,
        suspendedChallenge: suspendedTruco,
      },
      status: 'ACTIVE',
    };

    // Verifica que cardTurnUserId ('user-b') es independiente de pendingChallenge.responderUserId ('user-a')
    expect(state.currentHand.cardTurnUserId).toBe('user-b');
    expect(state.currentHand.pendingChallenge?.responderUserId).toBe('user-a');
    expect(state.currentHand.suspendedChallenge?.proposedLevel).toBe(2);
    expect(assertJsonRoundtrip(state)).toEqual(state);

    expectTypeOf<IsAny<UserId>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<HandPhase>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<MatchStatus>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<MatchFinishReason>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<TrucoLevel>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<EnvidoStep>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<TrickOutcome>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<GameState>>().toEqualTypeOf<false>();
    expectTypeOf<GameState['participants']>().toEqualTypeOf<readonly [UserId, UserId]>();
    expectTypeOf<GameState['currentHand']['tricks']>().toEqualTypeOf<readonly TrickState[]>();
  });

  it('modela todos los comandos del jugador y resultados discriminados CommandResult / CreateGameResult', () => {
    const commands: readonly GameCommand[] = [
      { type: 'PLAY_CARD', cardId: '1_ESPADAS' },
      { type: 'CALL_ENVIDO' },
      { type: 'CALL_REAL_ENVIDO' },
      { type: 'CALL_FALTA_ENVIDO' },
      { type: 'CALL_TRUCO' },
      { type: 'CALL_RETRUCO' },
      { type: 'CALL_VALE_CUATRO' },
      { type: 'ACCEPT' },
      { type: 'DECLINE' },
      { type: 'FOLD_HAND' },
    ];

    expect(commands).toHaveLength(10);
    expect(assertJsonRoundtrip(commands)).toEqual(commands);

    expectTypeOf<LegalCommand>().toEqualTypeOf<GameCommand>();
    expectTypeOf<IsAny<GameCommand>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<CommandResult>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<CreateGameResult>>().toEqualTypeOf<false>();

    const failureResult: CommandResult = {
      ok: false,
      error: createDomainError('NOT_YOUR_TURN', 'No es tu turno para jugar.'),
    };

    expect(assertJsonRoundtrip(failureResult)).toEqual(failureResult);
  });

  it('modela todos los DomainErrorCode previstos en SPEC-001 sin exponer stack traces', () => {
    const expectedCodes: readonly DomainErrorCode[] = [
      'INVALID_CARD',
      'NOT_YOUR_TURN',
      'ILLEGAL_ACTION',
      'INVALID_PHASE',
      'MATCH_ALREADY_FINISHED',
      'INVALID_DECK',
      'INVALID_PLAYER',
      'INVALID_RULE_SET',
    ];

    expect(DOMAIN_ERROR_CODES).toEqual(expectedCodes);

    for (const code of expectedCodes) {
      const error = createDomainError(code, `Error ${code}`);
      expect(Object.keys(error).sort()).toEqual(['code', 'message']);
      expect(assertJsonRoundtrip(error)).toEqual(error);
    }

    expectTypeOf<IsAny<DomainErrorCode>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<DomainError>>().toEqualTypeOf<false>();
  });

  it('modela DomainEvent en tiempo pasado, serializable y cubriendo adjudicación y finalización', () => {
    const card: Card = { id: '1_ESPADAS', suit: 'ESPADAS', rank: 1 };

    const events: readonly DomainEvent[] = [
      {
        type: 'MatchStarted',
        ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
        targetScore: 15,
        participants: ['user-a', 'user-b'],
        firstManoUserId: 'user-a',
      },
      {
        type: 'HandDealt',
        handIndex: 0,
        manoUserId: 'user-a',
        dealerUserId: 'user-b',
        dealtHands: {
          'user-a': [
            card,
            { id: '7_ESPADAS', suit: 'ESPADAS', rank: 7 },
            { id: '3_OROS', suit: 'OROS', rank: 3 },
          ],
          'user-b': [
            { id: '1_BASTOS', suit: 'BASTOS', rank: 1 },
            { id: '7_OROS', suit: 'OROS', rank: 7 },
            { id: '2_COPAS', suit: 'COPAS', rank: 2 },
          ],
        },
      },
      {
        type: 'CardPlayed',
        handIndex: 0,
        trickIndex: 0,
        actorUserId: 'user-a',
        card,
      },
      {
        type: 'TrickFinished',
        handIndex: 0,
        trickIndex: 0,
        outcome: { kind: 'PARDA' },
      },
      {
        type: 'EnvidoCalled',
        handIndex: 0,
        callerUserId: 'user-b',
        responderUserId: 'user-a',
        step: 'ENVIDO',
        sequence: ['ENVIDO'],
        suspendedTrucoLevel: 2,
      },
      {
        type: 'EnvidoAccepted',
        handIndex: 0,
        responderUserId: 'user-a',
        sequence: ['ENVIDO'],
        pointsByUserId: { 'user-a': 28, 'user-b': 25 },
        winnerUserId: 'user-a',
        awardedPoints: 2,
      },
      {
        type: 'EnvidoDeclined',
        handIndex: 0,
        responderUserId: 'user-a',
        beneficiaryUserId: 'user-b',
        sequence: ['ENVIDO'],
        awardedPoints: 1,
      },
      {
        type: 'TrucoCalled',
        handIndex: 0,
        callerUserId: 'user-a',
        responderUserId: 'user-b',
        proposedLevel: 2,
      },
      {
        type: 'TrucoAccepted',
        handIndex: 0,
        responderUserId: 'user-b',
        acceptedLevel: 2,
        trucoRaiseOwnerUserId: 'user-b',
      },
      {
        type: 'TrucoDeclined',
        handIndex: 0,
        responderUserId: 'user-b',
        beneficiaryUserId: 'user-a',
        declinedLevel: 2,
        awardedPoints: 1,
      },
      {
        type: 'TrucoResumed',
        handIndex: 0,
        callerUserId: 'user-a',
        responderUserId: 'user-b',
        proposedLevel: 2,
      },
      {
        type: 'HandFolded',
        handIndex: 0,
        actorUserId: 'user-b',
        beneficiaryUserId: 'user-a',
        trucoLevel: 2,
      },
      {
        type: 'PointsAwarded',
        handIndex: 0,
        beneficiaryUserId: 'user-a',
        points: 2,
        reason: 'ENVIDO_ACCEPTED',
        scoresAfter: { 'user-a': 2, 'user-b': 0 },
      },
      {
        type: 'HandFinished',
        handIndex: 0,
        winnerUserId: 'user-a',
        pointsAwarded: 2,
        reason: 'TRICKS_WON',
      },
      {
        type: 'MatchFinished',
        winnerUserId: 'user-a',
        scores: { 'user-a': 15, 'user-b': 10 },
        reason: 'SCORE_REACHED',
        ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
      },
    ];

    expect(events).toHaveLength(15);
    expect(assertJsonRoundtrip(events)).toEqual(events);
    expectTypeOf<IsAny<DomainEvent>>().toEqualTypeOf<false>();
  });

  it('modela PlayerGameView sin información privada del rival y JSON-serializable', () => {
    const view: PlayerGameView = {
      ruleSetVersion: 'AR-1V1-15-NOFLOR-v1',
      targetScore: 15,
      status: 'ACTIVE',
      handIndex: 0,
      selfSeat: 0,
      manoSeat: 0,
      dealerSeat: 1,
      scores: {
        self: 4,
        opponent: 2,
      },
      phase: 'AWAITING_ACTION',
      trucoLevel: 1,
      envidoResolved: false,
      ownCards: [
        { id: '1_ESPADAS', suit: 'ESPADAS', rank: 1 },
        { id: '7_ESPADAS', suit: 'ESPADAS', rank: 7 },
      ],
      opponentCardCount: 2,
      playedCards: [
        {
          trickIndex: 0,
          actorSeat: 0,
          card: { id: '3_OROS', suit: 'OROS', rank: 3 },
        },
        {
          trickIndex: 0,
          actorSeat: 1,
          card: { id: '2_COPAS', suit: 'COPAS', rank: 2 },
        },
      ],
      tricks: [
        {
          trickIndex: 0,
          leadSeat: 0,
          plays: [
            { actorSeat: 0, card: { id: '3_OROS', suit: 'OROS', rank: 3 } },
            { actorSeat: 1, card: { id: '2_COPAS', suit: 'COPAS', rank: 2 } },
          ],
          outcome: { kind: 'WINNER', winnerSeat: 0 },
        },
      ],
      currentTurnSeat: 0,
      legalCommands: [
        { type: 'PLAY_CARD', cardId: '1_ESPADAS' },
        { type: 'PLAY_CARD', cardId: '7_ESPADAS' },
        { type: 'CALL_TRUCO' },
        { type: 'FOLD_HAND' },
      ],
    };

    expect(assertJsonRoundtrip(view)).toEqual(view);

    expectTypeOf<IsAny<Seat>>().toEqualTypeOf<false>();
    expectTypeOf<IsAny<PlayerGameView>>().toEqualTypeOf<false>();
    expectTypeOf<'opponentCards' & keyof PlayerGameView>().toEqualTypeOf<never>();
    expectTypeOf<'originalHands' & keyof PlayerGameView>().toEqualTypeOf<never>();
    expectTypeOf<'remainingHands' & keyof PlayerGameView>().toEqualTypeOf<never>();
  });
});
