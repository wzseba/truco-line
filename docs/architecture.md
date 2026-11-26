# Arquitectura técnica — Truco Online

**Estado:** Aprobado para MVP · **Versión:** 0.2.0 · **Fecha:** 2026-11-25

## 1. Decisiones base

- **Monolito modular** TypeScript en Node.js, con Express y Socket.IO; despliegue inicial de una única instancia.
- Frontend React + TypeScript + Vite + Tailwind CSS; Zustand solo para estado de interfaz/cliente.
- PostgreSQL como fuente persistente; Prisma ORM. Migraciones versionadas.
- Paquete independiente `packages/game-engine`: reglas puras sin transporte ni base de datos.
- `packages/contracts`: tipos compartidos y esquemas públicos Zod, sin secretos del motor.
- Redis **opcional en evolución**, no requisito del MVP.
- Semántica «servidor autoritativo, comandos validados, eventos persistidos, vistas por jugador».

## 2. Diagrama de contenedores

```mermaid
flowchart TD
    A["Cliente React (Web responsive / PWA básica)"] -->|HTTPS REST| B[API Express]
    A <-->|WebSocket Socket.IO| C[Adaptador Realtime]
    B --> D[Servicios de aplicación]
    C --> D
    D --> E[Motor de Truco puro]
    D --> F[(PostgreSQL)]
    D --> G[Puerto Competition]
    G -. futuro, separado .-> H[Adaptador económico autorizado]
```

## 3. Módulos y responsabilidades

| Módulo / paquete | Responsabilidad | No debe hacer |
|---|---|---|
| `auth` | usuarios, sesiones, identidad | decidir turnos |
| `rooms` | sala, acceso, invitación, listo, ciclo | interpretar cartas |
| `matches` | coordinación, persistencia, comandos | codificar reglas en controladores |
| `realtime` | sockets, suscripciones, proyección, reintentos | mutar estado directamente |
| `competitions` | forma de participación y metadatos, modo FREE en MVP | guardar saldo monetario en usuario |
| `game-engine` | reglas, transiciones deterministas, puntuación | importar DB, sockets, pagos o tiempo real |
| `contracts` | modelos públicos y esquemas | contener mazos privados o credenciales |

## 4. Estructura

```text
truco-online/
├── AGENTS.md
├── docs/
│   ├── vision.md
│   ├── architecture.md
│   ├── domain-rules.md
│   └── adr/
├── specs/
│   ├── 001-game-engine/{spec,plan,tasks}.md
│   ├── 002-game-rooms/{spec,plan,tasks}.md
│   └── 003-realtime/{spec,plan,tasks}.md
├── apps/
│   ├── web/src/{components,pages,hooks,stores,services}/
│   └── api/src/modules/{auth,rooms,matches,realtime,competitions}/
├── packages/
│   ├── game-engine/src/{cards,rules,state,tests}/
│   └── contracts/src/
├── pnpm-workspace.yaml
└── docker-compose.yml
```

> Los directorios `apps/`, `packages/` y los archivos de tooling anteriores representan el **repositorio objetivo**; este paquete descargable contiene únicamente documentación.

## 5. Modelo de dominio (esquemático)

- `User(id, displayName, passwordHash, createdAt, status)`; email opcional según diseño de onboarding.
- `Room(id, joinCodeHash/joinCode, hostUserId, status, activeMatchId?, createdAt, expiresAt)`.
- `RoomParticipant(roomId, userId, seat, ready, joinedAt, leftAt?)`; máximo dos activos en MVP.
- `Match(id, roomId, ruleSetVersion, status, version, winnerUserId?, startedAt, endedAt?)`; `manoUserId` y `dealerUserId` de cada mano viven dentro del estado del motor persistido en snapshot.
- `MatchParticipant(matchId, userId, seat, finalScore)`.
- `MatchCommandLog(matchId, commandId, actorUserId, resultingVersion, ackPayload, createdAt)` con restricción `UNIQUE(matchId, commandId)` para idempotencia exacta (un comando puede producir múltiples `MatchEvent`).
- `MatchEvent(matchId, sequence, commandId, actorUserId, type, payloadPrivate, createdAt)`.
- `MatchSnapshot(matchId, version, statePrivate, updatedAt)`.

**Recomendación:** los eventos y snapshots se guardan solo en backend con acceso restringido; contienen estado privado y NO se devuelven enteros por API pública.

**Futuro económico, sin tablas implementadas por ahora:** cuentas, entradas contables, depósitos/retiros, participaciones y liquidaciones en subsistema separado. Para mostrar saldos, consumir una API de cuentas, no recalcularlos del cliente.

## 6. Ciclo de vida

### Sala

```text
OPEN -> READY -> IN_GAME -> FINISHED -> CLOSED
  |         |          |
  +-------> CANCELED <-+
```

`READY` significa que ambos participantes están listos; la transición a `IN_GAME` se hace **una sola vez** bajo transacción. En `FINISHED` puede proponerse revancha, creando un **nuevo `Match`** dentro de la misma sala si la regla de producto lo permite.

### Partida

```text
CREATED -> ACTIVE -> FINISHED
             |
             +-> ABANDONED
             +-> CANCELED (solo política explícita)
```

La mano (reparto) tiene fases internas: `AWAITING_ACTION`, `PENDING_ENVIDO_RESPONSE`, `PENDING_TRUCO_RESPONSE`, `HAND_FINISHED`. El motor decide qué comandos son válidos; no los controla el frontend.

## 7. Flujo de un comando

1. Cliente envía `match:command` con `{ matchId, commandId, expectedVersion, action }`.
2. Middleware verifica sesión; API verifica pertenencia y rol en partida.
3. Valida esquema, tamaño, rate limits y combinación de fase/acción.
4. Servicio adquiere control exclusivo por `matchId` (serialización o bloqueo transaccional).
5. Revisa comando duplicado y `expectedVersion`; si es duplicado devuelve resultado previo, si está obsoleto solicita resincronización.
6. Aplica `game-engine.applyCommand()` sobre estado autorizado.
7. Persiste eventos y snapshot en la **misma transacción** junto con incremento de versión.
8. Publica vistas filtradas por usuario; confirma la operación con `commandId` y versión resultante.

Un comando aceptado no puede quedar anunciado como definitivo antes de su persistencia. El evento de publicación puede reintentarse; los consumidores toleran duplicados por versión/evento.

## 8. Contratos públicos (borrador)

```ts
type MatchCommand = {
  matchId: string;
  commandId: string; // UUID para idempotencia
  expectedVersion: number;
  action:
    | { type: 'PLAY_CARD'; cardId: string }
    | { type: 'CALL_TRUCO' }
    | { type: 'CALL_RETRUCO' }
    | { type: 'CALL_VALE_CUATRO' }
    | { type: 'CALL_ENVIDO' }
    | { type: 'CALL_REAL_ENVIDO' }
    | { type: 'CALL_FALTA_ENVIDO' }
    | { type: 'ACCEPT' }
    | { type: 'DECLINE' }
    | { type: 'FOLD_HAND' };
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

El cliente **no envía `actorUserId` como prueba de identidad**. La identidad se extrae de la sesión establecida. Los tipos se refinan en `specs/003-realtime/`.

## 9. Proyecciones y privacidad

- `InternalGameState`: manos completas, mazo, turnos, historial, reglas y resultados. Solo servidor.
- `PlayerGameView`: cartas del receptor, cartas públicas en mesa, puntuación, fase y opciones legales; nunca cartas del rival ni mazo.
- `ObserverView` (futuro): sin cartas privadas, sujeto a reglas de espectador.
- Los mensajes de sala no incluyen snapshots privados de juego.
- El proceso de reconexión reconstruye la vista desde datos de servidor; no confía en el estado local.

## 10. Persistencia y recuperación

**MVP:** PostgreSQL guarda un snapshot privado por partida, un registro de idempotencia por comando (`MatchCommandLog`) y un log ordenado de eventos (`MatchEvent`). Cada transacción de comando genera `version = version + 1` y `sequence` estable. Para serialización y consistencia en el MVP se utiliza **bloqueo pesimista por fila de `matches` (`SELECT ... FOR UPDATE`) dentro de la transacción** combinado con validación explícita de `version === expectedVersion` y consulta previa de `UNIQUE(matchId, commandId)`. Esto evita carreras tanto en instancia única como en futuro escalado horizontal.

> **Nota sobre frontend PWA:** en el MVP se soporta diseño responsive y manifest instalable básico; no se incorpora Service Worker con caché agresiva que pueda desincronizar versiones de cliente y contratos WebSocket.

- Error antes de commit: comando no aceptado.
- Error después del commit y antes del ACK: el reintento con el mismo `commandId` recupera la respuesta previa.
- Reinicio de backend: recuperar snapshot persistido y reconstruir `PlayerGameView` de cada usuario.
- Publicación eventual: se compara versión, el cliente solicita resync ante saltos; una outbox transaccional podrá incorporarse si se requiere entrega robusta entre instancias.

## 11. Seguridad operacional

- HTTPS/WSS en producción; cookies de sesión `HttpOnly`, `Secure` y `SameSite` acordes al despliegue; controles CSRF en endpoints con cookies; validación de `Origin` del socket.
- Autenticación y autorización en **cada** socket y comando, no solamente al conectar.
- Limitación de frecuencia por usuario/IP; entradas con Zod y longitud limitada.
- Restringir CORS, SQL mediante ORM/queries parametrizadas, contraseñas con Argon2id o equivalente robusto.
- No revelar IDs internos de otros usuarios, secretos, estados privados o metadatos de cartas.
- Revisión de dependencias, despliegue con backups y restauración probada.
- Auditoría con `correlationId`, actor y razón de rechazo sin loguear tokens ni cartas privadas por defecto.

## 12. Escalado previsto (no para implementar hoy)

1. Una única instancia Node.js + PostgreSQL; medir CPU, conexiones concurrentes, latencia p95 y bloqueos de DB.
2. Si la instancia única limita: Redis para presencia y adaptador de Socket.IO, afinidad de sockets y coordinación de comandos **por partida**.
3. Separar servicios solo si hay evidencia operacional; no dividir el motor ni finanzas por anticipación.

## 13. Frontera económica futura

```ts
interface CompetitionSettlementPort {
  onMatchFinished(input: {
    matchId: string;
    resultVersion: number;
    winnerUserId: string;
    participantUserIds: string[];
    ruleSetVersion: string;
  }): Promise<void>;
}
```

La interfaz representa un **evento de resultado**, no una instrucción de transferencia automática. En modo gratuito el adaptador no mueve dinero. El día que exista una modalidad de pago, se necesita otra especificación para reservas previas, conciliación, contabilización de doble entrada, reversos, idempotencia global y estados fallidos. El resultado debe verificarse y liquidarse como máximo una vez.

## 14. ADR relacionados

- [`ADR-0001`](adr/0001-monolito-modular.md) — monolito modular.
- [`ADR-0002`](adr/0002-servidor-autoritativo-y-persistencia.md) — autoridad y recuperación.
- [`ADR-0003`](adr/0003-separacion-financiera.md) — separación económica.
- [`ADR-0004`](adr/0004-sdd-tdd-con-ia.md) — metodología con IA.
