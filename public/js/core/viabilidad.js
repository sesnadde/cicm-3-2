// Metodología de viabilidad de indicadores: criterios, escala y puntaje.
// Fuente: Secretaría Ejecutiva del Sistema Nacional Anticorrupción (2026). «Proyecto de
// Metodología de viabilidad de indicadores», con los criterios de Mondragón Pérez (2002).
// El documento es una propuesta técnica preliminar, no aprobada por el Comité Coordinador.
//
// Diez criterios × una escala de 0 a 2 = 20 puntos como máximo.
// Porcentaje de viabilidad = (puntaje total ÷ 20) × 100, sin redondeos ni ajustes.

/** Los diez criterios, con su pregunta guía (operacionalización) y su definición. */
export const CRITERIOS = [
  {
    clave: 'C1',
    nombre: 'Marco teórico',
    pregunta: '¿El indicador se encuentra fundamentado en un modelo explicativo o marco teórico/conceptual que lo asocie con el fenómeno a observar?',
    definicion: 'El indicador debe estar inscrito en un marco teórico o conceptual que le permita asociarse firmemente con el evento que se pretende medir. Se considera que el criterio se satisface plenamente cuando la nota conceptual no sólo expone literatura sobre el tema, sino que además operacionaliza las variables, es decir, explicita el paso del concepto a la medición.',
  },
  {
    clave: 'C2',
    nombre: 'Especificidad',
    pregunta: '¿El indicador mide de manera puntual el fenómeno concreto sobre el cual se pretende incidir, permitiendo contrastar el avance frente a metas y objetivos claros?',
    definicion: 'El indicador debe estar vinculado con el fenómeno concreto sobre el que se pretende actuar y contar con objetivos y metas claros que permitan evaluar qué tan cerca o lejos se está de ellos.',
  },
  {
    clave: 'C3',
    nombre: 'Explicitud',
    pregunta: '¿El nombre del indicador revela claramente la unidad de medida (tasa, índice, razón, etc.), la población o ámbito objetivo y su nivel de desagregación (por sexo, región, grupo de edad)?',
    definicion: 'El nombre del indicador debe ser suficiente para entender si se trata de un valor absoluto o relativo, de una tasa, una razón o un índice, así como a qué grupo de población, sector o unidad de observación se refiere, y si la información es global o está desagregada por alguna característica sociodemográfica o región geográfica.',
  },
  {
    clave: 'C4',
    nombre: 'Continuidad',
    pregunta: '¿El indicador puede calcularse de manera recurrente con un histórico regular de observaciones a través del tiempo que garantice su permanencia y el seguimiento continuo del fenómeno?',
    definicion: 'El indicador debe poder calcularse de manera recurrente, con un histórico regular de observaciones a lo largo del tiempo que garantice su permanencia y el seguimiento continuo del fenómeno.',
  },
  {
    clave: 'C5',
    nombre: 'Relevancia y oportunidad',
    pregunta: '¿La información que genera el indicador es útil y oportuna para la toma de decisiones estratégicas, el monitoreo y la formulación de políticas públicas?',
    definicion: 'Los indicadores deben ser relevantes y oportunos para la aplicación de políticas, describiendo la situación prevaleciente y permitiendo establecer metas y convertirlas en acciones.',
  },
  {
    clave: 'C6',
    nombre: 'Precisión y consistencia',
    pregunta: '¿La fórmula de cálculo, variables y definiciones metodológicas son exactas, coherentes entre sí y de fácil comprensión sin ambigüedades técnicas?',
    definicion: 'El indicador debe ser claro y de fácil comprensión, de forma que no haya duda acerca de su significado. Para cada indicador debe existir una definición, una fórmula de cálculo y los metadatos necesarios. Debe ser exacto en cuanto a su metodología de cálculo y consistente, es decir, capaz de expresar el mismo resultado si la medición se realiza con distintas herramientas o por distintas personas en circunstancias similares.',
  },
  {
    clave: 'C7',
    nombre: 'Recolección estandarizada',
    pregunta: '¿Los datos de origen se recopilan mediante procesos, instrumentos o protocolos estandarizados que aseguren que la medición sea repetible bajo condiciones similares período a período?',
    definicion: 'La recolección de la información debe permitir construir el mismo indicador de la misma manera y bajo condiciones similares, año tras año, de modo que las comparaciones sean válidas.',
  },
  {
    clave: 'C8',
    nombre: 'Solidez, validez, confiabilidad y factibilidad',
    pregunta: '¿El método de cálculo produce mediciones estables y válidas respecto al fenómeno que intenta reflejar, y su implementación es técnicamente realizable?',
    definicion: 'Técnicamente el indicador debe ser sólido, es decir, válido y confiable, así como factible, en términos de que su medición tenga un costo razonable y sea realizable. El criterio incorpora además evidencia sobre el comportamiento estadístico de las variables que integran cada indicador.',
    apoyo: [
      'Estadísticos descriptivos para analizar la calidad de los datos.',
      'Análisis de los coeficientes de variación (en caso de encuestas). Según el INEGI, la precisión es alta con un CV menor a 15%, moderada entre 15% y menos de 30%, y baja con un CV de 30% o más.',
    ],
  },
  {
    clave: 'C9',
    nombre: 'Comparabilidad y sensibilidad a cambios',
    pregunta: '¿Permite el indicador establecer comparaciones válidas entre periodos, regiones o grupos poblacionales, reflejando de manera sensible las variaciones reales del fenómeno?',
    definicion: 'El indicador debe estar disponible para varios años y para distintas regiones, de modo que se pueda observar el comportamiento del fenómeno a través del tiempo y del espacio. Asimismo, debe ser sensible a cambios en el fenómeno, tanto para mejorar como para empeorar.',
    apoyo: ['Análisis de estadística paramétrica y no paramétrica.'],
  },
  {
    clave: 'C10',
    nombre: 'A partir de datos disponibles',
    pregunta: '¿Las fuentes de los datos provienen de fuentes actualmente disponibles?',
    definicion: 'Si bien la selección de un indicador no debe depender exclusivamente de la disponibilidad de información, éste debe ser medible a partir del acervo de datos existente. El criterio evalúa si las fuentes que alimentan al indicador se encuentran actualmente disponibles y accesibles.',
  },
];

/** Escala ordinal de tres valores con la que se califica cada criterio. */
export const ESCALA = [
  {
    valor: 2,
    etiqueta: 'Sí',
    resumen: 'Cumple totalmente el criterio.',
    descripcion: 'Existe evidencia suficiente y clara para afirmar que el indicador satisface el criterio de manera completa.',
  },
  {
    valor: 1,
    etiqueta: 'Parcialmente',
    resumen: 'Cumple parcialmente el criterio.',
    descripcion: 'Existe evidencia de viabilidad, pero es incompleta, presenta limitaciones o ambigüedades, depende de información no suficientemente documentada, o sólo se satisface una parte del criterio.',
  },
  {
    valor: 0,
    etiqueta: 'No',
    resumen: 'No cumple el criterio.',
    descripcion: 'El elemento metodológico requerido está ausente, existe evidencia de una deficiencia sustantiva, o la información disponible no permite sustentar la viabilidad cuando éste resulta indispensable para la evaluación.',
  },
];

export const PUNTAJE_MAXIMO = CRITERIOS.length * 2; // 20
export const CITA = 'Secretaría Ejecutiva del Sistema Nacional Anticorrupción (2026). Proyecto de Metodología de viabilidad de indicadores.';

/** Solo 0, 1 y 2 son calificaciones; cualquier otra cosa es "sin responder". */
export const esCalificacion = (v) => ESCALA.some((e) => e.valor === v);

/** Puntaje total: suma de las diez calificaciones (los criterios sin responder valen 0). */
export const puntajeTotal = (respuestas) =>
  CRITERIOS.reduce((s, c) => s + (esCalificacion(respuestas?.[c.clave]) ? respuestas[c.clave] : 0), 0);

export const criteriosRespondidos = (respuestas) => CRITERIOS.filter((c) => esCalificacion(respuestas?.[c.clave])).length;
export const estaCompleta = (respuestas) => criteriosRespondidos(respuestas) === CRITERIOS.length;

/**
 * Porcentaje de viabilidad = (puntaje total ÷ 20) × 100. Se multiplica por 5 (100/20) para que
 * el resultado sea exacto: la metodología indica que no se redondea ni se ajusta.
 */
export const porcentajeViabilidad = (respuestas) => puntajeTotal(respuestas) * (100 / PUNTAJE_MAXIMO);

/** Evaluación vacía, lista para llenarse. */
export const nuevaEvaluacion = () => ({ nombre: '', anio: null, fuente: '', formula: '', respuestas: {}, evidencias: {} });

/**
 * Matriz de evaluación: un renglón por indicador, las diez columnas de criterios y el
 * porcentaje de viabilidad, igual que las tablas del documento.
 */
export function filasMatriz(evaluaciones) {
  const encabezado = ['Indicador', 'Año', ...CRITERIOS.map((c) => c.clave), 'Puntaje', 'Viabilidad'];
  return [encabezado, ...evaluaciones.map((e) => [
    e.nombre,
    e.anio ?? '',
    ...CRITERIOS.map((c) => (esCalificacion(e.respuestas?.[c.clave]) ? e.respuestas[c.clave] : '')),
    puntajeTotal(e.respuestas),
    `${porcentajeViabilidad(e.respuestas)}%`,
  ])];
}

/**
 * Detalle con la argumentación de cada calificación. La metodología pide mantener la
 * trazabilidad entre la evidencia revisada, la puntuación asignada y el resultado final:
 * la matriz sistematiza los resultados, no sustituye el análisis que los sustenta.
 */
export function filasDetalle(evaluaciones) {
  const encabezado = ['Indicador', 'Año', 'Fuente', 'Fórmula', 'Criterio', 'Nombre del criterio', 'Pregunta guía', 'Respuesta', 'Puntos', 'Evidencia y argumentación'];
  const filas = [encabezado];
  for (const e of evaluaciones) {
    for (const c of CRITERIOS) {
      const valor = e.respuestas?.[c.clave];
      const opcion = ESCALA.find((x) => x.valor === valor);
      filas.push([
        e.nombre, e.anio ?? '', e.fuente ?? '', e.formula ?? '',
        c.clave, c.nombre, c.pregunta,
        opcion?.etiqueta ?? 'Sin responder', esCalificacion(valor) ? valor : '',
        e.evidencias?.[c.clave] ?? '',
      ]);
    }
  }
  return filas;
}

/**
 * Los dos casos del documento, con las calificaciones que ahí se publican. Sirven para ver la
 * matriz llena y para contrastar los resultados del portal con los del documento. La evidencia
 * solo se incluye en los criterios que el documento argumenta de manera explícita.
 */
export const CASOS_EJEMPLO = [
  {
    nombre: 'Tasa de incidencia de la corrupción a nivel estatal',
    anio: 2025,
    fuente: 'INEGI. ENCIG 2025. Indicador incorporado en el Catálogo Nacional de Indicadores del SNIEG.',
    // Trámites con algún acto de corrupción entre la población de 18 años y más que tuvo
    // contacto con una persona servidora pública, por cada 100 mil habitantes.
    formula: 'A / B * 100000',
    respuestas: { C1: 1, C2: 2, C3: 2, C4: 2, C5: 2, C6: 2, C7: 2, C8: 2, C9: 1, C10: 2 },
    evidencias: {
      C1: 'La Encuesta cuenta con un marco conceptual, pero no se identificó un marco teórico específico que desarrolle la construcción, interpretación y alcances de la tasa de incidencia de la corrupción.',
      C6: 'Definición y fórmula documentadas en el Catálogo Nacional de Indicadores del SNIEG.',
      C7: 'Recolección estandarizada a través de la ENCIG.',
      C8: 'La revisión de los coeficientes de variación muestra precisión alta o moderada en 31 de las 32 entidades.',
      C9: 'La estandarización por cada 100,000 habitantes permite comparar entidades, pero el coeficiente de variación de Nayarit supera el 30%, por lo que su comparación debe hacerse con cautela.',
      C10: 'Las fuentes se encuentran disponibles y accesibles.',
    },
  },
  {
    nombre: 'Costo promedio de la corrupción a nivel estatal',
    anio: 2025,
    fuente: 'INEGI. ENCIG 2025. Métrica complementaria; no forma parte del SNIEG.',
    // Monto total erogado entre el número de personas que reportaron una afectación.
    formula: 'A / B',
    respuestas: { C1: 1, C2: 2, C3: 2, C4: 2, C5: 2, C6: 0, C7: 2, C8: 1, C9: 1, C10: 2 },
    evidencias: {
      C1: 'Existe un marco conceptual de la Encuesta, pero no un marco teórico particular para la métrica.',
      C2: 'La métrica es clara y mide con precisión lo que su nombre plantea.',
      C3: 'La métrica es clara y mide con precisión lo que su nombre plantea.',
      C6: 'No se encontró descripción de la fórmula de cálculo en los documentos de la Encuesta ni en los tabulados.',
      C7: 'Método de recolección de información estandarizado y oportuno.',
      C8: '17 entidades presentan un coeficiente de variación entre 15% y 29% (precisión moderada) y 15 entidades superan el 30%, es decir, casi la mitad de las entidades no alcanza un nivel de precisión suficiente.',
      C9: 'La comparación entre periodos exige deflactar y el coeficiente de variación de algunas entidades impide una comparación adecuada.',
      C10: 'Las fuentes se encuentran disponibles y accesibles.',
    },
  },
];
