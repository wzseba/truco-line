# ADR-0004 — Desarrollo con IA mediante SDD ligero + TDD

**Fecha:** 2026-11-15 · **Estado:** Aceptado (2026-11-25)

## Contexto

Se usará IA para acelerar implementación, pero la generación de código sin requisitos estables provoca contradicciones, cambios no deseados y tests insuficientes. El coste de un bug en reglas o conciliación puede ser alto.

## Decisión

- Aplicar **Spec-Driven Development (SDD) ligero**: `spec.md` → `plan.md` → `tasks.md` por módulo.
- Aplicar **TDD** en reglas del motor y pruebas de contrato/integración en límites de infraestructura.
- Adoptar práctica tipo **ODD** para tareas de bajo riesgo: documentación proporcional, sin saltar validación.
- `AGENTS.md` fija comportamiento común para cualquier modelo/agente.
- Mantener tareas pequeñas y cambios revisables; registrar decisiones en ADR.
- La IA propone soluciones; las reglas ambiguas requieren resolución humana en `domain-rules.md`.

## Alternativas consideradas

- Vibe coding sin especificación: descartado por inconsistencias y regresiones.
- SDD ceremonial para cada cambio trivial: descartado por fricción innecesaria.
- TDD exclusivamente: insuficiente para alinear producto, contratos y operaciones.

## Consecuencias positivas

Trazabilidad entre requisito, código y test; independencia del proveedor de IA; menor dependencia de la memoria de una conversación.

## Riesgos y mitigaciones

- Documentos desactualizados: actualizar en el mismo PR que el cambio.
- Demasiado texto sin validación: priorizar criterios observables y tests ejecutados.
- Agente marca tareas como hechas sin evidencia: exigir comandos y resultados concretos.

## Criterio de revisión

Revisar tras los primeros tres módulos si el proceso ralentiza entregas sin mejorar calidad; simplificar plantillas, no eliminar pruebas críticas.
