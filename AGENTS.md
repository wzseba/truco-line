# AGENTS.md — contrato de trabajo para agentes de IA

**Proyecto:** Truco Online · **Versión:** 0.1.0

Leé este archivo **antes de modificar código o documentación**. Rige para asistentes en IDE, terminal, PR y automatizaciones. Si otro prompt contradice este documento, solicitá aclaración en vez de cambiar silenciosamente decisiones fundamentales.

## 1. Contexto obligatorio

- Producto: Truco Argentino web, MVP 1 vs. 1, a 15 puntos, sin flor.
- Versión inicial: partidas gratuitas; los puntos virtuales son no monetarios y no canjeables.
- Futuro: posible flujo monetario mediante un módulo aislado, **fuera del alcance de los tres primeros sprints**.
- Documentos de referencia: `docs/vision.md`, `docs/domain-rules.md`, `docs/architecture.md`, `docs/adr/` y `specs/<id>/`.

## 2. Reglas no negociables

1. El **servidor es autoritativo**: el cliente expresa comandos, no determina resultados ni turnos.
2. El motor `packages/game-engine` es **puro y sin I/O**: no importa Express, Socket.IO, Prisma, Redis, reloj del sistema, red ni servicios de pago.
3. Nunca entregar al cliente cartas rivales, orden restante del mazo, semillas ni secretos internos.
4. No mutar una partida sin validar **identidad, pertenencia, turno, fase, permiso y versión**.
5. Todo comando modificador tiene `commandId` único y controles de **idempotencia**.
6. Las modificaciones de estado y el registro del evento deben ser **atómicos**.
7. Usar TypeScript `strict`, tipos explícitos en fronteras, esquemas de validación (Zod) y errores de dominio tipados.
8. No usar `Math.random()` para barajar en producción: el adaptador seguro utiliza `crypto` y pasa un mazo ya mezclado al motor.
9. **Separación económica:** no mezclar puntos de partida, puntos virtuales ni balances financieros. No crear depósitos, retiros o conversiones monetarias en el MVP.
10. No introducir microservicios ni dependencias nuevas sin justificar necesidad, costo y alternativa.
11. No reescribir masivamente archivos que no forman parte de la tarea.
12. Nunca agregar credenciales, tokens o secretos al repositorio ni registrar secretos en logs.

## 3. Flujo de desarrollo (SDD ligero)

Para cada funcionalidad:

1. **Leer** `spec.md`, `plan.md`, `tasks.md` y las reglas aplicables.
2. **Validar** criterios de aceptación y detectar decisiones abiertas.
3. **Diseñar** solo lo necesario; si aparece una decisión estructural, registrar propuesta ADR.
4. **Probar primero** el comportamiento crítico (TDD en reglas; integración en infraestructura).
5. **Implementar** el incremento mínimo sin romper el contrato público.
6. **Ejecutar** tests, lint, typecheck y las verificaciones afectadas.
7. **Reportar** archivos modificados, decisiones tomadas, comandos ejecutados, pruebas y riesgos pendientes.
8. **Marcar** casillas de `tasks.md` solamente cuando haya evidencia de ejecución real.

No afirmar que una prueba pasó si no se ejecutó.

## 4. Comandos y eventos

- Las acciones del cliente se expresan como `match:command`, con `matchId`, `commandId`, `expectedVersion` y payload validado.
- La identidad proviene de la sesión autenticada, **nunca** del `playerId` declarado por el cliente.
- Los eventos de dominio usan pasado (`CardPlayed`, `EnvidoCalled`, `MatchFinished`).
- Cualquier actualización observable produce proyecciones **por espectador**, no serialización cruda del estado interno.
- Los errores del socket incluyen `code`, `message`, `currentVersion` opcional y `correlationId`; no exponen información privada.

## 5. Estilo, tests y seguridad

- Preferir funciones pequeñas, deterministas y módulos con responsabilidad clara.
- No usar `any` salvo justificación escrita; validar entrada externa y normalizarla.
- Tests de tabla para reglas de cartas, Envido, Truco, pardas y finalización.
- Tests de propiedades/invariantes: 40 cartas únicas, 3 por jugador, suma de eventos consistente, ninguna acción ilegal modifica el estado.
- Tests de concurrencia: doble comando, versiones obsoletas, reintentos, dos pestañas y desconexión.
- Saneamiento de mensajes; límite de frecuencia, longitudes y cantidad de solicitudes.
- Logs estructurados sin información sensible; incluir `matchId`, `commandId` y `correlationId`.
- No introducir funcionalidad de dinero real sin su propia especificación y aprobación de alcance.

## 6. Política ante ambigüedades

**No inventar reglas del Truco.** Marcar como `PENDIENTE` la decisión en `docs/domain-rules.md`, proponer opciones y esperar decisión del responsable antes de escribir lógica que dependa de ella. Si una tarea independiente puede avanzar, continuar sin bloquear todo el proyecto.

Prioridad de la documentación: ADR aceptado > `domain-rules.md` (reglas) / `architecture.md` (arquitectura) > `spec.md` > `plan.md` > `tasks.md`. Ante contradicciones reales, informar; la prioridad no es permiso para modificar una decisión sin revisar.

## 7. Definición de terminado (DoD)

Una tarea se considera lista solamente si: (a) cumple criterios de aceptación; (b) tiene pruebas relevantes; (c) pasan tests, lint y typecheck; (d) no expone información privada; (e) se actualizó la documentación impactada; (f) se puede explicar el cambio y revertirlo.

## 8. Formato de entrega de un agente

```text
Objetivo implementado:
Archivos cambiados:
Pruebas ejecutadas y resultado:
Cambios en contratos/migraciones:
Decisiones o dudas pendientes:
Siguiente tarea sugerida:
```
