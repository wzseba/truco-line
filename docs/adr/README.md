# ADR — registro de decisiones arquitectónicas

Un **Architecture Decision Record** explica *qué* elegimos, *por qué*, alternativas y consecuencias. No se deben editar decisiones aceptadas para esconder cambios: se crean nuevos ADR que las reemplacen.

| ADR | Decisión | Estado |
|---|---|---|
| [0001](0001-monolito-modular.md) | Monolito modular | Aceptado |
| [0002](0002-servidor-autoritativo-y-persistencia.md) | Servidor autoritativo y persistencia | Aceptado |
| [0003](0003-separacion-financiera.md) | Separación económica | Aceptado |
| [0004](0004-sdd-tdd-con-ia.md) | SDD ligero + TDD + IA | Aceptado |

## Plantilla para nuevos ADR

```md
# ADR-XXXX — Título
Fecha: AAAA-MM-DD
Estado: Propuesto | Aceptado | Reemplazado

## Contexto
## Decisión
## Alternativas consideradas
## Consecuencias positivas
## Riesgos y mitigaciones
## Criterio de revisión
```
