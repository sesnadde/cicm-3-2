// Vocabulario de las columnas de una serie. Lo comparten los lectores de paquete (inegi.js,
// encig.js), la agregación (agregacion.js) y la validación del servidor (src/validacion.js):
// una columna que el navegador sabe construir tiene que ser una que el servidor sepa guardar.
// Este módulo no importa nada, para que pueda cargarse desde cualquiera de los tres lados.

/**
 * Columnas clásicas: las de una variable de los censos de gobierno y de la captura manual.
 * Una serie puede traer en su lugar un desglose propio ([{clave, etiqueta}]): en las encuestas,
 * las respuestas de la pregunta (Sí, No, Mucha confianza…) son sus columnas; en los censos, las
 * categorías de la tabla (tipo de sanción, rango de edad…).
 */
export const COMPONENTES = ['total', 'hombres', 'mujeres', 'no_especificado'];
/** Las de sexo, que son las clásicas sin el total. */
export const SEXOS = COMPONENTES.slice(1);
export const ETIQUETAS_BASE = { total: 'Total', hombres: 'Hombres', mujeres: 'Mujeres', no_especificado: 'No especificado' };

/** Claves de las columnas de una serie, siempre empezando por «total». */
export const componentesDe = (serie) =>
  (serie?.desglose?.length ? ['total', ...serie.desglose.map((d) => d.clave)] : COMPONENTES);

/** Nombres que ya ocupa una fila o una columna clásica: una columna no puede llamarse así. */
export const RESERVADAS = new Set(['clave', 'unidad', 'categoria', ...COMPONENTES]);
/** Una clave de columna se escribe en una fórmula de indicador: debe ser un identificador. */
export const RE_CLAVE = /^[a-z][a-z0-9_]*$/;
export const MAX_CLAVE = 32;
/** Tope de columnas de una variable, tanto al construirla como al guardarla. */
export const MAX_COLUMNAS = 60;

/**
 * Clave con la que se nombra una columna: sale de su etiqueta, para que se pueda escribir en
 * una fórmula de indicador (A.si / A.total * 100, A.amonestacion_publica / A.total * 100).
 */
export function claveComponente(etiqueta, usadas, max = 24) {
  let base = etiqueta.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max).replace(/_+$/, '') || 'col';
  if (/^\d/.test(base)) base = `c${base}`; // una clave no puede empezar con dígito
  let clave = base;
  for (let n = 2; RESERVADAS.has(clave) || usadas.has(clave); n++) clave = `${base}_${n}`;
  usadas.add(clave);
  return clave;
}

// ---------------------------------------------------------------------------
// Desagregación en columnas: las categorías de una dimensión (sexo, tipo de trámite…) dejan de
// abrir una fila por categoría y pasan a ser columnas de la misma fila. Así un indicador puede
// comparar categorías de la misma unidad (A.mujeres / A.total * 100), que con una fila por
// categoría sería imposible: cada fila se calcula por separado.
// ---------------------------------------------------------------------------

/** Cómo nombran los catálogos del INEGI a cada sexo, y la columna clásica que le toca. */
const SEXO_POR_ETIQUETA = [
  [/^(hombres?|masculinos?|var[oó]n(es)?|h)$/i, 'hombres'],
  [/^(mujer(es)?|femeninos?|m)$/i, 'mujeres'],
  [/^no\s+(especificad|identificad)[oa]s?$/i, 'no_especificado'],
];

/** Columna clásica de sexo que nombra esta etiqueta de catálogo, o null. */
export const claveSexo = (etiqueta) =>
  SEXO_POR_ETIQUETA.find(([re]) => re.test(String(etiqueta ?? '').trim()))?.[1] ?? null;

/**
 * Si las categorías de una dimensión son los sexos (y nada más), sus columnas clásicas; si no,
 * null. Se exige hombres y mujeres: "No especificado" solo no es una desagregación por sexo.
 */
export function clavesDeSexo(etiquetas) {
  const claves = etiquetas.map(claveSexo);
  if (!claves.length || claves.some((c) => !c) || new Set(claves).size !== claves.length) return null;
  return claves.includes('hombres') && claves.includes('mujeres') ? claves : null;
}

/**
 * Plan de columnas de una variable desagregada en columnas.
 * @param categorias [{bruta, etiqueta}] categorías de la dimensión, en el orden en que se pintan
 * @param propias    claves de las columnas que la variable ya traía (sin contar las vacías)
 * @param etiquetas  nombre visible de cada columna propia
 * @returns {{desglose: null|{clave,etiqueta}[], celdas: {clave,bruta,comp}[]}}
 *   `desglose` null = la serie queda con las columnas clásicas (la desagregación era por sexo y
 *   la variable no traía ya sus propios sexos): así el mapa, los rótulos y las fórmulas
 *   (A.mujeres) la tratan igual que a una variable de censo desglosada por sexo en origen.
 */
export function columnasEnCruce(categorias, propias, etiquetas = ETIQUETAS_BASE) {
  // Con una sola columna propia (lo habitual: «total») la categoría basta para nombrar la
  // columna; con varias hay que cruzarlas (Hombre – Confianza, Mujer – Confianza…).
  const simple = propias.length <= 1;
  const base = propias[0] ?? 'total';
  if (simple) {
    const sexos = clavesDeSexo(categorias.map((c) => c.etiqueta));
    if (sexos) return { desglose: null, celdas: categorias.map((c, i) => ({ clave: sexos[i], bruta: c.bruta, comp: base })) };
  }
  const usadas = new Set();
  const celdas = [];
  // En el cruce la clave lleva las dos partes recortadas, no los primeros 24 caracteres del
  // nombre entero: «secretaria_de_fina_total» se escribe en una fórmula; «secretaria_de_finanzas_a» y
  // su gemela «…_2» no se distinguirían.
  const recorte = (s, n) => (s.length > n ? s.slice(0, n) : s);
  categorias.forEach((c, i) => {
    const etiquetaCat = c.etiqueta || `Categoría ${i + 1}`;
    for (const comp of simple ? [base] : propias) {
      const etiquetaComp = simple ? '' : (etiquetas[comp] ?? comp);
      const nombre = [etiquetaCat, etiquetaComp].filter(Boolean).join(' – ');
      const corta = simple ? nombre : `${recorte(etiquetaCat, 18)} ${recorte(etiquetaComp, 10)}`;
      celdas.push({ clave: claveComponente(corta, usadas, 30), etiqueta: nombre, bruta: c.bruta, comp });
    }
  });
  if (celdas.length > MAX_COLUMNAS) {
    throw new Error(`Desagregar en columnas daría ${celdas.length} columnas (el máximo es ${MAX_COLUMNAS}). Desagrega en filas o elige otra dimensión.`);
  }
  return { desglose: celdas.map(({ clave, etiqueta }) => ({ clave, etiqueta })), celdas };
}
