# SPEC-001 — Motor de Truco Argentino

**Estado:** Aprobado para implementación (DR-01 a DR-06 confirmadas) · **Prioridad:** P0 · **Versión:** 0.2.0 · **Fecha:** 2026-11-25 · **Dependencias:** ninguna

## 1. Objetivo

Implementar en `packages/game-engine` un motor de Truco Argentino **1 vs. 1, 15 puntos y sin flor**, determinista y sin dependencias de red, base de datos, hora ni pagos. Un servicio externo genera un mazo seguro y envía comandos; el motor valida, transforma estado y devuelve eventos.

## 2. Alcance

**Incluye:** cartas, jerarquía, reparto, turnos, bazas/pardas, Envido, Real Envido, Falta Envido, Truco/Retruco/Vale cuatro, resultados y anotación de puntos, regla versionada, errores tipados, tests exhaustivos de casos límite.

**No incluye:** creación de usuarios, salas, sockets, DB, login, animación, ranking, plata, partidas 2 vs. 2/3 vs. 3 o flor.

## 3. Historias de usuario

- **US-001:** Como jugador, quiero recibir tres cartas distintas y mantener ocultas las del rival.
- **US-002:** Como jugador, quiero tirar cartas solo cuando tengo el turno.
- **US-003:** Como jugador, quiero cantar Envido y recibir la puntuación que corresponde según las reglas.
- **US-004:** Como jugador, quiero cantar Truco/Retruco/Vale cuatro y recibir respuestas válidas.
- **US-005:** Como jugador, quiero que el juego resuelva las pardas y termine a 15 puntos.
- **US-006:** Como backend, quiero rechazar acciones inválidas sin alterar el estado.

## 4. Contrato de funciones (aprobado para MVP)

```ts
export type UserId = string;
export type Suit = 'ESPADAS' | 'BASTOS' | 'OROS' | 'COPAS';
export type CardRank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 10 | 11 | 12;
export type Card = { readonly id: string; readonly suit: Suit; readonly rank: CardRank };

export type GameConfig = {
  readonly ruleSetVersion: 'AR-1V1-15-NOFLOR-v1';
  readonly targetScore: 15;
  readonly participants: readonly [UserId, UserId];
  readonly firstManoUserId: UserId;
};

export type GameCommand =
  | { readonly type: 'PLAY_CARD'; readonly cardId: string }
  | { readonly type: 'CALL_ENVIDO' | 'CALL_REAL_ENVIDO' | 'CALL_FALTA_ENVIDO' }
  | { readonly type: 'CALL_TRUCO' | 'CALL_RETRUCO' | 'CALL_VALE_CUATRO' }
  | { readonly type: 'ACCEPT' | 'DECLINE' }
  | { readonly type: 'FOLD_HAND' };

export type LegalCommand = GameCommand;

export type CommandResult =
  | { readonly ok: true; readonly nextState: GameState; readonly events: readonly DomainEvent[] }
  | { readonly ok: false; readonly error: DomainError };

export type CreateGameResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly DomainEvent[] }
  | { readonly ok: false; readonly error: DomainError };

export function createDeck(): readonly Card[];
export function createGame(config: GameConfig, shuffledDeck: readonly Card[]): CreateGameResult;
export function getLegalCommands(state: GameState, actorUserId: UserId): readonly LegalCommand[];
export function applyCommand(
  state: GameState,
  actorUserId: UserId,
  command: GameCommand
): CommandResult;
export function dealNextHand(
  state: GameState,
  shuffledDeck: readonly Card[]
): CommandResult;
export function forfeitMatch(
  state: GameState,
  forfeitingUserId: UserId
): CommandResult;
export function projectPlayerView(
  state: GameState,
  viewerUserId: UserId
): PlayerGameView;
export function calculateEnvido(cards: readonly [Card, Card, Card]): number;
/** Retorna 1 si `a` vence a `b`, -1 si `b` vence a `a`, 0 si empatan (parda). */
export function compareCard(a: Card, b: Card): -1 | 0 | 1;
```

`GameState` es privado al servidor, **100% JSON-serializable**, inmutable (`readonly`) y versionable; el motor no expone secretos directamente a los clientes. Todas las transiciones retornan un `Result` discriminado (`ok: true | false`) sin lanzar excepciones para errores de dominio.

- `GameCommand` agrupa únicamente comandos invocables por jugadores.
- Cuando una mano finaliza con ambos puntajes `< 15`, `currentHand.phase` queda en `HAND_FINISHED`; el adaptador de servidor genera un nuevo mazo criptográfico y llama a `dealNextHand(state, shuffledDeck)` (operación exclusiva de servidor).
- Ante vencimiento del plazo de desconexión (DR-05), el servidor llama a `forfeitMatch(state, forfeitingUserId)`, que pasa la partida a `ABANDONED` y emite `MatchFinished` con `reason: 'ABANDONED'`.
- `projectPlayerView(state, viewerUserId)` produce una proyección pura por jugador sin cartas rivales ni secretos internos.

## 5. Requisitos funcionales verificables

- **FR-001:** Generar/validar las 40 cartas españolas únicas con los rangos correctos.
- **FR-002:** `compareCard(a, b)` respeta las 14 categorías de jerarquía de `docs/domain-rules.md` (`1` si `a` vence a `b`, `-1` si `b` vence a `a`, `0` si empatan).
- **FR-003:** El reparto valida las 40 cartas únicas, entrega 3 cartas por jugador sin repeticiones y no persiste las 34 cartas sobrantes en `GameState`.
- **FR-004:** Solo juega carta propia, no jugada, quien tiene `cardTurnUserId` en fase `AWAITING_ACTION`.
- **FR-005:** Resolver una mano con hasta 3 bazas; permitir resolución anticipada, pardas (DR-06) y `dealNextHand` con alternancia de `manoUserId`/`dealerUserId`.
- **FR-006:** Calcular Envido 0–33 y empates a favor de mano.
- **FR-007:** Validar secuencias de Envido, respuestas, re-subidas (DR-01), Falta Envido (DR-02) y suma del marcador.
- **FR-008:** Validar escalada de Truco, respuestas, rechazos, `FOLD_HAND` (DR-04) y puntos adjudicados.
- **FR-009:** Soportar interrupción de Truco por Envido («Envido está primero») según DR-01 y restauración del Truco pendiente si la partida continúa.
- **FR-010:** Terminar partida al alcanzar `score >= 15` (DR-03) o mediante `forfeitMatch` (DR-05), emitir `MatchFinished` único e impedir acciones posteriores.
- **FR-011:** Una acción inválida retorna `{ ok: false, error }` tipado (sin lanzar excepción ni mutar entrada ni estado).
- **FR-012:** El motor produce los mismos eventos/salida para los mismos datos de entrada; `getLegalCommands` es consistente con `applyCommand` (todo comando legal es aceptado; todo comando ilegal es rechazado).
- **FR-013:** Cada mano registra `handIndex` (comenzando en `0`), `manoUserId`, `dealerUserId`, bazas, cantos y puntuación; `ruleSetVersion` no cambia.
- **FR-014:** `projectPlayerView(state, viewerUserId)` proyecta únicamente las cartas del espectador y datos públicos, nunca las cartas del rival.

## 6. Criterios de aceptación (Given / When / Then)

### AC-001 — Baraja sin repetidos

**Dado** un mazo válido mezclado con 40 cartas únicas, **cuando** se inicia una mano, **entonces** los dos jugadores reciben tres cartas distintas entre sí, y ninguna supera las reglas de distribución.

### AC-002 — Carta ajena

**Dado** un turno activo para A, **cuando** A intenta jugar una carta de B o una ya usada, **entonces** se rechaza con `INVALID_CARD`, sin generar eventos ni cambiar estado.

### AC-003 — Truco rechazado

**Dado** un Truco aún no aceptado, **cuando** el rival responde `DECLINE`, **entonces** el emisor obtiene 1 punto y finaliza la mano exactamente una vez.

### AC-004 — Secuencia de Envido

**Dado** un Envido seguido de Real Envido y aceptado, **cuando** se comparan los tantos, **entonces** el mayor obtiene 5 puntos; si hay empate, gana el jugador mano.

### AC-005 — Parda

**Dado** primera baza parda y segunda baza ganada por A, **cuando** se cierra la segunda, **entonces** A gana la mano y no se requiere tercera baza.

### AC-006 — Rechazo de acciones fuera de fase

**Dado** Envido pendiente de respuesta de B, **cuando** A intenta jugar carta, **entonces** se rechaza sin cambios al estado.

### AC-007 — Final de partida

**Dado** un marcador 14–10 y una mano ganada por A con valor 1, **cuando** se aplican los puntos, **entonces** se emite `MatchFinished` con vencedor A y la partida rechaza nuevas jugadas.

### AC-008 — Reproducibilidad

**Dado** estado, actor y comando idénticos, **cuando** se evalúa dos veces sobre copias inmutables, **entonces** resultan el mismo estado y los mismos eventos.

### AC-009 — Información oculta

**Dado** `GameState` completo, **cuando** se invoca `projectPlayerView(state, viewerUserId)` para A, **entonces** solo se retornan las cartas de A (`ownCards`), las cartas ya jugadas en mesa, los comandos legales de A (`legalCommands`) y datos públicos; jamás aparecen las cartas ocultas de B ni información privada del rival.

### AC-010 — «Envido está primero» y corte inmediato a 15 (DR-01, DR-03)

**Dado** un Truco pendiente en primera baza donde el destinatario B aún no jugó carta, **cuando** B canta `CALL_ENVIDO`, **entonces** el Truco queda suspendido mientras se resuelve el Envido (permitiendo a A responder o elevar incluso si ya jugó su primera carta); si el Envido no alcanza 15, se retoma el Truco pendiente con B como destinatario; si el Envido alcanza `score >= 15`, se emite `MatchFinished` de inmediato sin retomar el Truco pendiente.

### AC-011 — Irse al mazo y abandono por servidor (DR-04, DR-05)

**Dado** una partida activa en `AWAITING_ACTION` sin cantos pendientes en el turno de A, **cuando** A envía `FOLD_HAND`, **entonces** B suma el valor de Truco vigente y finaliza la mano; **cuando** B intenta `FOLD_HAND` con un canto pendiente o fuera de su turno, **entonces** se rechaza sin mutar el estado; **cuando** el servidor invoca `forfeitMatch(state, A)` tras vencer el plazo de reconexión (60 s o límite acumulado configurado), **entonces** la partida pasa a `ABANDONED` y emite `MatchFinished` único con vencedor B y `reason: 'ABANDONED'`.

## 7. Invariantes

1. Cada carta aparece a lo sumo una vez por mano; conteos de mano/mesa/descarte consistentes.
2. `score >= 0`; solo eventos de adjudicación pueden incrementar marcador.
3. Un mismo canto pendiente tiene un único destinatario válido (`responderUserId`).
4. No hay dos ganadores del mismo reparto ni dos `MatchFinished`.
5. Entrada `GameState` no se muta; `GameState` y `DomainEvent` son JSON-serializables puros.
6. El resultado es determinista dada la secuencia de mazos inyectados y comandos.
7. Todo comando devuelto por `getLegalCommands` retorna `ok: true` en `applyCommand`, y todo comando fuera de `getLegalCommands` retorna `ok: false`.

## 8. Errores de dominio previstos

`INVALID_CARD`, `NOT_YOUR_TURN`, `ILLEGAL_ACTION`, `INVALID_PHASE`, `MATCH_ALREADY_FINISHED`, `INVALID_DECK`, `INVALID_PLAYER`, `INVALID_RULE_SET`. No entregar stack traces al cliente.

## 9. Bloqueos de especificación

**Resueltos (2026-11-25):** **DR-01 a DR-06** confirmadas formalmente y documentadas como `DECIDIDO` en `docs/domain-rules.md`. No quedan bloqueos normativos abiertos para `SPEC-001`.

## 10. Fuera de alcance / no funcional

- No agregar `Date.now()`, `Math.random()`, almacenamiento, sockets, API HTTP o pagos.
- Tests deben ejecutarse sin levantar infraestructura externa.
- Rendimiento objetivo: transición individual de estado adecuada a tráfico en tiempo real; medir antes de microoptimizar.

## 11. Definición de terminado

Todas las AC automatizadas, invariantes cubiertas, tests, lint y typecheck aprobados, sin dependencias de infraestructura, y reglas del MVP aprobadas/documentadas.
