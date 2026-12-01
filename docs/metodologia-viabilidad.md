# Evaluar indicador: metodología de viabilidad

La sección **Matriz de evaluación** del portal (un espacio propio en el encabezado, que no
necesita datos cargados) aplica el *Proyecto de Metodología de viabilidad de
indicadores* de la Secretaría Ejecutiva del Sistema Nacional Anticorrupción (2026), construido
sobre las características que Mondragón Pérez (2002) establece para los indicadores.

> El documento de origen es una **propuesta técnica preliminar**, no aprobada por el Comité
> Coordinador del SNA. El portal lo dice en el cuestionario: la herramienta sistematiza la
> aplicación de la metodología, no le añade estatus normativo.

Implementación: [`public/js/core/viabilidad.js`](../public/js/core/viabilidad.js) (criterios,
escala y cálculo, sin DOM) y la interfaz en `public/js/app.js`. Pruebas en
[`test/viabilidad.test.js`](../test/viabilidad.test.js).

## 1. Cómo funciona en el portal

1. **Evaluar indicador** abre un cuestionario con los diez criterios. Cada criterio muestra su
   **pregunta guía**, los tres botones de respuesta y un campo de **evidencia y argumentación**;
   un desplegable explica qué evalúa el criterio.
2. Con cada respuesta se llena, arriba del cuestionario, **el renglón de la matriz**: las diez
   puntuaciones, el puntaje acumulado y, cuando están los diez criterios, el porcentaje.
3. Al agregarlo, el indicador pasa a la **matriz**, que acumula un renglón por indicador
   evaluado y permite volver a abrir sus respuestas; el portal cambia a esa sección para que el
   resultado se vea donde vive.
4. La matriz y el detalle con la argumentación se descargan en CSV o Excel.

No hace falta cargar ningún ZIP: la evaluación es documental y se puede hacer desde la pantalla
de inicio. Si hay una sola variable seleccionada en el espacio de trabajo, su nombre, año y
fuente se proponen como punto de partida.

Las evaluaciones viven en la caché temporal de la pestaña (`sessionStorage`), igual que el resto
del espacio de trabajo: se pierden al cerrarla, por lo que conviene descargarlas. No se guardan
en la base de datos (la tabla `series` guarda series de datos, no evaluaciones).

## 2. Los diez criterios y su pregunta guía

| | Criterio | Pregunta guía |
|---|---|---|
| C1 | Marco teórico | ¿El indicador se encuentra fundamentado en un modelo explicativo o marco teórico/conceptual que lo asocie con el fenómeno a observar? |
| C2 | Especificidad | ¿Mide de manera puntual el fenómeno concreto sobre el cual se pretende incidir, permitiendo contrastar el avance frente a metas y objetivos claros? |
| C3 | Explicitud | ¿El nombre revela la unidad de medida, la población o ámbito objetivo y su nivel de desagregación? |
| C4 | Continuidad | ¿Puede calcularse de manera recurrente, con un histórico regular de observaciones? |
| C5 | Relevancia y oportunidad | ¿La información es útil y oportuna para la toma de decisiones, el monitoreo y la formulación de políticas públicas? |
| C6 | Precisión y consistencia | ¿La fórmula de cálculo, variables y definiciones son exactas, coherentes y de fácil comprensión? |
| C7 | Recolección estandarizada | ¿Los datos se recopilan con procesos o protocolos estandarizados que hagan repetible la medición? |
| C8 | Solidez, validez, confiabilidad y factibilidad | ¿El método produce mediciones estables y válidas, y su implementación es técnicamente realizable? |
| C9 | Comparabilidad y sensibilidad a cambios | ¿Permite comparaciones válidas entre periodos, regiones o grupos, reflejando las variaciones reales? |
| C10 | A partir de datos disponibles | ¿Las fuentes de los datos provienen de fuentes actualmente disponibles? |

C8 y C9 piden además evidencia estadística: estadísticos descriptivos y coeficientes de
variación en el primer caso (precisión **alta** con CV < 15%, **moderada** de 15% a < 30% y
**baja** con CV ≥ 30%), y estadística paramétrica y no paramétrica en el segundo. El portal
muestra esos apoyos como recordatorio en el criterio correspondiente; **no calcula el coeficiente
de variación**, que exige el diseño muestral completo (estratos y unidades primarias de muestreo)
y no solo el factor de expansión.

## 3. Escala y puntaje

| Valor | Respuesta | Significado |
|---|---|---|
| **2** | Sí | Cumple totalmente el criterio: hay evidencia suficiente y clara. |
| **1** | Parcialmente | Evidencia incompleta, con limitaciones o ambigüedades, o solo una parte del criterio. |
| **0** | No | El elemento requerido está ausente o hay una deficiencia sustantiva. |

- **Puntaje total** = suma de las diez puntuaciones; máximo **20**.
- **Porcentaje de viabilidad** = (puntaje total ÷ 20) × 100. **No se redondea ni se ajusta.**
- El portal solo muestra el porcentaje cuando están los diez criterios respondidos: calcularlo
  con criterios en blanco los contaría como ceros y daría una viabilidad engañosamente baja.

La metodología **no define bandas cualitativas** del porcentaje (alta, media, baja viabilidad);
el portal tampoco las inventa: muestra el porcentaje junto al puntaje («18 de 20»), como las
tablas del documento.

## 4. Casos del documento, incluidos como ejemplo

El botón «Ver un ejemplo resuelto» carga, alternándolos, los dos casos evaluados en el documento,
ambos calculados con la ENCIG 2025. Sirven para ver la matriz llena y para contrastar el
resultado del portal con el publicado:

| Indicador | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 | Viabilidad |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Tasa de incidencia de la corrupción | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 2 | **90%** |
| Costo promedio de la corrupción | 1 | 2 | 2 | 2 | 2 | 0 | 2 | 1 | 1 | 2 | **75%** |

Ambas medidas coinciden en ocho de los diez criterios. La diferencia de 15 puntos porcentuales se
concentra en C6 (el costo promedio no tiene fórmula de cálculo documentada) y C8 (baja precisión
de sus estimaciones estatales: 15 entidades con CV superior a 30%). La prueba automatizada
reproduce estos dos porcentajes.

## 5. Trazabilidad

La metodología pide que cada puntuación vaya acompañada de su evidencia y argumentación: la
matriz sistematiza los resultados y no sustituye el análisis cualitativo que los sustenta. Por eso
cada criterio tiene su campo de evidencia y la descarga **«detalle con la argumentación»** lleva
un renglón por criterio con la pregunta guía, la respuesta, los puntos y el texto capturado.

## Referencias

- Secretaría Ejecutiva del Sistema Nacional Anticorrupción (2026). *Proyecto de Metodología de
  viabilidad de indicadores*.
- Mondragón Pérez, A. R. (2002). *¿Qué son los indicadores?* INEGI.
- INEGI (2021). *Norma técnica del proceso de producción de información estadística y geográfica.*
- INEGI (s. a.). *Indicador de calidad. Coeficiente de variación.*
