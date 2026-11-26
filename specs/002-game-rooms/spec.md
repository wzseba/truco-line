# SPEC-002 — Salas privadas y ciclo de vida de partidas

**Estado:** Propuesto · **Prioridad:** P0 · **Versión:** 0.1.0 · **Dependencias:** contratos de SPEC-001

## 1. Objetivo

Permitir a dos usuarios autenticados crear una sala privada, entrar con código o enlace, marcarse listos, iniciar una **única partida a la vez**, consultar su estado y cerrarla. La sala maneja participantes; el motor maneja el juego.

## 2. Incluye / excluye

**Incluye:** identidad mínima, creación de sala, invitaciones privadas, dos asientos, confirmación de listo, transacción de inicio, persistencia e historial básico, desvinculación/control de acceso.

**Excluye:** matchmaking público, lista pública de salas, equipos 2v2/3v3, espectador, chat, depósitos, torneos y apuestas monetarias.

## 3. Historias

- **US-201:** Como usuario registrado, quiero crear una sala y recibir un código compartible.
- **US-202:** Como invitado autenticado, quiero unirme a una sala con lugar libre.
- **US-203:** Como participante, quiero saber si el rival está listo y comenzar solo cuando ambos aceptan.
- **US-204:** Como anfitrión, quiero poder cancelar una sala que aún no empezó.
- **US-205:** Como sistema, quiero impedir que una sala inicie dos partidas por dos clics simultáneos.
- **US-206:** Como usuario, quiero consultar mis últimas partidas finalizadas.

## 4. Modelo de estado

```text
OPEN -> READY -> IN_GAME -> FINISHED -> CLOSED
  |         |          |
  +-------> CANCELED <-+  (políticas según estado)
```

- `OPEN`: creada, admite máximo dos participantes y ninguno debe ser expulsado automáticamente solo por desconexión breve.
- `READY`: los dos miembros están presentes lógicamente y confirmaron listo.
- `IN_GAME`: tiene un `activeMatchId`, solo una partida activa a la vez.
- `FINISHED`: resultado persistido, opcional revancha en fase posterior.
- `CANCELED`: cancelación previa al juego, por anfitrión o expiración de sala vacía.
- `CLOSED`: cierre administrativo o fin de vigencia.

**Nota:** presencia por socket (`online/offline`) no equivale a membresía de sala; desconectar no borra automáticamente al participante.

## 5. Requisitos funcionales

- **FR-201:** Crear sala autenticada con `roomId` UUID y `joinCode` aleatorio suficientemente impredecible.
- **FR-202:** Entrar por código válido y sala disponible; como máximo 2 cuentas únicas activas.
- **FR-203:** Impedir entrada de tercero, del mismo usuario como segundo asiento y de usuarios bloqueados/no autorizados.
- **FR-204:** `ready=true/false` solo para participantes; cambio idempotente.
- **FR-205:** Iniciar partida **una sola vez** cuando ambos están listos; el backend inicia transacción, crea `Match` y bloquea nuevos inicios simultáneos.
- **FR-206:** Sala y partida conservan propietario/participantes/scores y `ruleSetVersion`.
- **FR-207:** Consulta de sala devuelve información pública y status, no cartas ni estado privado.
- **FR-208:** Cancelar o salir aplica reglas de estado; después de `IN_GAME` la salida se trata como solicitud de abandono, no como borrado de partida.
- **FR-209:** Historial de últimas partidas del usuario paginado, con resultado público.
- **FR-210:** Crear y expirar invitaciones según configuración; no registrar códigos íntegros en logs.

## 6. Contratos HTTP propuestos

Las respuestas y códigos definitivos se versionan en `packages/contracts`; estos son contratos de intención:

| Método | Ruta | Propósito | Respuesta |
|---|---|---|---|
| `POST` | `/v1/auth/register` | Alta básica | `201` |
| `POST` | `/v1/auth/login` | Crear sesión | `200` |
| `POST` | `/v1/auth/logout` | Finalizar sesión | `204` |
| `POST` | `/v1/rooms` | Crear sala | `201 {roomId,joinCode}` |
| `POST` | `/v1/rooms/join` | Unirse por código | `200 {room}` |
| `GET` | `/v1/rooms/:id` | Consultar sala | `200 {room}` |
| `PATCH` | `/v1/rooms/:id/ready` | Establecer `ready` | `200 {room}` |
| `POST` | `/v1/rooms/:id/start` | Intentar comenzar | `200 {matchId}` o `409` |
| `POST` | `/v1/rooms/:id/leave` | Salir/cancelar según estado | `200` o `409` |
| `GET` | `/v1/me/matches` | Historial paginado | `200 {items,nextCursor}` |

No incluir `actorUserId` aportado por el cliente como autoridad. `start` necesita llave idempotente; usar header `Idempotency-Key` y validación de sesión. Para el MVP la creación de partida puede ser automática ante dos `ready=true`, pero **elegimos un único punto de inicio**: endpoint explícito `start` del anfitrión; la interfaz solo lo habilita cuando ambos están listos.

## 7. Datos y restricciones

```text
rooms
  id PK, host_user_id FK, join_code_hash UNIQUE,
  status, active_match_id NULL, created_at, expires_at
room_participants
  room_id FK, user_id FK, seat UNIQUE POR SALA,
  ready, joined_at, left_at
matches
  id PK, room_id FK, status, rule_set_version,
  version, started_at, ended_at, winner_user_id NULL
match_participants
  match_id FK, user_id FK, seat, final_score
```

Índices importantes:

- `UNIQUE(room_id, user_id)` para participante activo según estrategia de `left_at`.
- `UNIQUE(room_id, seat)` para asiento ocupado (definir índice parcial si se conserva historial de salidas).
- Restricción que impida **más de una partida activa por sala**; imponer con transacción + índice parcial donde corresponda.
- `joinCode` de longitud suficiente (por ejemplo 10 caracteres de alfabeto no ambiguo), comparaciones seguras y rate limit.

`joinCodeHash` puede guardar el hash para búsqueda; si se necesita mostrar el código al anfitrión después de crearlo, devolverlo al crearlo y almacenarlo únicamente en cliente o usar estrategia de secreto cifrado con protección adecuada. No diseñar retorno posterior de códigos si se guardan solo hashes.

## 8. Criterios de aceptación

- **AC-201:** usuario autenticado crea sala y recibe código válido; otro usuario se une una vez.
- **AC-202:** un tercer usuario recibe `ROOM_FULL` y no ocupa asiento.
- **AC-203:** un invitado no puede cancelar la sala del anfitrión.
- **AC-204:** si solo un jugador está listo, `start` retorna error y no crea `Match`.
- **AC-205:** dos peticiones simultáneas de `start` no generan dos partidas; reintento con misma clave idempotente retorna el mismo `matchId`.
- **AC-206:** usuario fuera de la sala no obtiene información privada ni puede actualizar ready.
- **AC-207:** tras comenzar, `GET /rooms/:id` no expone cartas ni snapshots internos.
- **AC-208:** al terminar, el historial de cada participante muestra el resultado correcto y no duplica la partida.
- **AC-209:** sala con código inválido, caducado o abusado responde sin filtrar si existe una cuenta.

## 9. Errores previstos

`UNAUTHENTICATED`, `FORBIDDEN`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `ROOM_NOT_OPEN`, `ROOM_EXPIRED`, `ALREADY_MEMBER`, `NOT_READY`, `MATCH_ALREADY_STARTED`, `INVALID_INVITE`, `RATE_LIMITED`.

## 10. Política de abandono

El módulo de sala nunca adjudica puntos unilateralmente. Para partidas activas delega al servicio `matches`, que aplica la política acordada en DR-04/DR-05. En MVP puede deshabilitarse abandono voluntario dentro de la partida hasta cerrar esas decisiones (pero la desconexión física debe estar soportada sin corrupción).

## 11. DoD

Pruebas de rutas, autorización, capacidad, doble inicio, recuperación y ausencia de filtración privada. Migraciones y constraints probadas en PostgreSQL real de test.
