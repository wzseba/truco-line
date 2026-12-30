# TASKS-001 — Backlog del motor de Truco

**Estado:** `T000`–`T018` completadas (`SPEC-001` completa y verificada). Las casillas marcadas corresponden únicamente a trabajo verificado.

## Definición de reglas y preparación

- [x] **T000 (P0):** validar definitivamente DR-01 a DR-06 en `docs/domain-rules.md` y alinear contratos y criterios de aceptación de `SPEC-001` antes de implementar lógica del motor. **Verificación:** DR-01 a DR-06 confirmadas formalmente (incluyendo prioridad de Envido en primera baza con re-subida tras primera carta y 60 s iniciales + límites acumulados en DR-05) y criterios AC-001 a AC-011 coherentes.
- [x] **T001 (P0):** inicializar Git + `.gitignore`, `pnpm workspaces`, `packages/game-engine`, TypeScript estricto (`tsc --noEmit`), Vitest, Biome (linter y formatter), scripts `test`, `lint`, `typecheck` y reglas de independencia y pureza del motor. **Verificación:** dependencias instaladas, `pnpm lint`, `pnpm typecheck`, `pnpm test` y resolución de workspace en verde (`packages/game-engine/src/tests/setup-and-purity.test.ts`).
- [x] **T002 (P0):** modelar cartas, `GameState` (`readonly`, JSON-serializable, `cardTurnUserId` separado de `pendingChallenge.responderUserId`), comandos, `CommandResult`, eventos, `PlayerGameView` y errores tipados. **Verificación:** sin `any` en contrato público; test de tipos y serializabilidad (`packages/game-engine/src/tests/contracts-and-types.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).

## Cartas y bazas

- [x] **T003 (P0):** crear baraja española de 40 cartas únicas (`createDeck`) y validador de mazo. **Prueba:** 4 palos × 10 rangos; IDs únicos; rechazo de duplicados o tamaño inválido con `INVALID_DECK` (`packages/game-engine/src/tests/deck.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T004 (P0):** implementar `compareCard` (`1` = `a` vence a `b`, `-1` = `b` vence a `a`, `0` = parda). **Prueba:** 14 niveles de fuerza y todos los empates equivalentes (`packages/game-engine/src/tests/ranking.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T005 (P0):** implementar `createGame` y reparto determinista desde mazo inyectado sin persistir las 34 cartas sobrantes. **Prueba:** 3 cartas por jugador, ninguna duplicada, no mutar entrada (`packages/game-engine/src/tests/deal.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T006 (P0):** implementar turno de carta (`cardTurnUserId`), `PLAY_CARD` y rechazo de carta ajena/repetida/fuera de turno. **Prueba:** invariantes de cartas antes y después; `INVALID_CARD` / `NOT_YOUR_TURN` (`packages/game-engine/src/tests/tricks.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T007 (P0):** resolver bazas, pardas según DR-06, mano/pie, finalización anticipada y adjudicación de mano. **Prueba:** tabla completa de patrones en `domain-rules.md` (`PPP`, `P-A`, `A-P`, `A-B-P`, `A-B-A`, `A-B-B`, `A-A`, `B-B`) (`packages/game-engine/src/tests/tricks.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).

## Cantos, abandono y finalización

- [x] **T008 (P0):** implementar cálculo de tantos del Envido (`calculateEnvido`). **Prueba:** valores 0, 7, 20, 33 y tres cartas del mismo palo sin flor (`packages/game-engine/src/tests/envido.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T009 (P0):** implementar estados, ventanas y escaladas de Envido según DR-01 y DR-02 (incluyendo re-subida del mano tras 1.ª carta jugada y Falta Envido). **Prueba:** todas las filas de la tabla de aceptados/rechazados y empate favorable a mano (`packages/game-engine/src/tests/envido.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T010 (P0):** implementar Truco/Retruco/Vale cuatro y propiedad de «el quiero» (`trucoRaiseOwnerUserId`). **Prueba:** escaladas en turno y en respuesta directa, rechazos 1/2/3, cierre con 2/3/4, rechazo de auto-subida (`packages/game-engine/src/tests/truco.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T011 (P0):** implementar suspensión/reanudación por «Envido está primero» según DR-01 y DR-03. **Prueba:** Truco pendiente → Envido → respuesta → retoma Truco (o corta en 15 si Envido define la partida) (`packages/game-engine/src/tests/truco.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T012 (P0):** implementar `FOLD_HAND` según DR-04 (solo en `AWAITING_ACTION` y turno propio, sin cantos pendientes, adjudica valor de Truco vigente). **Prueba:** aceptado sin cantos y con Truco aceptado; rechazado ante cantos pendientes o fuera de turno (`packages/game-engine/src/tests/truco.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T013 (P0):** implementar puntajes, corte inmediato en 15 (DR-03), `dealNextHand(state, shuffledDeck)` con alternancia de mano/repartidor y `forfeitMatch(state, forfeitingUserId)` (DR-05). **Prueba:** partido 14–x, corte inmediato por Envido o baza, cambio de mano, abandono auditable y único `MatchFinished` (`packages/game-engine/src/tests/deal.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).

## Comandos legales, proyección y calidad

- [x] **T014 (P0):** implementar `getLegalCommands(state, actorUserId)` y probar consistencia estricta con `applyCommand`. **Prueba:** en todas las fases y roles, todo comando legal retorna `ok: true` y todo ilegal retorna `ok: false` (`packages/game-engine/src/tests/legal-commands.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T015 (P0):** implementar `projectPlayerView(state, viewerUserId)` (`AC-009`). **Prueba:** expone solo `ownCards`, mesa pública, `legalCommands` y puntajes; nunca filtra cartas del rival ni estado privado (`packages/game-engine/src/tests/projection.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T016 (P0):** tests de estado inmutable, determinismo, serializabilidad JSON y acciones ilegales. **Prueba:** `deepFreeze`, misma entrada → misma salida, comandos inválidos no mutan estado ni emiten eventos (`packages/game-engine/src/tests/invariants.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T017 (P0):** tests de secuencias completas de partidas multi-mano sin UI (`match-flow.test.ts`). **Prueba:** al menos 3 escenarios representativos hasta 15 puntos + escenario de abandono (`packages/game-engine/src/tests/match-flow.test.ts`, `pnpm test`, `pnpm typecheck`, `pnpm lint`).
- [x] **T018 (P0):** publicar exports del paquete, verificar reglas Biome y tests de pureza, y ejecutar `test`, `lint`, `typecheck`. **Verificación:** evidencias de ejecución real de todos los comandos (`packages/game-engine/src/tests/setup-and-purity.test.ts`, 12 archivos / 123 tests en verde en `pnpm test`, `pnpm lint` y `pnpm typecheck`).

## Orden recomendado y paralelismo

`T000 (hecho) → T001 (hecho) → T002 → [T003,T004,T008] → [T005,T006,T007] → [T009,T010] → T011 → [T012,T013] → [T014,T015] → [T016,T017] → T018`.

**Criterio de salida:** [SPEC-001](spec.md) cumplida con todas las AC (AC-001 a AC-011) automatizadas y verificadas.
