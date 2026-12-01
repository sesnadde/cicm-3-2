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
export function claveComponente(etiqueta, usadas) {
  let base = etiqueta.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24).replace(/_+$/, '') || 'col';
  if (/^\d/.test(base)) base = `c${base}`; // una clave no puede empezar con dígito
  let clave = base;
  for (let n = 2; RESERVADAS.has(clave) || usadas.has(clave); n++) clave = `${base}_${n}`;
  usadas.add(clave);
  return clave;
}
