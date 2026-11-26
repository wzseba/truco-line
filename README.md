# Truco Online — documentación de producto y arquitectura

**Estado:** diseño inicial del MVP · **Versión:** 0.1.0 · **Fecha:** 2026-11-15 · **Idioma:** español (Argentina)

Repositorio documental para crear un Truco Argentino **1 vs. 1**, en tiempo real, inicialmente gratuito y preparado para incorporar, mediante integración aislada, un flujo de partidas con dinero real en una fase posterior.

> **Importante:** estos documentos son una propuesta técnica, no código implementado ni evidencia de que el producto se encuentre habilitado para operar con dinero. Los puntos virtuales del MVP no se compran, venden, transfieren ni canjean por dinero o premios.

## Orden de lectura

1. [`docs/vision.md`](docs/vision.md): visión, alcance, usuario y métricas del MVP.
2. [`docs/domain-rules.md`](docs/domain-rules.md): reglas y decisiones de la variante de Truco elegida.
3. [`docs/architecture.md`](docs/architecture.md): componentes, datos, seguridad y evolución.
4. [`AGENTS.md`](AGENTS.md): reglas obligatorias para cualquier agente de IA.
5. [`specs/001-game-engine/`](specs/001-game-engine/): especificación, plan y tareas del motor.
6. [`specs/002-game-rooms/`](specs/002-game-rooms/): especificación, plan y tareas de salas.
7. [`specs/003-realtime/`](specs/003-realtime/): especificación, plan y tareas de tiempo real.
8. [`docs/adr/`](docs/adr/): decisiones arquitectónicas registradas.

## Estado de las especificaciones

| Identificador | Componente | Estado | Dependencia |
|---|---|---|---|
| 001 | Motor de reglas | Aprobado para implementación | Ninguna |
| 002 | Salas y ciclo de partida | Propuesto | Contratos de 001 |
| 003 | Tiempo real y reconexión | Propuesto | 001 y 002 |

**Aprobado para implementación** significa: las decisiones de variante (`DR-01` a `DR-06` en `docs/domain-rules.md`), los ADRs base y los contratos del módulo están confirmados y listos para TDD. **Propuesto** significa: documentación lista para revisión previa a su sprint correspondiente.

## Forma de trabajo con IA (SDD ligero + TDD)

1. Revisar `AGENTS.md`, `docs/vision.md`, `docs/architecture.md` y la especificación afectada.
2. Confirmar que las reglas y criterios de aceptación están claros; ante contradicciones, documentarlas y no improvisar.
3. Implementar primero pruebas de reglas o, para infraestructura, pruebas de contrato e integración.
4. Hacer cambios pequeños, verificar el resultado y mantener `tasks.md` actualizado.
5. Registrar cambios arquitectónicos relevantes con un ADR.

## Alcance de estos documentos

Incluye especificaciones completas para los **primeros tres módulos**, más el diseño de extensibilidad económica. **No incluye** una especificación autorizando o implementando movimientos de dinero real: ese subsistema tendrá una especificación separada antes de desarrollarse.

## Convenciones

- Todas las fechas y horas persistidas en UTC con formato ISO 8601; se muestran en la zona del usuario.
- IDs internos: UUID; códigos públicos de sala: aleatorios no secuenciales.
- Dinero futuro: enteros en unidad mínima y moneda ISO 4217; nunca coma flotante.
- Se distingue **mano** (ciclo de reparto de tres cartas) de **baza** (cada ronda de cartas dentro de una mano).
- Cada partida tiene un `ruleSetVersion` inmutable.

## Referencias externas orientativas

- [GitHub Spec Kit](https://github.github.com/spec-kit/) — proceso SDD. Esta estructura documental es propia, no implica que Spec Kit esté instalado.
- [Reglas de Truco Argentino](https://www.trucoargentino.com.ar/reglas/) — referencia general de reglas.
- [Truco.ar — reglas](https://truco.ar/reglas) — contraste de variantes. Los detalles pueden variar entre mesas.
