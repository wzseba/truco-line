# ADR-0001 — Monolito modular y monorepositorio TypeScript

**Fecha:** 2026-11-15 · **Estado:** Aceptado (2026-11-25)

## Contexto

Un desarrollador o equipo pequeño necesita llevar un juego multijugador a beta con complejidad operativa reducida. Separar servidores desde el inicio genera sobrecoste de despliegue, latencia y consistencia distribuida.

## Decisión

Adoptar `pnpm workspaces` con `apps/web`, `apps/api`, `packages/game-engine` y `packages/contracts`; backend en **monolito modular** Node.js + Express y PostgreSQL. Mantener las fronteras de los módulos mediante importaciones y APIs internas claras. El motor no depende de infraestructura.

## Alternativas consideradas

- Microservicios por dominio: rechazado en MVP por complejidad, duplicación de infraestructura y necesidad de coordinaciones distribuidas.
- Monolito sin módulos: rechazado por dificultar pruebas, cambios y futura extracción de economía.
- Backend serverless puro: descartado inicialmente por gestión de WebSockets persistentes y recuperación de partidas.

## Consecuencias positivas

- Desarrollo y despliegue simple.
- Una transacción SQL puede coordinar cambios de estado y eventos.
- Menos latencia y operaciones.
- El motor puede probarse sin infraestructura.

## Riesgos y mitigaciones

- Acoplamiento progresivo: límites de importación, tests y revisión de PR.
- Escalado vertical limitado: medir antes de sumar Redis y réplicas.

## Criterio de revisión

Reevaluar si métricas reales muestran que la concurrencia, resiliencia o ciclos de despliegue requieren servicios separados.
