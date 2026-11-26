# PLAN-002 — Implementación de salas privadas

**Estado:** Propuesto · **Relacionada:** [SPEC-002](spec.md)

## 1. Arquitectura del módulo

`RoomController` (Express) → `RoomService` (casos de uso) → `RoomRepository` (Prisma) + `MatchService` (iniciar partida); `AuthMiddleware` valida sesión. El controlador no conoce reglas de cartas.

## 2. Carpetas objetivo

```text
apps/api/src/
├── modules/
│   ├── auth/{routes,service,repository,schemas}.ts
│   ├── users/{service,repository}.ts
│   ├── rooms/{routes,controller,service,repository,schemas}.ts
│   └── matches/{service,repository}.ts
├── database/{prisma-client,migrations}/
├── middleware/{auth,rate-limit,error-handler}.ts
└── app.ts
```

Los nombres son referenciales; mantener estilo uniforme.

## 3. Persistencia

- Prisma schema para `users`, `rooms`, `room_participants`, `matches`, `match_participants`.
- Datos del motor se guardan con snapshots/eventos según ADR-0002; su implementación completa se conecta en SPEC-003.
- La transacción `startRoomMatch(roomId, idempotencyKey)` bloquea sala, valida dos participantes únicos listos, verifica que no haya partida activa, crea partida, copia rule set y marca `IN_GAME`.
- **Si el endpoint se reintenta**, el backend devuelve resultado preexistente y no reparte nuevamente.

## 4. Flujo de inicio

```mermaid
sequenceDiagram
  participant H as Anfitrión
  participant API as API Express
  participant DB as PostgreSQL
  participant M as MatchService
  H->>API: POST /rooms/:id/start
  API->>API: Validar sesión e Idempotency-Key
  API->>DB: Transacción + lock sala
  DB-->>API: 2 participantes listos, sin match activo
  API->>M: Crear Match con ruleSetVersion
  M->>DB: Persistir Match y participantes
  API->>DB: status=IN_GAME, activeMatchId
  DB-->>API: Commit
  API-->>H: {matchId}
```

En implementación real, el `MatchService` comparte el contexto transaccional para que el commit sea único.

## 5. Seguridad de códigos

- Elegir entropía suficiente contra adivinación; código generado con RNG seguro.
- No exponer listados públicos de salas privadas.
- Rate limit de uniones, creación y login; bloquear intentos automatizados.
- No confiar en `roomId`, `host` o `userId` recibidos sin validar membresía/autenticación.
- Registro de errores sin `joinCode` en texto plano.

## 6. Pruebas

- Unitarias: reglas de sala sin HTTP ni Prisma.
- Integración: endpoints y transacciones contra PostgreSQL de test.
- Concurrencia: dos peticiones start, dos uniones al último asiento.
- Seguridad: tercero/usuario duplicado/código inválido/no autenticado.
- Resiliencia: rollback si falla creación de Match.

## 7. Riesgos

| Riesgo | Respuesta |
|---|---|
| Doble `start` por carreras | Transacción con lock + idempotencia |
| Doble ocupación de asiento | Restricción DB + transacción |
| Invite enumerables | Código seguro + rate limiting |
| Desconexión confunde salida | Presencia separada de membresía |
| Dependencia de SPEC-003 | Interfaz de eventos de aplicación; notificaciones diferidas |

## 8. Revisión de entrega

`POST /rooms`, `join`, `ready`, `start` y `GET /rooms` funcionan desde Postman/cliente de test con dos cuentas; el tercer usuario está correctamente rechazado.
