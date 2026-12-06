# Reglas vigentes de la Oficina de Inversiones IA (resumen al 1-dic-2026, v0.119)

Resumen de lo que la Oficina hace HOY. Está escrito a partir de tus decisiones (guardadas en las notas del proyecto) y del código hasta la v0.119. El detalle cronológico de cada cambio sigue en `LEEME.md`. Si algo de aquí no coincide con lo que decidiste, el error es de este resumen: corrígelo.

Principio general: el Motor y el Auditor son código determinista; la IA solo comenta. La Oficina propone y tú autorizas: nada se compra ni se vende solo. Las corridas se ejecutan solo cuando pulsas el botón ▶ (no hay corridas automáticas, por eso no hay alertas por correo de recompras).

## 1. Datos y fuentes
- Webull primero; Finnhub y TwelveData solo para lo que Webull no trae. Excepciones conocidas: capitalización de mercado, fecha de salida a bolsa y TTM del flujo de caja libre (Webull no los trae; salen de Finnhub o quedan «sin dato»).
- Comparación con competidores: P/E, Forward P/E, EV/EBITDA, márgenes, ROE, crecimiento de ventas, deuda/capital y riesgo país; ranking promedio. Es una sugerencia: no cambia la decisión. Las financieras no rankean EV/EBITDA, deuda/capital ni margen operativo. Solo en posiciones nuevas (con el trade abierto no se compara).
- Riesgo país: lista fija editable (`riesgo-pais.ts`); aviso y penaliza el ranking, no cambia la decisión.

## 2. Roles
- El rol lo fija el portafolio: PCP = crecimiento; PMP y PLP = flujo. La watchlist y el expediente ya no lo cambian.

## 3. Filtro de calidad (entrada de PCP y PMP; posición nueva)
Se compra solo si cumple, y el informe abre con estas preguntas:
- **Tamaño:** mega (≥ 200 mil M USD) y grande (10–200 mil M) se compran; mediana (2–10 mil M) = advertencia; pequeña, micro y nano no se compran. Historial en bolsa de al menos 5 años.
- **1. ¿Cómo gana dinero?** (IA, sin verificar; 3 frases: quién paga, por qué, cada cuánto, qué margen). Sin respuesta clara = advertencia. La respuesta se reutiliza hasta 30 días por ticker.
- **2. ¿Ventaja competitiva real?** (IA, sin verificar). Sin respuesta clara = advertencia. Misma reutilización de 30 días.
- **3. ¿Flujo de caja libre consistente?** Positivo en al menos 4 de los últimos 5 años y los últimos 12 meses positivos; si no, NO se compra. Excepción de tendencia clara (caso MDB): con menos de 4 años positivos se aprueba con advertencia si los 3 últimos años son positivos y crecientes y cada año anterior no positivo pesa menos del 10 % del flujo del último año; si falta el dato de 12 meses no bloquea (queda dicho para revisarlo a mano). Bancos y financieras: se mide con utilidad neta (misma regla); el CET1 no se evalúa. Se muestra con gráfica de barras (verde positivo, rojo negativo).
- **4. ¿Su crecimiento se financia solo?** Últimos 3 años: FCF no negativo y emisión neta de deuda/acciones en 1 año como máximo; si no, advertencia. No aplica a bancos/financieras ni a REIT (lista `REIT_POR_TICKER` en `calidad-empresa.ts` más industria con «REIT»).
- Las recompras NO pasan por este filtro (las preguntas son informativas).

## 4. PMP
- Entrada (50 USD): al menos 2 de 5 señales técnicas; precio de entrada = cierre de la última vela cerrada; ganancia anualizada del modelo de valuación a 3 años mayor al 10 %; ganancias y flujo de caja libre positivos (salud financiera obligatoria; «TTM y último año no coinciden» pasa; el último año de flujo sale de Webull); P/E por debajo de su promedio de 5 años; paga dividendos y su rendimiento está del lado verde (≥ promedio de 5 años); financieras: basta con ganancias.
- Señales técnicas de entrada: RSI sobreventa, Koncorde bajo cero, EMA8 sobre EMA21, banda inferior de Mogalef, rebote en SMA 100/200 y nivel pasado (soportes y resistencias).
- Recompra (10 USD): al tocar el stop o con señal de recompra; tope del 10 % del portafolio por activo (sobre costo invertido). Exige Valuación (se calcula también en la recompra).
  - Solo se recompra si el trade va en PÉRDIDA (cierre bajo el costo promedio de lo que queda) o, con ganancia, si ya hubo ventas parciales con ganancia (ganancia realizada del trade > 0, como NVDA). Sin pérdida ni ventas parciales con ganancia: NO_RECOMPRAR. La Valuación CARA sigue bloqueando (decisión del 4-dic).
- Salidas: 2 si lo invertido es 50 USD o menos (25 % y el resto), 3 si es más (25 %, 25 %, resto); un nivel planeado basta solo; los otros criterios (banda superior de Mogalef, RSI sobrecomprado, resistencia pasada, figura chartista) piden dos confirmaciones. Revisión semestral: si la ganancia anualizada da menos de 10 % o pierde fundamentales, «revisar la venta del 100 %» (nunca automática).

## 5. PCP
- Entrada (25 USD): al menos 2 de 7 señales: RSI sobreventa, Koncorde bajo cero, EMA8 sobre EMA21, banda inferior de Mogalef, rebote en SMA 100/200, reversión alcista por velas y nivel pasado (soportes y resistencias). La fuerza (2 normal, 3 fuerte, 4 o más muy fuerte) es informativa. Hoy «nivel pasado» = cierre a ±1.5 % de un pivote (sin exigir rebote).
- Recompras: 25 USD (una compra) o 50 USD (dos); la etapa la marcan los take profit con valor (TP1, TP2, TP3). Con los tres TP llenos, tocar el stop = proponer VENDER el 100 %.
- Salidas: una compra = TP1 o señal vende el 100 %; dos o tres compras = TP1 o señal reduce 50 % (si el precio supera el costo promedio) y TP2/TP3 o señal vende el resto; sube más de 10 % en la sesión y hay ganancia = salida 100 %.

## 6. Venta: las mismas preguntas en PCP, PMP y PLP
- En una posición abierta se repiten las preguntas 3 y 4. Un NO claro en cualquiera de las dos planea la salida total (decisión VENDER pendiente de tu autorización; reemplaza una salida parcial). Las preguntas 1 y 2 (IA) solo advierten. «Sin datos» o «no aplica» nunca disparan.
- Tamaño y antigüedad no obligan a vender.

## 7. PLP y otros portafolios
- PLP: recompras de 5 USD al tocar el stop o con señal por indicadores, sin tope ni número máximo; posición abierta con las preguntas de venta del punto 6.
- ETF: aporte de 2 USD al iniciar la semana (1 USD solo si no hay liquidez para los 2); SEMILLA: solo recompra si da dividendos; SEMILLA y spin off sin recompras.

## 8. Con el trade abierto
- No se pregunta por negocio ni competidores (la pregunta 1 ya lo contesta): sin comparación con pares y sin aviso de watchlist.

## 9. Pendiente o a tu cargo
- «Nivel pasado» con rebote real (hoy solo cercanía a un pivote).
- Capitalización de mercado desde Webull si aparece un endpoint que la traiga; TTM del flujo de caja libre.
- Mantener a mano las listas fijas: REIT, riesgo por país, país de operación por ticker.
- Prueba con datos reales de la recompra de PMP completa.
