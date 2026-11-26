# TASKS-003 — Backlog de Socket.IO y sincronización

**Estado:** por iniciar. **Dependencias:** motor 001 y salas 002 entregados.

## Contratos y seguridad

- [ ] **T301 (P0):** publicar esquemas Zod y tipos de comandos/ACK/vistas en `packages/contracts`. **Verificación:** rechazo de payload inválido.
- [ ] **T302 (P0):** configurar Socket.IO con auth, validación de `Origin` y límite de eventos. **Verificación:** sin sesión no conecta.
- [ ] **T303 (P0):** implementar `match:join` y `match:resync` con autorización por participante. **Verificación:** tercero no accede.

## Estado y eventos

- [ ] **T304 (P0):** migraciones de `match_snapshots`, `match_events`, `processed_commands` e índices. **Verificación:** migración desde base limpia.
- [ ] **T305 (P0):** implementar repositorio transaccional con bloqueo por partida e idempotencia. **Verificación:** doble comando no duplica versión.
- [ ] **T306 (P0):** implementar `MatchApplicationService`: autorizar → validar → aplicar motor → persistir → ACK. **Verificación:** fallo en commit no publica victoria.
- [ ] **T307 (P0):** implementar `PlayerViewProjector` para 2 vistas distintas. **Verificación:** rival nunca ve cartas ocultas.
- [ ] **T308 (P0):** publicar `match:state` y `match:finished` con proyecciones por usuario. **Verificación:** cada vista correcta.

## Cliente y recuperación

- [ ] **T309 (P0):** crear hook de conexión cliente y gestión de `commandId`/`expectedVersion`. **Verificación:** reintento reutiliza ID, no crea comando nuevo.
- [ ] **T310 (P0):** implementar `match:snapshot`, detección de saltos y `resync`. **Verificación:** pérdida de evento recuperada.
- [ ] **T311 (P0):** restaurar snapshot después de reinicio simulado del backend. **Verificación:** fase, puntaje, cartas y turno consistentes.
- [ ] **T312 (P0):** acordar DR-05 e implementar política de desconexión/timeout. **Verificación:** reconexión dentro de gracia no penalizada.

## Calidad

- [ ] **T313 (P0):** pruebas concurrentes, sesiones revocadas, payload malicioso y filtración de secretos.
- [ ] **T314 (P0):** E2E de una partida entre dos navegadores, incluyendo cantos y reconexión.
- [ ] **T315 (P1):** telemetría mínima y documentación de recuperación y errores.
- [ ] **T316 (P0):** ejecutar tests, lint, typecheck y documentar contratos definitivos.

## Secuencia

`[T301,T304] → [T302,T303,T305,T307] → [T306,T308] → [T309,T310,T311,T312] → [T313,T314,T315,T316]`.

**Criterio de salida:** cada partida puede continuar después de un refresh sin exposición de cartas rivales ni posibilidad de generar doble puntaje.
