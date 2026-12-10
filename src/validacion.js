// Validación estricta (lista blanca) de las series que un administrador envía para guardar.
// El vocabulario de columnas sale del mismo módulo que usa el navegador para construirlas
// (public/js/core/columnas.js): una clave que el portal sabe generar es una que aquí se acepta.
import { componentesDe, MAX_CLAVE, MAX_COLUMNAS, RE_CLAVE, RESERVADAS } from '../public/js/core/columnas.js';

export class ErrorValidacion extends Error {}

const TIPOS = ['variable', 'indicador', 'manual'];
const NIVELES = ['Estatal', 'Federal', 'Mixto'];
const CODIGOS = ['NA', 'NSS', 'ND', 'NP'];
export const MAX_SERIES = 50;
export const MAX_FILAS = 100_000;
export { MAX_COLUMNAS as MAX_COMPONENTES } from '../public/js/core/columnas.js';

const falla = (msg) => { throw new ErrorValidacion(msg); };

function texto(v, campo, max, { opcional = false } = {}) {
  if (v == null || v === '') return opcional ? null : falla(`Falta ${campo}.`);
  if (typeof v !== 'string' || v.length > max) falla(`${campo} no es válido (texto de hasta ${max} caracteres).`);
  return v.trim();
}

const opcion = (v, campo, opciones) => (opciones.includes(v) ? v : falla(`${campo} debe ser uno de: ${opciones.join(', ')}.`));

function celda(c, donde) {
  if (c === null || c === undefined) return null;
  if (typeof c !== 'object' || Array.isArray(c)) falla(`Celda no válida en ${donde}.`);
  const v = c.v ?? null;
  if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) falla(`Valor no numérico en ${donde}.`);
  const codigo = c.c ?? null;
  if (codigo !== null && !CODIGOS.includes(codigo)) falla(`Código no válido en ${donde}.`);
  return { v, c: codigo, p: c.p === true };
}

/**
 * Columnas propias de una serie de encuesta: [{clave, etiqueta}] con las respuestas de la
 * pregunta (Sí, No…). Sin desglose, la serie usa las columnas clásicas.
 */
function desglose(d, donde) {
  if (d === null || d === undefined) return null;
  if (!Array.isArray(d) || !d.length || d.length > MAX_COLUMNAS) {
    falla(`El desglose de ${donde} no es válido (de 1 a ${MAX_COLUMNAS} columnas).`);
  }
  const vistas = new Set();
  return d.map((x) => {
    const clave = texto(x?.clave, `clave de columna (${donde})`, MAX_CLAVE);
    if (!RE_CLAVE.test(clave) || RESERVADAS.has(clave) || vistas.has(clave)) {
      falla(`Clave de columna no válida o repetida en ${donde}: «${clave}».`);
    }
    vistas.add(clave);
    return { clave, etiqueta: texto(x?.etiqueta, `nombre de columna (${donde})`, 200) };
  });
}

/** Total agregado opcional, con una celda por columna de la serie. */
function resumen(r, donde, componentes) {
  if (r === null || r === undefined) return null;
  if (typeof r !== 'object' || Array.isArray(r)) falla(`Total agregado no válido en ${donde}.`);
  const lugar = `el total de ${donde}`;
  return Object.fromEntries(componentes.map((c) => [c, celda(r[c], lugar)]));
}

export function validarSeries(cuerpo) {
  const series = cuerpo?.series;
  if (!Array.isArray(series) || !series.length) falla('Envía al menos una serie.');
  if (series.length > MAX_SERIES) falla(`Se pueden guardar hasta ${MAX_SERIES} series a la vez.`);
  let total = 0;
  const vistas = new Set();
  return series.map((s, i) => {
    const donde = `la serie ${i + 1}`;
    if (!Array.isArray(s?.filas) || !s.filas.length) falla(`${donde} no tiene filas.`);
    total += s.filas.length;
    if (total > MAX_FILAS) falla(`El envío excede ${MAX_FILAS} filas.`);
    const anio = s.anio ?? null;
    if (anio !== null && !(Number.isInteger(anio) && anio >= 1900 && anio <= 2100)) falla(`Año no válido en ${donde}.`);
    const columnas = desglose(s.desglose, donde);
    const componentes = componentesDe({ desglose: columnas });
    const limpia = {
      tipo: opcion(s.tipo, 'tipo', TIPOS),
      // El asunto de la tabla del INEGI, aparte del nombre de la variable: dos tablas tienen
      // cada una su «Total», y es la pregunta la que dice de cuál se trata.
      pregunta: texto(s.pregunta, 'pregunta', 500, { opcional: true }),
      nombre: texto(s.nombre, 'nombre', 500),
      nivel: opcion(s.nivel, 'nivel', NIVELES),
      anio,
      periodo: texto(s.periodo, 'periodo', 50, { opcional: true }),
      fuente: texto(s.fuente, 'fuente', 1000, { opcional: true }),
      formula: texto(s.formula, 'fórmula', 500, { opcional: true }),
      desagregacion: texto(s.desagregacion, 'desagregación', 300, { opcional: true }),
      desglose: columnas,
      resumen: resumen(s.resumen, donde, componentes),
      filas: s.filas.map((f, j) => {
        const lugar = `${donde}, fila ${j + 1}`;
        if (typeof f !== 'object' || f === null) falla(`Fila no válida en ${lugar}.`);
        return {
          clave: texto(String(f.clave ?? ''), `clave (${lugar})`, 100),
          unidad: texto(f.unidad, `unidad (${lugar})`, 500),
          categoria: texto(f.categoria, `categoría (${lugar})`, 500, { opcional: true }) ?? '',
          ...Object.fromEntries(componentes.map((c) => [c, celda(f[c], lugar)])),
        };
      }),
    };
    const llave = JSON.stringify([limpia.pregunta, limpia.nombre, limpia.nivel, limpia.anio, limpia.desagregacion]);
    if (vistas.has(llave)) falla(`Hay dos series con la misma pregunta, nombre, nivel, año y desagregación («${limpia.nombre}»).`);
    vistas.add(llave);
    return limpia;
  });
}
