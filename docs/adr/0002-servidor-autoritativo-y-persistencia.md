# ADR-0002 — Servidor autoritativo, versionado y estado recuperable

**Fecha:** 2026-11-15 · **Estado:** Aceptado (2026-11-25)

## Contexto

En un juego competitivo, los navegadores pueden mentir, reconectarse, enviar duplicados o actuar al mismo tiempo. Un resultado incorrecto destruye la confianza y dificultaría una futura integración económica.

## Decisión

- Servidor calcula jugadas, turnos, puntajes y resultado.
- Motor puro acepta estado validado + comando, y devuelve nuevo estado + eventos.
- Estado privado persiste en PostgreSQL como snapshot y log ordenado de eventos.
- `expectedVersion` más serialización transaccional por `matchId` evitan carreras.
- `commandId` asegura idempotencia ante reintentos.
- Cada jugador recibe una **proyección propia** sin secretos del oponente.

## Alternativas consideradas

- Lógica de reglas en frontend: rechazada por posibilidad de manipulación.
- Estado solo en memoria/Redis sin persistencia: descartado por pérdida ante reinicios.
- Event sourcing integral desde el primer día: pospuesto; aumenta el coste de evolución de esquemas. El MVP combina snapshots y registro de eventos importantes.

## Consecuencias positivas

Seguridad de información privada, facilidad para tests, auditoría y recuperación determinista.

## Riesgos y mitigaciones

- Contención de base de datos: bloquear solo una partida por transacción y medir latencia.
- Inconsistencia en publicación posterior al commit: ACK idempotente y `resync` ante brechas; evaluar outbox transaccional a futuro.
- Eventos sensibles: control de acceso y exclusión de logs/telemetría pública.

## Criterio de revisión

Revisar al incorporar múltiples instancias, réplicas, auditoría financiera o exigencias de recuperación superiores.
