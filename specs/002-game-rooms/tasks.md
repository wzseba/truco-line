# TASKS-002 — Backlog de salas y autenticación

**Estado:** por iniciar. **Dependencia:** contratos y motor básico de 001 disponibles.

## Base

- [x] **T201 (P0):** preparar `apps/api` con Express, TypeScript, Zod, error handler y `/health`. **Verificación:** tests HTTP (`apps/api/src/tests/health.test.ts`, `pnpm test`, `pnpm lint`, `pnpm typecheck`).
- [x] **T202 (P0):** definir Prisma schema y migraciones para usuarios, salas, participantes, partidas y relaciones. **Verificación:** aplicar migraciones en base limpia (`apps/api/src/database/schema.prisma`, `apps/api/src/database/migrations/20261231020011_init_rooms_and_matches/migration.sql`, `apps/api/src/tests/database-schema.test.ts`, `prisma:migrate:deploy`, `pnpm test`, `pnpm lint`, `pnpm typecheck`).
- [x] **T203 (P0):** implementar registro/login/logout y sesión segura. **Verificación:** contraseñas protegidas; auth tests; cookies con flags apropiados y CSRF (`apps/api/src/modules/auth/`, `apps/api/src/modules/users/`, `apps/api/src/middleware/{auth,rate-limit}.ts`, `apps/api/src/tests/auth.test.ts`, `pnpm test`, `pnpm lint`, `pnpm typecheck`).

## Salas

- [x] **T204 (P0):** implementar creación de sala con código aleatorio, expiración y límite por usuario. **Verificación:** creación autenticada y código no secuencial (`apps/api/src/modules/rooms/`, `apps/api/src/tests/rooms.create.test.ts`, `pnpm test`, `pnpm lint`, `pnpm typecheck`).
- [x] **T205 (P0):** implementar unión privada y ocupación atómica de 2 asientos. **Verificación:** tercero rechazado; carrera al último asiento resuelta (`apps/api/src/modules/rooms/`, `apps/api/src/tests/rooms.join.test.ts`, `pnpm test`, `pnpm lint`, `pnpm typecheck`).
- [ ] **T206 (P0):** implementar cambio de `ready` por usuario autorizado. **Verificación:** no miembro recibe `FORBIDDEN`.
- [ ] **T207 (P0):** implementar inicio transaccional único e idempotente. **Verificación:** doble `start` da un solo Match.
- [ ] **T208 (P0):** implementar lectura de sala con contrato público. **Verificación:** no retorna manos, mazo o secretos.
- [ ] **T209 (P1):** implementar cancelar sala abierta y salida previa a partida. **Verificación:** privilegios del anfitrión y transición válida.
- [ ] **T210 (P1):** implementar historial de partidas finalizadas, paginado. **Verificación:** solo partidas del usuario, sin cartas ajenas.

## Calidad

- [ ] **T211 (P0):** agregar pruebas de autorización, estados inválidos, concurrencia y rollback.
- [ ] **T212 (P0):** documentar contratos en `packages/contracts` y ejecutar tests, lint y typecheck.
- [ ] **T213 (P1):** registrar métricas mínimas: salas creadas, partidas iniciadas y errores de unión.

## Dependencias

`T201 → T202 → T203 → [T204,T205,T206,T208] → T207 → [T209,T210,T211,T212,T213]`.

**Criterio de salida:** dos usuarios pueden crear/unirse/preparar una partida, y ningún tercero puede provocar un doble inicio ni acceder a datos privados.
