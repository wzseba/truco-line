# PLAN-003 — Implementación de tiempo real

**Estado:** Propuesto · **Relacionada:** [SPEC-003](spec.md)

## 1. Componentes

```text
Socket.IO Gateway
  -> SocketAuth + RoomAuthorization
  -> MatchCommandHandler
  -> MatchApplicationService
  -> GameEngine (puro)
  -> MatchRepository (PostgreSQL transaccional)
  -> PlayerViewProjector
  -> SocketPublisher (vista por destinatario)
```

`MatchApplicationService` es reutilizable desde WebSocket o tests HTTP/CLI. El publisher no puede mutar reglas ni estado.

## 2. Orden de operaciones e idempotencia

1. Verificar socket/sesión/cookie/origen y pertenencia a partida.
2. Validar entrada y rate limit; extraer `commandId` y `expectedVersion`.
3. Comenzar transacción; bloquear registro de partida (`SELECT ... FOR UPDATE`) o equivalente seguro.
4. Consultar registro de `commandId` **antes** de comparar versión, para que un retry idéntico obtenga ACK anterior.
5. Si comando nuevo y `expectedVersion` distinta de la actual, rechazar sin cambiar estado.
6. Rehidratar snapshot, ejecutar motor y obtener nueva versión/eventos.
7. Guardar snapshot, eventos, `commandId` procesado y versión en **una transacción**.
8. Commit; producir ACK al emisor y proyecciones distintas por jugador.
9. Si se pierde notificación o ACK, la resincronización y el dedupe restablecen coherencia.

## 3. Persistencia recomendada

```text
matches(id, version, status, ...)
match_snapshots(match_id PK, version, private_state_json, updated_at)
match_events(match_id, sequence, command_id, actor_user_id, type, payload_private_json)
processed_commands(match_id, command_id, actor_user_id, request_hash, ack_json, created_at)
```

- `UNIQUE(match_id, command_id)` y `UNIQUE(match_id, sequence)`.
- Si se reutiliza el mismo `commandId` con **payload diferente**, responder `IDEMPOTENCY_KEY_REUSED`.
- No borrar registros de comandos procesados mientras exista riesgo de reintento de la partida.
- `private_state_json` es información sensible y solo puede accederse desde servidor.

## 4. Proyección

`PlayerViewProjector.toView(state, actorUserId)` debe:

- Validar que el receptor es uno de los participantes.
- Incluir únicamente cartas propias y cartas reveladas en mesa.
- Exponer acciones legales derivadas de `getLegalCommands`.
- No serializar estado bruto ni enviar `DomainEvent.payloadPrivate` a clientes.
- Mostrar puntuación y fase con identificadores de asiento públicos.

**Estrategia de emisión:** enviar vistas separadas al socket group específico de cada jugador (`match:{id}:user:{userId}`) tras verificar acceso; no emitir `PlayerGameView` a toda la sala genérica.

## 5. Cliente React

- `useMatchConnection(matchId)`: conectar, unirse, recibir snapshot, resync y mostrar estado de red.
- Estado UI en Zustand para `pendingCommandId`, `lastSeenVersion`, animaciones, banners; no guardar cartas adversarias.
- Deshabilitar botones mientras existe comando en vuelo; **no confiar** en esto como control de seguridad.
- Ante error de versión, solicitar snapshot y limpiar comandos obsoletos.
- Botones generados a partir de `legalActions` del snapshot, con render responsivo.

## 6. Pruebas

- Unitarias: validador de socket, proyectores, serialización de ACK.
- Integración: gateway + DB de test + clientes socket reales.
- Concurrencia: dos comandos simultáneos, retry, reordenamiento de ACK, doble pestaña.
- Recuperación: snapshot + log tras reinicio y reconexión.
- Seguridad: tercero no autorizado, sesión revocada, cliente malicioso que manda `winner`/`score`.
- Red: pérdida de eventos, reconexión, simulación de latencia (con herramientas de test).

## 7. Métricas

- `match_command_latency_ms` (p50/p95), `match_command_rejected_total{code}`.
- `match_resync_total`, `match_reconnections_total`, `match_active_total`.
- `match_snapshot_recovery_failed_total`, `socket_connections_total`.
- No agregar ID de usuario como etiqueta de métrica para evitar cardinalidad extrema.

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| ACK perdido tras commit | Idempotencia con `commandId` persistido |
| Filtración de cartas | Proyección por usuario + tests negativos |
| Acciones simultáneas | Bloqueo transaccional/versionado |
| Snapshot obsoleto | Guardado atómico y comparación de versión |
| Reinicio de backend | Rehidratar de PostgreSQL |
| Multiinstancia futura | Redis adapter + coordinación global por match, no solo Redis pub/sub |

## 9. Criterio de salida

Demostración de una partida entre dos sesiones reales con refresh y reconexión durante un Envido/Truco pendiente, sin mensajes secretos y sin puntajes duplicados.
