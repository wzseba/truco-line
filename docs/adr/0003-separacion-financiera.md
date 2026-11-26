# ADR-0003 — Separar resultado del juego y economía

**Fecha:** 2026-11-15 · **Estado:** Aceptado (2026-11-25)

## Contexto

El MVP es gratuito, pero el producto debe permitir una futura modalidad con comisiones. Mezclar saldos con usuarios o puntuación del Truco obligaría a rediseñar el motor y crearía errores difíciles de auditar.

## Decisión

- `game-engine` no conoce dinero, tarifas, apuestas, puntos canjeables, operadores ni transacciones.
- `competitions` define modalidad `FREE` en MVP y recibe resultados certificados por `matches`.
- El motor emite `MatchFinished` una sola vez a nivel dominio; el servicio de aplicación garantiza procesamiento idempotente.
- En fase futura, diseñar subsistema económico propio: participación, reservas, libro contable de doble entrada, operación de pago, reversos y liquidación.
- Montos representados como enteros en unidad mínima y monedas explícitas. Nunca `float` para contabilidad.
- Ninguna tabla de dinero real ni conexión a pasarelas forma parte del primer MVP.

## Alternativas consideradas

- Campo `balance` en `users`: rechazado (no auditable, mezcla responsabilidades).
- Transferir directamente al recibir un evento socket: rechazado (entrega repetible/no confiable y falta de transacción).
- Usar puntos virtuales como moneda futura: rechazado para impedir ambigüedad de valor y conversiones accidentales.

## Consecuencias positivas

Desarrollo gratuito independiente, motor reutilizable, contratos claros y auditoría futura.

## Riesgos y mitigaciones

- Cambios de dominio entre modalidades: versionar contratos y reglas.
- Doble liquidación: diseñar `unique(matchId, settlementType)` + idempotencia y conciliación en la especificación financiera futura.
- Retrasos del proveedor: la resolución del juego permanece separada del estado de liquidación.

## Criterio de revisión

Crear una nueva especificación y ADR complementario **antes** de incorporar una modalidad con fondos reales.
