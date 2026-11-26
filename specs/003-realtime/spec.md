# SPEC-003 — Juego en tiempo real, sincronización y reconexión

**Estado:** Propuesto · **Prioridad:** P0 · **Versión:** 0.1.0 · **Dependencias:** SPEC-001 y SPEC-002

## 1. Objetivo

Conectar dos clientes mediante Socket.IO para ejecutar comandos sobre un único estado autoritativo, publicar vistas individualizadas, soportar reintentos e interrupciones de red y recuperar partidas desde PostgreSQL sin doble puntaje.

## 2. Alcance

**Incluye:** autenticación de socket, suscripción a partida, envío/ACK de comandos, versionado, proyecciones, eventos, reconexión, límites de frecuencia, persistencia transaccional y casos de carrera.

**Excluye:** chat libre, espectadores, streaming de partidas, torneos, Redis multiinstancia y movimientos de dinero real.

## 3. Historias de usuario

- **US-301:** Como jugador, quiero que mi jugada aparezca en el otro navegador casi inmediatamente.
- **US-302:** Como jugador, quiero ver mi mano sin exponer cartas al rival.
- **US-303:** Como usuario desconectado, quiero reconectar y recuperar mi partida y fase actual.
- **US-304:** Como sistema, quiero evitar que dos mensajes iguales provoquen dos jugadas o puntajes.
- **US-305:** Como operador técnico, quiero reconstruir un error mediante registros ordenados y versiones.

## 4. Eventos Socket.IO (propuesta)

| Dirección | Evento | Datos | Propósito |
|---|---|---|---|
| Cliente → servidor | `match:join` | `{matchId}` | Suscribirse con autorización |
| Servidor → cliente | `match:snapshot` | `PlayerGameView` | Vista íntegra inicial o resync |
| Cliente → servidor | `match:command` | `MatchCommand` | Intento de acción |
| Servidor → cliente | ACK de comando | `CommandAck` | Confirmación de resultado del intento |
| Servidor → cliente | `match:state` | `{matchId,version,view}` | Estado posterior a acción aceptada |
| Servidor → cliente | `match:finished` | `MatchPublicResult` | Resultado final |
| Cliente → servidor | `match:resync` | `{matchId,lastSeenVersion}` | Solicitar snapshot actual |
| Servidor → cliente | `match:error` | `{code,message,currentVersion?,correlationId}` | Error no asociado a ACK individual |

Los nombres son consistentes con `docs/architecture.md`. Definir esquemas Zod y versiones antes de implementar.

## 5. Contrato `MatchCommand`

```ts
type MatchCommand = {
  matchId: string;
  commandId: string;        // UUID único por intento lógico
  expectedVersion: number; // versión observada por jugador
  action: GameCommand;      // acciones definidas por SPEC-001
};

type CommandAck =
  | { ok: true; commandId: string; newVersion: number }
  | {
      ok: false;
      commandId: string;
      code: string;
      message: string;
      currentVersion?: number;
      correlationId: string;
    };
```

`actorUserId` proviene de la sesión asociada al socket y se verifica **para cada comando**. Nunca aceptar `userId`, `winner`, `newScore`, `handCards` ni `deck` arbitrarios en payload de cliente.

## 6. Requisitos funcionales

- **FR-301:** Rechazar socket no autenticado o conexión con `Origin` no admitido.
- **FR-302:** Verificar pertenencia a partida en `match:join`, `command` y `resync`.
- **FR-303:** Retornar proyección privada correcta solo al socket del usuario correspondiente.
- **FR-304:** Serializar comandos por partida y validar versión `expectedVersion`.
- **FR-305:** El reintento con el **mismo `commandId`** devuelve resultado anterior sin aplicar de nuevo.
- **FR-306:** Comando con versión obsoleta no ejecutado responde `VERSION_CONFLICT` y versión actual.
- **FR-307:** Persistir estado y eventos **en una transacción** antes de publicar.
- **FR-308:** Tras desconexión o refresh, restaurar snapshot sin romper turno, mano ni desafíos pendientes.
- **FR-309:** Publicar finalización una sola vez a nivel persistencia, tolerando reenvíos de notificación.
- **FR-310:** Controlar conexiones simultáneas del mismo usuario; varias pestañas pueden observar, pero solo comandos válidos por sesión y versión prosperan.
- **FR-311:** Rate limit de comandos, validación de tamaños, trazas sin secretos.
- **FR-312:** Política de desconexión y timeout controlada por backend, según DR-05.

## 7. Vistas por jugador

```ts
type PlayerGameView = {
  matchId: string;
  version: number;
  ruleSetVersion: string;
  status: 'ACTIVE' | 'FINISHED' | 'ABANDONED';
  scores: { self: number; opponent: number };
  ownCards: Array<{ id: string; suit: string; rank: number }>;
  playedCards: Array<{ actorSeat: 0 | 1; card: { suit: string; rank: number } }>;
  manoSeat: 0 | 1;
  currentTurnSeat?: 0 | 1;
  pendingChallenge?: { kind: 'TRUCO' | 'ENVIDO'; label: string; responderSeat: 0 | 1 };
  legalCommands: LegalCommand[];
  publicResult?: { winnerSeat: 0 | 1; reason: string };
};
```

No incluir en la vista `opponentCards`, `shuffledDeck`, seed de RNG, ni snapshots de otros jugadores. Los mensajes deben ser **distintos** por usuario aunque compartan número de versión.

## 8. Criterios de aceptación

- **AC-301:** A juega carta legal; A y B ven nueva carta en mesa, pero B no recibe las cartas restantes de A.
- **AC-302:** Un tercer usuario intenta unirse al room socket; el servidor responde `FORBIDDEN` y no filtra snapshot.
- **AC-303:** A envía el mismo `commandId` dos veces por reconexión; el estado avanza una sola versión.
- **AC-304:** A y B actúan sobre la misma versión; se acepta únicamente el comando legal serializado, el otro recibe conflicto o error de fase.
- **AC-305:** Reiniciar servidor tras commit y reconectar: partida, mano, turnos y puntajes coinciden con lo persistido.
- **AC-306:** Si se pierde una notificación `match:state`, el cliente detecta salto de versión y solicita `match:resync`.
- **AC-307:** Comando enviado desde una sesión revocada se rechaza aunque el socket estuviera previamente unido.
- **AC-308:** Si una partida termina, se emite resultado coherente y los siguientes comandos no modifican puntuación.
- **AC-309:** Un error de base de datos no produce ACK exitoso ni un evento autoritativo de victoria.
- **AC-310:** Tras reconectar, una persona no ve una versión parcial o datos privados ajenos.

## 9. Recuperación y conectividad

- Estado persistido en DB, no en memoria del navegador.
- Cliente almacena solo `lastSeenVersion` y comandos en vuelo con `commandId`; no utiliza ese estado para decidir ganador.
- Al reconectar se autentica, revalida membresía y pide snapshot.
- El servidor no marca fin de partida inmediatamente al perder un socket: aplica una política de gracia configurable.
- Configuraciones de gracia/timeout se documentarán en DR-05 y se probarán con un reloj controlado por adaptador (no dentro del motor puro).

## 10. Condiciones operativas

- HTTPS/WSS y orígenes permitidos en despliegue.
- ACK al cliente posterior al commit; tolerar redelivery del mensaje al detectar versión.
- Un evento socket no es evidencia financiera ni orden de pago.
- Logs sin manos privadas ni códigos de sala; identificadores de correlación para investigación.

## 11. Definición de terminado

Prueba E2E con dos navegadores completes partida; reconexión funciona tras refresh y reinicio controlado; doble comando no altera resultado; contrato de proyección pasa pruebas de secretos.
