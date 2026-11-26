# PLAN-001 — Implementación del motor de Truco

**Estado:** Aprobado para implementación · **Relacionada:** [SPEC-001](spec.md) · **Fecha:** 2026-11-25

## 1. Diseño

Usar lógica funcional y estados tipados, con un reductor principal `applyCommand(state, actor, action)` que delega en módulos de cartas, envido, truco y resolución de bazas. Persistencia y concurrencia quedan fuera.

## 2. Carpetas propuestas

```text
packages/game-engine/src/
├── index.ts
├── cards/
│   ├── deck.ts
│   ├── ranking.ts
│   └── envido-value.ts
├── state/
│   ├── game-state.ts
│   ├── transitions.ts
│   ├── legal-commands.ts
│   └── errors.ts
├── rules/
│   ├── deal.ts
│   ├── tricks.ts
│   ├── truco.ts
│   ├── envido.ts
│   └── scoring.ts
├── projection/
│   └── player-view.ts
└── tests/
    ├── ranking.test.ts
    ├── envido.test.ts
    ├── truco.test.ts
    ├── tricks.test.ts
    ├── legal-commands.test.ts
    ├── projection.test.ts
    ├── match-flow.test.ts
    └── invariants.test.ts
```

## 3. Secuencia de implementación

1. Crear workspace y paquete TypeScript estricto, Vitest y linting.
2. Modelar `Card`, `Suit`, `GameConfig`, `GameState`, `DomainEvent` y comandos tipados.
3. Implementar baraja y ranking con tests de tabla.
4. Implementar reparto con baraja inyectada; el servicio exterior utiliza `crypto.randomInt` o algoritmo seguro equivalente sin sesgo.
5. Implementar bazas, mano/pie, pardas y cierre de mano con tests.
6. Implementar Envido (tantos + estados + escaladas) una vez aprobadas las decisiones de variante.
7. Implementar Truco, interrupciones y finalización.
8. Ejecutar tests de invariantes y casos maliciosos/inválidos; exportar API estable.

## 4. Máquina de estados de mano (y fin de partida)

```mermaid
stateDiagram-v2
    [*] --> AWAITING_ACTION: createGame
    AWAITING_ACTION --> PENDING_TRUCO_RESPONSE: CALL_TRUCO / CALL_RETRUCO / CALL_VALE_CUATRO
    AWAITING_ACTION --> PENDING_ENVIDO_RESPONSE: CALL_ENVIDO / CALL_REAL_ENVIDO / CALL_FALTA_ENVIDO
    AWAITING_ACTION --> AWAITING_ACTION: PLAY_CARD (mano continúa)
    AWAITING_ACTION --> HAND_FINISHED: PLAY_CARD (bazas decididas) / FOLD_HAND
    PENDING_TRUCO_RESPONSE --> PENDING_TRUCO_RESPONSE: CALL_RETRUCO / CALL_VALE_CUATRO
    PENDING_TRUCO_RESPONSE --> AWAITING_ACTION: ACCEPT
    PENDING_TRUCO_RESPONSE --> HAND_FINISHED: DECLINE
    PENDING_TRUCO_RESPONSE --> PENDING_ENVIDO_RESPONSE: Envido primero válido (suspende Truco)
    PENDING_ENVIDO_RESPONSE --> PENDING_ENVIDO_RESPONSE: Escalada de Envido
    PENDING_ENVIDO_RESPONSE --> AWAITING_ACTION: ACCEPT / DECLINE (sin Truco suspendido)
    PENDING_ENVIDO_RESPONSE --> PENDING_TRUCO_RESPONSE: ACCEPT / DECLINE (retoma Truco suspendido)
    HAND_FINISHED --> AWAITING_ACTION: dealNextHand (si status === ACTIVE)
```

Cuando una adjudicación alcanza `score >= 15` (DR-03) o el servidor invoca `forfeitMatch` (DR-05), `GameState.status` pasa a `'FINISHED'` o `'ABANDONED'` y toda acción posterior se rechaza con `MATCH_ALREADY_FINISHED`.

## 5. Estructura mínima de estado (inmutable y JSON-serializable)

```ts
type HandPhase =
  | 'AWAITING_ACTION'
  | 'PENDING_ENVIDO_RESPONSE'
  | 'PENDING_TRUCO_RESPONSE'
  | 'HAND_FINISHED';

type MatchStatus = 'ACTIVE' | 'FINISHED' | 'ABANDONED';

type TrucoLevel = 1 | 2 | 3 | 4;

type EnvidoStep = 'ENVIDO' | 'REAL_ENVIDO' | 'FALTA_ENVIDO';

type PendingChallenge =
  | {
      readonly kind: 'ENVIDO';
      readonly sequence: readonly EnvidoStep[];
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
    }
  | {
      readonly kind: 'TRUCO';
      readonly proposedLevel: 2 | 3 | 4;
      readonly callerUserId: UserId;
      readonly responderUserId: UserId;
    };

type SuspendedTrucoChallenge = Extract<PendingChallenge, { readonly kind: 'TRUCO' }>;

type GameState = {
  readonly ruleSetVersion: 'AR-1V1-15-NOFLOR-v1';
  readonly targetScore: 15;
  readonly participants: readonly [UserId, UserId];
  readonly scores: Readonly<Record<UserId, number>>;
  readonly handIndex: number; // 0-based
  readonly manoUserId: UserId;
  readonly dealerUserId: UserId;
  readonly currentHand: {
    readonly originalHands: Readonly<Record<UserId, readonly [Card, Card, Card]>>;
    readonly remainingHands: Readonly<Record<UserId, readonly Card[]>>;
    readonly tricks: readonly TrickState[];
    readonly cardTurnUserId: UserId; // turno de jugar carta en AWAITING_ACTION
    readonly phase: HandPhase;
    readonly trucoLevel: TrucoLevel;
    readonly trucoRaiseOwnerUserId?: UserId; // quien posee «el quiero» para elevar
    readonly envidoResolved: boolean;
    readonly pendingChallenge?: PendingChallenge;
    readonly suspendedChallenge?: SuspendedTrucoChallenge;
  };
  readonly status: MatchStatus;
  readonly winnerUserId?: UserId;
  readonly finishReason?: 'SCORE_REACHED' | 'ABANDONED';
};
```

**Principios de diseño clave:**
- Se separa explícitamente `cardTurnUserId` (a quién le toca tirar carta) de `pendingChallenge.responderUserId` (a quién le toca contestar el canto pendiente) para evitar corrupción de turno al aceptar Truco o resolver Envido.
- Todo el estado y los eventos son JSON-serializables puros (sin `Map`, `Set`, `Date` ni instancias de clase).
- No se persisten las 34 cartas sobrantes del mazo.

## 6. Pruebas técnicas y guardrails

- Vitest: table-driven para jerarquías, secuencias de cantos, pardas, «Envido está primero» y corte a 15.
- Tests deterministas con barajas fijas (sin RNG dentro del motor).
- Test de coherencia de `getLegalCommands`: para cada estado probado, todo comando legal retorna `ok: true` y todo comando ilegal retorna `ok: false`.
- Test de privacidad de `projectPlayerView` (`AC-009`): verificar ausencia total de cartas del rival.
- Comprobar inmutabilidad mediante `deepFreeze` de entrada en test y serializabilidad con `JSON.parse(JSON.stringify(state))`.
- Reglas de Biome en `packages/game-engine` (`noRestrictedImports` / restricciones de globals impuros) complementadas con tests de pureza y `tsconfig.json` sin `@types/node` ni DOM bloqueando `Math.random`, `Date`, `express`, `prisma`, `socket.io`, `fs`, `http`, `net` y `crypto`.
- Medir cobertura sobre caminos críticos, sin usar cobertura como sustituto de calidad.

## 7. Riesgos

| Riesgo | Mitigación |
|---|---|
| Excepciones regionales | Perfil de reglas versionado y DR explícitas |
| Ventanas de Envido complejas | Transiciones y casos Given/When/Then |
| Estado inválido difícil de reproducir | Tests con secuencias fijas y eventos |
| Dependencia encubierta de DB | Regla de imports y tests sin I/O |

## 8. Condiciones previas para conectar la API

- La interfaz principal del motor está exportada y documentada.
- No hay dependencia de Express/Prisma/Socket.IO.
- Se conoce qué datos son secretos para diseñar proyecciones en `003`.
- `ruleSetVersion` se conserva a lo largo de la partida.
