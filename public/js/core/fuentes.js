// Catálogo de las fuentes del INEGI que el portal conoce, con lo que cada instrumento permite
// y lo que no. Es el único sitio donde vive esa información: la usan el embudo de la portada
// («¿Censo o encuesta? ¿Estatal o federal?»), la validación del ZIP que se carga y los textos
// de ayuda. Este módulo no importa nada, para que lo pueda leer cualquiera de los tres lados.
//
// El embudo existe porque los tres instrumentos no son intercambiables: cambian la unidad de
// análisis (entidad federativa, institución federal, población entrevistada), el formato del
// paquete (conteos ya agregados o microdatos) y, por tanto, lo que se puede calcular. Elegir
// primero la fuente deja fijados esos límites antes de cargar nada.

/** Clases de instrumento: la primera pregunta del embudo. */
export const CLASES = [
  {
    id: 'censo',
    titulo: 'Censo de gobierno',
    resumen: 'Cifras que cada institución pública reporta de sí misma, ya sumadas por el INEGI. Anual.',
    pregunta: '¿De qué ámbito de gobierno?',
  },
  {
    id: 'encuesta',
    titulo: 'Encuesta a la población',
    resumen: 'Respuestas de personas entrevistadas, expandidas a población con el factor del INEGI.',
    pregunta: null, // solo hay una encuesta: no hace falta la segunda pregunta
  },
];

/**
 * Las tres fuentes del portal. `ediciones` son las verificadas con paquetes reales; otros años
 * del mismo programa funcionan igual mientras el INEGI no cambie la estructura.
 */
export const FUENTES = [
  {
    id: 'CNGE',
    clase: 'censo',
    ambito: 'estatal',
    ambitoTitulo: 'Estatal',
    ambitoResumen: 'Las 32 entidades federativas y sus instituciones.',
    siglas: 'CNGE',
    nombre: 'Censo Nacional de Gobiernos Estatales',
    programa: 'cnge',
    formato: 'censo',
    nivel: 'Estatal',
    unidad: 'Entidad federativa',
    unidadCorta: 'entidad federativa',
    mapa: true,
    ediciones: [2025, 2024],
    queMide:
      'Lo que las instituciones de los gobiernos estatales reportan de sí mismas: personal, '
      + 'presupuesto, control interno y anticorrupción, trámites, transparencia, programas sociales…',
    ejemploZip: 'conjunto_de_datos_rec_huma_cnge2025_csv.zip',
    ruta: [
      'En el listado de programas, cuarta columna: Información de Gobierno, Seguridad Pública e Impartición de Justicia.',
      'Despliega Censos → Gobierno Estatal → Ejecutivo.',
      'Elige el Censo Nacional de Gobiernos Estatales (CNGE) y, en el menú de la izquierda, el año.',
      'Abre la pestaña Datos abiertos (no «Documentación» ni «Tabulados»).',
      'En Archivos para descarga, despliega el grupo y pulsa el botón verde CSV del módulo que te interese.',
    ],
    limites: [
      'Un ZIP por módulo (recursos humanos, control interno y anticorrupción, trámites…). Puedes cargar varios.',
      'Las cifras ya vienen sumadas: cada fila es una institución y el portal las agrega por entidad.',
      'La columna «Total» es la que publica el INEGI, no la suma de hombres y mujeres.',
      'Sí hay mapa: la unidad de análisis es la entidad federativa.',
    ],
    // La clave de entidad cambió de nombre entre ediciones; el lector lo resuelve solo, pero
    // conviene decirlo porque explica por qué el mismo módulo de dos años se ve igual aquí.
    nota: 'Hasta la edición 2024 la clave de entidad se llamaba «entidad_a» y desde 2025 «cve_ent»: el portal reconoce las dos.',
  },
  {
    id: 'CNGF',
    clase: 'censo',
    ambito: 'federal',
    ambitoTitulo: 'Federal',
    ambitoResumen: 'Las instituciones de la Administración Pública Federal.',
    siglas: 'CNGF',
    nombre: 'Censo Nacional de Gobierno Federal',
    programa: 'cngf',
    formato: 'censo',
    nivel: 'Federal',
    unidad: 'Institución de la Administración Pública Federal',
    unidadCorta: 'institución federal',
    mapa: false,
    ediciones: [2025, 2024],
    queMide:
      'Lo mismo que el censo estatal, pero del gobierno federal: cada fila es una institución '
      + 'de la Administración Pública Federal, no una entidad.',
    ejemploZip: 'conjunto_de_datos_rec_huma_cngf2025_csv.zip',
    ruta: [
      'En el listado de programas, cuarta columna: Información de Gobierno, Seguridad Pública e Impartición de Justicia.',
      'Despliega Censos → Gobierno Federal → Ejecutivo.',
      'Elige el Censo Nacional de Gobierno Federal (CNGF) y, en el menú de la izquierda, el año.',
      'Abre la pestaña Datos abiertos (no «Documentación» ni «Tabulados»).',
      'En Archivos para descarga, despliega el grupo y pulsa el botón verde CSV del módulo que te interese.',
    ],
    limites: [
      'Un ZIP por módulo. Puedes cargar varios.',
      'La unidad es la institución federal; algunas tablas solo publican el total federal.',
      'No hay mapa por entidad: este censo no se levanta por entidad federativa.',
      'En la edición 2024 varias tablas traen una columna por institución (hasta 289) donde la de 2025 usa un catálogo: ahí las variables salen sueltas.',
    ],
    nota: null,
  },
  {
    id: 'ENCIG',
    clase: 'encuesta',
    ambito: null,
    ambitoTitulo: null,
    ambitoResumen: null,
    siglas: 'ENCIG',
    nombre: 'Encuesta Nacional de Calidad e Impacto Gubernamental',
    programa: 'encig',
    formato: 'microdatos',
    nivel: 'Estatal',
    unidad: 'Entidad federativa (población de 18 años y más en ciudades de 100 mil habitantes o más)',
    unidadCorta: 'entidad federativa',
    mapa: true,
    ediciones: [2025, 2023],
    queMide:
      'Lo que la población vive y percibe: experiencias de corrupción, confianza en instituciones, '
      + 'satisfacción con trámites y servicios públicos. Se levanta cada dos años.',
    ejemploZip: 'conjunto_de_datos_encig2025_csv.zip',
    ruta: [
      'En el listado de programas, cuarta columna: Información de Gobierno, Seguridad Pública e Impartición de Justicia.',
      'Despliega Encuestas y elige la Encuesta Nacional de Calidad e Impacto Gubernamental (ENCIG).',
      'Elige el año en el menú de la izquierda (se levanta cada dos años).',
      'Abre la pestaña Datos abiertos (no «Documentación» ni «Tabulados»).',
      'En Archivos para descarga pulsa el botón verde CSV: baja un solo ZIP con la encuesta completa.',
    ],
    limites: [
      'Un solo ZIP con la encuesta completa: trae una carpeta por sección del cuestionario. Cárgalo entero, no sección por sección.',
      'Son microdatos: una fila por persona, vivienda o trámite. El portal los suma con el factor de expansión que publica el INEGI.',
      'Las cifras son estimaciones de población, no personas entrevistadas; «Número de registros» es el único dato sin ponderar.',
      'No se pueden cruzar preguntas de secciones distintas: cada sección es un archivo aparte.',
      'Sí hay mapa: la encuesta es representativa por entidad.',
    ],
    nota: null,
  },
];

/** Fuente «abierta»: cualquier otro paquete del INEGI con la misma estructura. */
export const OTRA_FUENTE = {
  id: 'OTRA',
  clase: null,
  ambito: null,
  ambitoTitulo: null,
  ambitoResumen: null,
  siglas: null,
  nombre: 'Otro paquete de datos abiertos del INEGI',
  programa: null,
  formato: null,
  nivel: null,
  unidad: 'La que traiga el paquete',
  unidadCorta: 'la que traiga el paquete',
  mapa: null,
  ediciones: [],
  queMide:
    'Cualquier censo o encuesta del INEGI con la misma estructura de datos abiertos en CSV '
    + '(CNGM, CNPJE, CNSIPEE, ENVIPE…). El portal deduce de los archivos la unidad de análisis.',
  ejemploZip: null,
  ruta: [
    'En el listado de programas elige el tema, el programa y el año que te interesen.',
    'Abre la pestaña Datos abiertos (no «Documentación» ni «Tabulados»).',
    'Pulsa el botón verde CSV. El ZIP tiene que traer las carpetas conjunto_de_datos, diccionario_de_datos y catalogos.',
  ],
  limites: [
    'Sin los apoyos propios de las tres fuentes del portal: no se comprueba que el paquete sea el que esperabas.',
    'Si el ZIP no trae la estructura de datos abiertos del INEGI, el portal lo rechaza y no se pierde nada.',
  ],
  nota: null,
};

export const TODAS_LAS_FUENTES = [...FUENTES, OTRA_FUENTE];

/** Fuente por su identificador (las siglas del programa). */
export const fuentePorId = (id) => TODAS_LAS_FUENTES.find((f) => f.id === id) ?? null;

/** Fuentes de una clase, en el orden en que se ofrecen. */
export const fuentesDeClase = (clase) => FUENTES.filter((f) => f.clase === clase);

/** Dirección del programa en el sitio del INEGI, con su año si se indica. */
export const urlInegi = (fuente, anio = null) =>
  (fuente?.programa
    ? `https://www.inegi.org.mx/programas/${fuente.programa}/${anio ? `${anio}/` : ''}`
    : 'https://www.inegi.org.mx/datosabiertos/');

/**
 * Qué fuente es el paquete que se acaba de abrir. Se reconoce por las siglas que el lector saca
 * de los archivos del ZIP (`estructura.censo`), no por el nombre del archivo que la persona
 * cargó: un ZIP renombrado sigue siendo lo que es.
 */
export const reconocerFuente = (estructura) =>
  FUENTES.find((f) => f.id === String(estructura?.censo ?? '').toUpperCase()) ?? null;

/** «CNGE 2025», para nombrar un paquete en un aviso. */
const edicion = (siglas, anio) => [siglas, anio].filter(Boolean).join(' ');

/** Un censo, una encuesta: el artículo cambia y el texto tiene que leerse bien. */
const articulo = (fuente, contraido = false) =>
  (fuente.clase === 'encuesta' ? (contraido ? 'de la' : 'la') : (contraido ? 'del' : 'el'));

/** Lo que trae el paquete, para explicar en qué se diferencian dos fuentes de la misma unidad. */
const QUE_TRAE = {
  censo: 'conteos que las instituciones ya reportaron sumados',
  microdatos: 'microdatos que hay que expandir con un factor para estimar población',
};

/** En qué se diferencian dos fuentes, dicho con lo que de verdad cambia entre ellas. */
function diferencia(cargada, elegida) {
  if (cargada.unidadCorta !== elegida.unidadCorta) {
    return `la unidad de análisis ${articulo(cargada, true)} ${cargada.siglas} es la ${cargada.unidadCorta}`
      + ` y la ${articulo(elegida, true)} ${elegida.siglas}, la ${elegida.unidadCorta}`;
  }
  return `${cargada.siglas} trae ${QUE_TRAE[cargada.formato]} y ${elegida.siglas}, ${QUE_TRAE[elegida.formato]}`;
}

/**
 * ¿El paquete abierto corresponde a la fuente elegida en el embudo? Devuelve null si encaja, o
 * el problema con el texto que se le muestra a la persona.
 * @returns {null | {tipo: 'otra-fuente'|'desconocida', mensaje: string, sugerida: object|null}}
 */
export function revisarPaquete(fuente, estructura, nombreArchivo = '') {
  const reconocida = reconocerFuente(estructura);
  const archivo = nombreArchivo ? `«${nombreArchivo}» ` : 'El paquete ';
  // La fuente abierta acepta cualquier paquete: para eso está.
  if (!fuente || fuente.id === 'OTRA') {
    if (reconocida) return null;
    return {
      tipo: 'desconocida',
      sugerida: null,
      mensaje: `${archivo}no es ninguna de las tres fuentes del portal (${FUENTES.map((f) => f.siglas).join(', ')}): `
        + 'se procesa con lo que digan sus propios archivos.',
    };
  }
  if (reconocida?.id === fuente.id) return null;
  if (reconocida) {
    return {
      tipo: 'otra-fuente',
      sugerida: reconocida,
      mensaje: `${archivo}es ${articulo(reconocida, true)} ${reconocida.nombre} `
        + `(${edicion(reconocida.siglas, estructura.anio)}), y elegiste ${articulo(fuente)} ${fuente.nombre} `
        + `(${fuente.siglas}). Cada instrumento se procesa distinto: ${diferencia(reconocida, fuente)}.`,
    };
  }
  return {
    tipo: 'desconocida',
    sugerida: null,
    mensaje: `${archivo}no parece ser ${articulo(fuente, true)} ${fuente.nombre} (${fuente.siglas}): `
      + `el ZIP se identifica como «${edicion(estructura?.censo ?? 'sin siglas', estructura?.anio)}».`,
  };
}
