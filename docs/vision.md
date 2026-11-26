# Visión del producto — Truco Online

**Estado:** Propuesto · **Versión:** 0.1.0 · **Fecha:** 2026-11-15

## 1. Resumen

Crear un juego de **Truco Argentino 1 vs. 1** accesible desde móvil y escritorio, con partidas privadas en tiempo real. Validar primero diversión, estabilidad, recurrencia y demanda sin apostar dinero. Mantener fronteras técnicas que permitan un módulo económico separado en una fase posterior.

## 2. Problema y oportunidad

Dos amigos quieren jugar Truco a distancia sin descargar una app compleja, esperar un rival aleatorio ni aprender reglas extranjeras. Necesitan entrar a una sala, jugar y confiar en que el resultado es correcto. La oportunidad inicial es **reducir fricción en partidas entre conocidos** y comprobar si vuelven a jugar.

## 3. Usuarios y casos de uso

| Usuario | Necesidad | Resultado esperado |
|---|---|---|
| Jugador casual | Jugar desde el celular con un amigo | Accede mediante enlace o código y termina una partida |
| Jugador habitual | Partidas ágiles y reglas previsibles | Recibe resultado exacto y quiere revancha |
| Administrador técnico | Detectar errores/disputas | Puede revisar eventos y fallos sin exponer cartas ocultas |
| Futuro operador económico | Liquidación por resultado | Integra contratos de partidas finalizadas sin modificar el motor |

## 4. Objetivo del MVP

**Hipótesis:** Si ofrecer una partida privada de Truco desde el navegador es simple y confiable, usuarios reales jugarán partidas completas y regresarán.

**Alcance funcional incluido:**

- Registro e inicio de sesión; nombre visible.
- Crear sala privada y compartir código/enlace; dos participantes.
- Marcar ambos participantes como listos y comenzar.
- Truco 1 vs. 1, a 15 puntos, sin flor, baraja española de 40 cartas.
- Reglas de Truco, retruco, vale cuatro, Envido, real Envido, falta Envido, pardas, puntos y triunfo.
- Estado sincronizado en tiempo real y reconexión básica.
- Historial mínimo de partidas y resultado final.
- Puntos de la partida; si se utiliza balance virtual para experimentos, separado y sin valor/canje.

**Excluido expresamente del MVP:**

- Apuestas, depósitos, retiros, comisiones reales, pagos, premio económico o conversión de puntos.
- Partidas 2 vs. 2 / 3 vs. 3, flor, torneos, matchmaking público, ranking complejo.
- Aplicaciones nativas, chat abierto, bots competitivos, apuestas dentro de la mano.
- Redis y servicios distribuidos hasta que las métricas lo justifiquen.

## 5. Experiencia principal

1. Usuario entra/inicia sesión.
2. Crea sala (anfitrión) y copia código o enlace.
3. Invitado se une; ambos ven sala y eligen `LISTO`.
4. Servidor inicia partida y asigna mano/repartidor.
5. Cada cliente ve solo sus cartas y el estado público.
6. Jugadores juegan cartas o cantan; servidor valida.
7. El servidor registra y anuncia el resultado; ofrece nueva partida.
8. Los jugadores pueden abandonar; se aplica política documentada de abandono/desconexión.

## 6. Requisitos no funcionales iniciales

- Autoridad del servidor; ningún dato de cartas ocultas en mensajes públicos.
- Versionado del estado + comandos idempotentes.
- Persistencia suficiente para reanudar una partida en una sola instancia y recuperarla tras reinicio.
- Responsive: ancho 360 px como referencia mínima, accesibilidad básica por teclado y contraste.
- Latencia objetivo orientativo: acciones reflejadas en menos de 500 ms p95 en red estable **en entorno de prueba definido**; no es garantía pública.
- Supervisión: logs de eventos, conteo de errores, partidas abandonadas, partidas completadas.
- Seguridad: autenticación, rate limiting, secretos en entorno, autorización por sala y partida.

## 7. Indicadores de éxito y medición

| Métrica | Definición | Meta de validación (hipótesis, no pronóstico) |
|---|---|---|
| Jugadores de prueba | Usuarios únicos que completan onboarding | 30–50 |
| Partidas completadas | `MatchFinished` sin fallo técnico | >= 100 |
| Tasa de finalización | Finalizadas / iniciadas, excluyendo canceladas antes del reparto | Medir línea base; meta exploratoria >= 80% |
| Error de reglas confirmado | Resultados incorrectos reproducibles por partida | 0 en casos cubiertos y pruebas de aceptación |
| Retención a 7 días | Usuarios activos en día 7 / cohorte elegible | Medir, sin suponer éxito |
| Tiempo a primera partida | Desde crear sala hasta primera carta | Medir y reducir |

## 8. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Variantes regionales contradictorias | Disputas y bugs aparentes | `ruleSetVersion` y reglas explícitas |
| Errores en Envido/pardas | Resultado incorrecto | Tests de tabla y revisión de casos |
| Jugador desconectado | Partida bloqueada | Reconexión y timeout controlados |
| Duplicación de comandos | Estado corrupto | Idempotencia + concurrencia optimista |
| Jugadores insuficientes | Salas vacías | Comenzar con invitaciones privadas |
| Apuestas futuras | Complejidad técnica y de operación | Subsistema financiero y fases independientes |

## 9. Roadmap de producto (orientativo)

- **Fase 0:** cerrar variante de reglas, decisiones abiertas y arquitectura.
- **Fase 1:** motor determinista y suite de pruebas (`001`).
- **Fase 2:** salas, ciclo de partida y persistencia (`002`).
- **Fase 3:** Socket.IO, reconexión y seguridad de estado (`003`).
- **Fase 4:** interfaz final, beta cerrada, telemetría y correcciones.
- **Fase 5 (separada):** diseño financiero y alianzas, si se decide avanzar.

## 10. Criterios de salida de la beta

- Todas las reglas confirmadas y los tests críticos pasan.
- Dos navegadores pueden completar una partida a 15 puntos.
- Ninguna vista expone cartas ocultas ni mazo restante.
- Recuperación tras refresh y caída controlada comprobada en pruebas.
- Observabilidad mínima y proceso documentado para errores de partida.
- Historial de partidas y métricas definidas disponibles.

## 11. Decisiones abiertas de producto

- Respuesta frente a ausencia prolongada: abandono automático, carta automática o cancelación.
- Revancha automática vs. nueva sala.
- Especificación visual y soporte de accesibilidad ampliada.
- Si se habilitarán puntos virtuales adicionales al puntaje de partida. **Por defecto: no**; no confundir el tanteador con una billetera.
