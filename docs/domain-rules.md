# Reglas de dominio — Truco Argentino 1 vs. 1

**Estado:** Aprobado para MVP (variante confirmada) · **Versión de reglas:** `AR-1V1-15-NOFLOR-v1` · **Fecha:** 2026-11-25

> **Fuente de verdad del juego.** No implementar una excepción basándose en recuerdos o en lo que sugiera una IA. El Truco tiene variantes de mesa. Si una regla no está aquí, se registra como decisión pendiente y no se inventa.

## 1. Vocabulario

| Término | Significado en esta implementación |
|---|---|
| Partida (`Match`) | Carrera hasta **15 puntos** de uno de los jugadores |
| Mano (`Hand`) | Reparto de tres cartas por jugador y su resolución |
| Baza (`Trick`) | Jugada de una carta por cada jugador, máximo tres por mano |
| Mano (jugador) | Jugador que juega primero en la primera baza del reparto |
| Pie | El otro jugador, que contesta la baza inicial |
| Parda | Baza empatada por jerarquía de cartas |
| Envido | Desafío sobre tantos de la combinación original de tres cartas |
| Truco | Desafío que sube el valor en puntos de la mano |

No usar `round` indiscriminadamente: en código preferir `hand` y `trick`.

## 2. Configuración del reglamento MVP

| Atributo | Propuesta |
|---|---|
| Jugadores | Exactamente 2 |
| Equipos | No hay compañeros |
| Objetivo de partida | 15 puntos |
| Baraja | 40 cartas: espadas, bastos, oros, copas; valores 1–7, 10–12 |
| Cartas por jugador y por mano | 3, sin reposición |
| Flor | Deshabilitada |
| Mano inicial | Primer jugador elegido por servidor al comenzar la partida; alterna en cada reparto |
| Repartidor | Jugador opuesto al mano; alterna con él |
| Truco | Truco, retruco, vale cuatro |
| Envido | Envido (hasta dos), real envido, falta envido |
| Dinero | Sin dinero real; puntos del tanteador exclusivamente |

La **configuración de reglas se fija al crear la partida** y se persiste mediante `ruleSetVersion`. No modificarla en una partida en curso.

## 3. Jerarquía de cartas para bazas

De mayor a menor (empates cuando la fuerza es igual):

| Fuerza (1 = máxima) | Cartas |
|---|---|
| 1 | 1 de espadas |
| 2 | 1 de bastos |
| 3 | 7 de espadas |
| 4 | 7 de oros |
| 5 | Todos los 3 |
| 6 | Todos los 2 |
| 7 | 1 de oros y 1 de copas |
| 8 | Todos los 12 |
| 9 | Todos los 11 |
| 10 | Todos los 10 |
| 11 | 7 de bastos y 7 de copas |
| 12 | Todos los 6 |
| 13 | Todos los 5 |
| 14 | Todos los 4 |

**Invariantes:** no se repiten cartas dentro de un mismo reparto; comparar jerarquía no depende de palo fuera de las excepciones precedentes; el cliente no define la fuerza de una carta.

## 4. Reparto y secuencia

1. Un adaptador del servidor mezcla criptográficamente las 40 cartas y pasa al motor la baraja resultante.
2. El motor valida que el mazo contenga las 40 cartas únicas, distribuye tres cartas únicas a cada participante y descarta las 34 cartas no repartidas (en 1 vs. 1 sin reposición no se utilizan en la mano; no persistirlas en el estado reduce tamaño de snapshot y superficie de filtración).
3. El jugador `manoUserId` inicia la primera baza; el ganador de cada baza no empatada inicia la siguiente.
4. Si una baza queda parda, la siguiente la inicia el jugador que tenía derecho a salir en esa baza; el beneficio final de una triple parda es para el jugador mano.
5. La mano concluye al determinar el ganador según bazas o por rechazo del Truco/abandono según reglas.
6. El servidor asigna los puntos y abre un nuevo reparto con mano y repartidor alternados, salvo fin de partida.

## 5. Resultado de bazas y pardas

- Gana la mano quien consigue **dos bazas**.
- Si se empata la **primera**, decide la segunda; si se empata también, decide la tercera; si empatan las tres, gana el jugador mano.
- Si hay un ganador en la primera y la **segunda** es parda, gana quien ganó la primera.
- Si la primera y la segunda tienen ganadores distintos, decide la tercera; si la tercera es parda, gana quien ganó la primera.
- Si la primera es parda y la segunda tiene ganador, termina la mano sin necesidad de tercera.
- La finalización anticipada elimina jugadas innecesarias; no se reparten otras cartas para cerrar una mano ya decidida.

**Tests obligatorios:** PPP (triple parda), P-A (parda y gana A), A-P, A-B-P, A-B-A, A-B-B, A-A, B-B.

## 6. Envido: tantos

Las cartas 1–7 suman su valor y 10, 11 y 12 valen **0**.

- Si hay dos o tres cartas del mismo palo: elegir las **dos de mayor valor de Envido** de ese palo, sumar ambas y agregar 20.
- Si no hay dos cartas del mismo palo: tomar el mayor valor individual.
- Los tantos se calculan con las **tres cartas originales repartidas** aun si ya se jugó una (en los casos en los que el canto sea válido).
- En empate de tantos, gana el **jugador mano**.
- Máximo: 33 (7 + 6 del mismo palo); mínimo posible: 0.

Ejemplos: 7 + 6 de espadas = 33; 12 + 11 del mismo palo = 20; tres palos distintos con 7 como mayor = 7.

## 7. Envido: ventana, respuestas y puntos

**Regla de ventana aprobada (DR-01):** un jugador puede **iniciar** Envido solo si está en la primera baza, no ha jugado su primera carta y el Envido no ha quedado resuelto. La interacción «el Envido está primero» suspende temporalmente una respuesta pendiente al Truco de primera baza cuando el jugador que responde al Truco inicia el Envido antes de jugar su primera carta. Una vez iniciado el Envido (directamente o mediante «Envido está primero»), el destinatario puede responder (`ACCEPT` / `DECLINE`) o **elevar** conforme a la tabla de secuencias aunque ya haya jugado su primera carta. Si el Envido se resuelve sin alcanzar 15, se retoma el Truco pendiente si existía.

Secuencias habilitadas para el MVP:

| Canto o escalada | Valor si se acepta | Puntos si se rechaza el último canto |
|---|---:|---:|
| Envido | 2 | 1 |
| Envido, Envido | 4 | 2 |
| Real Envido | 3 | 1 |
| Envido, Real Envido | 5 | 2 |
| Envido, Envido, Real Envido | 7 | 4 |
| Falta Envido directo | Ver abajo | 1 |
| Envido, Falta Envido | Ver abajo | 2 |
| Real Envido, Falta Envido | Ver abajo | 3 |
| Envido, Real Envido, Falta Envido | Ver abajo | 5 |
| Envido, Envido, Real Envido, Falta Envido | Ver abajo | 7 |

- Cada nueva subida implica aceptar el canto anterior **a los efectos de la penalidad si se rechaza la subida**, pero no adjudica puntos de manera inmediata.
- Los cantos válidos dependen de la secuencia; no permitir Envido ilimitado, Envido tras Real Envido ni subidas que retrocedan de nivel.
- Ante `ACCEPT`, resolver los tantos y asignar el valor acumulado (o falta Envido).
- Ante `DECLINE`, asignar los puntos de la última columna al **emisor del último canto**.
- Si un Envido ya se resolvió, no se puede volver a cantar Envido en esa mano.
- La adjudicación de Envido se realiza de manera atómica y una sola vez.

**Falta Envido para esta variante a 15 (DR-02):** valor = `15 - max(scoreJugadorA, scoreJugadorB)` tomado **antes de resolver el canto**, sin distinguir malas ni buenas (incluso si `max = 14`, en cuyo caso vale 1 punto). Si ya hay una partida ganada no puede cantarse.

## 8. Truco: valor de la mano

| Estado | Puntos si se acepta y se gana | Puntos adjudicados si el rival rechaza |
|---|---:|---:|
| Sin Truco | 1 | — |
| Truco | 2 | 1 al que cantó Truco |
| Retruco | 3 | 2 al que cantó Retruco |
| Vale cuatro | 4 | 3 al que cantó Vale cuatro |

- **Iniciar Truco** o **elevar un Truco ya aceptado** (por quien posee el derecho a subir / «el quiero»): solo en fase `AWAITING_ACTION`, mientras la mano no esté resuelta y **en el propio turno de carta** (`cardTurnUserId === actorUserId`), antes de jugar la carta de ese turno.
- **Elevar en respuesta directa** (Truco → Retruco, Retruco → Vale cuatro): permitido para el destinatario en fase `PENDING_TRUCO_RESPONSE`, aun cuando ya haya jugado su última carta en la baza en curso. Una subida directa equivale a aceptar el canto anterior.
- Solo el bando que **aceptó el canto anterior** tiene derecho a elevarlo posteriormente; no se puede re-subir un canto propio.
- Cuando hay respuesta pendiente, solo el destinatario puede responder/elevar conforme a la fase.
- `DECLINE` del Truco termina la mano de inmediato, adjudica la penalidad al emisor del canto y descarta puntos adicionales del tanteador de Truco para esa mano. Un Envido previamente resuelto conserva sus puntos.
- Si no hay Truco cantado, el ganador de la mano recibe 1 punto.

## 9. Prioridad de cantos

- Envido (si legal en su ventana) se resuelve antes del Truco cuando se produce el caso «Envido está primero».
- Mientras haya un Envido pendiente no se pueden jugar cartas ni resolver Truco; terminado el Envido, se restablece la respuesta de Truco pendiente si la partida continúa.
- Nunca se consumen dos respuestas diferentes con un único `ACCEPT` ambiguo: la fase identifica exactamente a qué canto responde.
- Las acciones legales se derivan del estado; **no** se mantienen reglas duplicadas en botones del frontend.

## 10. Finalización y puntajes

- `score >= 15` finaliza la partida de inmediato; no hay puntaje monetario.
- Si un Envido resuelto alcanza o supera 15 (DR-03), la partida finaliza de inmediato sin continuar bazas ni retomar Truco pendiente.
- Cada adjudicación en el motor genera un evento con `reason`, `points`, `beneficiaryUserId` y `handIndex`; el número de `version` de persistencia lo asigna la capa de aplicación (`matches`).
- Nunca aplicar puntos dos veces por respuesta duplicada, reconexión o publicación repetida.
- El resultado final `MatchFinished` incluye ganador, puntajes, `reason` (`SCORE_REACHED` | `ABANDONED`) y `ruleSetVersion`.

## 11. Estados de dominio y comandos

**Fases de mano (`HandPhase`):** `AWAITING_ACTION` ↔ `PENDING_ENVIDO_RESPONSE` / `PENDING_TRUCO_RESPONSE` → `HAND_FINISHED`. El reparto ocurre de forma atómica al crear la partida (`createGame`) o al iniciar la siguiente mano (`dealNextHand`), sin fase persistida `DEALING`.

**Estados de partida en el motor (`MatchStatus`):** `ACTIVE` → `FINISHED` | `ABANDONED`.

Comandos de jugador (`GameCommand`): `PLAY_CARD`, `CALL_TRUCO`, `CALL_RETRUCO`, `CALL_VALE_CUATRO`, `CALL_ENVIDO`, `CALL_REAL_ENVIDO`, `CALL_FALTA_ENVIDO`, `ACCEPT`, `DECLINE`, `FOLD_HAND`. Transiciones de servidor (no invocables por cliente): `dealNextHand` y `forfeitMatch`. **Cada acción se valida por estado, actor y reglas.**

**Invariantes:** una carta solo se juega una vez; no se altera el historial de bazas; los tantos se calculan de la mano original; una mano tiene un solo ganador; la partida tiene un solo resultado final; nunca existe `score < 0`.

## 12. Decisiones de variante (confirmadas para `AR-1V1-15-NOFLOR-v1`)

> **Estado:** decisiones **DR-01 a DR-06 confirmadas formalmente el 2026-11-25** para el perfil `AR-1V1-15-NOFLOR-v1`.

- **DR-01 — Ventana de Envido:** `DECIDIDO (2026-11-25)`. Solo quien no jugó su primera carta en la 1.ª baza puede **iniciar** Envido. Durante la primera baza, el Envido tiene prioridad sobre un Truco pendiente («Envido está primero»), suspendiendo temporalmente dicho Truco. Una vez iniciado el Envido (directamente o sobre un Truco pendiente), el jugador que responde puede aceptar, rechazar o **elevar** según la tabla de secuencias incluso si ya jugó su primera carta. Si el Envido se resuelve sin alcanzar 15, se restablece el Truco pendiente con el mismo destinatario. *Consecuencia:* evita bloquear re-subidas del mano cuando el pie abre Envido tras la primera carta, y exige suspender/reanudar el Truco pendiente en el motor.
- **DR-02 — Falta Envido a 15:** `DECIDIDO (2026-11-25)`. Valor = `15 - max(scoreA, scoreB)` antes de resolver el canto, sin distinguir malas ni buenas (si `max = 14`, vale 1 punto). *Consecuencia:* simplifica el cálculo y vuelve predecible el cierre en partidas a 15 puntos, pero cambia respecto a variantes con «malas/buenas».
- **DR-03 — Corte inmediato en 15:** `DECIDIDO (2026-11-25)`. Si un Envido (aceptado o rechazado) lleva a `score >= 15`, la partida finaliza de inmediato sin jugar bazas ni retomar Truco pendiente. *Consecuencia:* evita jugadas irrelevantes tras alcanzarse el objetivo de la partida, incluso si el ganador de la partida ya iba en desventaja en un Truco pendiente.
- **DR-04 — Irse al mazo (`FOLD_HAND`):** `DECIDIDO (2026-11-25)`. Incluido en el contrato MVP: deshabilitado ante cualquier canto pendiente; habilitado en `AWAITING_ACTION` únicamente en el turno del actor (`cardTurnUserId === actorUserId`). Adjudica al rival el valor de Truco vigente (1 si no hubo Truco; 2/3/4 si hubo Truco/Retruco/Vale cuatro aceptado), sin penalidad adicional por «mazo en primera», y conservando los puntos de Envido ya resueltos. *Consecuencia:* elimina ambigüedades con cantos pendientes y omite la regla de «2 puntos por irse al mazo en primera sin Envido».
- **DR-05 — Inactividad y abandono:** `DECIDIDO (2026-11-25)`. Durante desconexión, el servidor mantiene la partida en pausa con una ventana de gracia inicial de **60 segundos** por reconexión y **límites acumulados configurables** por jugador/partida, gestionados mediante reloj externo (nunca dentro del motor). Vencido el plazo de gracia o el límite acumulado configurado, el servidor invoca `forfeitMatch` en el motor, que pasa la partida a `ABANDONED`, adjudica victoria al rival y emite `MatchFinished` auditable con `reason: 'ABANDONED'`. Nunca se juega una carta automática. *Consecuencia:* preserva integridad competitiva y pureza sin reloj dentro del motor, exigiendo un scheduler/timer y seguimiento de tiempo acumulado de desconexión en la capa de infraestructura.
- **DR-06 — Orden de salida después de parda:** `DECIDIDO (2026-11-25)`. Tras una baza parda mantiene derecho a salir el jugador que abrió esa baza (en 1 vs. 1, ante 1.ª parda o 1.ª y 2.ª pardas, vuelve a salir `manoUserId`). *Consecuencia:* mantiene la ventaja de salida del mano tras empates consecutivos.

**Proceso:** cualquier cambio posterior a estas decisiones aprobadas requerirá una nueva versión de reglamento (`AR-1V1-15-NOFLOR-v2`) o un ADR sin alterar partidas ya iniciadas.

## 13. Casos de prueba mínimos

1. Jerarquía completa y empates equivalentes.
2. 40 cartas válidas, únicas y exactamente 3 por jugador.
3. Combinaciones de Envido 0, 7, 20, 33; tres cartas mismo palo sin flor.
4. Envido empatado favorece al jugador mano.
5. Todas las secuencias de tabla de Envido aceptadas y rechazadas.
6. Truco → Retruco → Vale cuatro, aceptar y rechazar cada nivel.
7. Truco pendiente con Envido intercalado (DR-01).
8. Todos los patrones de bazas de sección 5.
9. Primera carta jugada: intento de cantar fuera de ventana no modifica estado.
10. Acción de carta ajena, fuera de turno, duplicada y fase incorrecta se rechaza.
11. `score=14`, ganar 1, 2 o falta Envido: partida finalizada una vez.
12. La misma acción repetida no genera puntos duplicados (garantía conjunta motor + aplicación).

## 14. Referencias contrastadas (no sustituyen decisiones del producto)

- https://www.trucoargentino.com.ar/reglas/
- https://truco.ar/reglas
- https://www.trucoargento.com.ar/reglamento

Estos reglamentos pueden tener diferencias de modalidad y reglas de mesa. La implementación debe responder **al perfil aprobado de este documento**, no a todas las variantes simultáneamente.
