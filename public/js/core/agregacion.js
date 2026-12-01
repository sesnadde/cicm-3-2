// Agregación de una tabla INEGI por unidad: entidad federativa (CNGE), institución (CNGF)
// o total federal, con desagregación opcional por una columna de catálogo.
import { normalizarClave } from './inegi.js';
import { COMPONENTES, componentesDe, ETIQUETAS_BASE } from './columnas.js';

// El vocabulario de columnas vive en columnas.js (lo comparte el servidor); se reexporta aquí
// para que los módulos que agregan y exportan tengan un solo sitio de donde importar.
export { COMPONENTES, componentesDe, ETIQUETAS_BASE } from './columnas.js';

/** Nombre visible de cada columna de estas series (las del desglose mandan sobre las clásicas). */
export function etiquetasComponentes(series) {
  const etiquetas = { ...ETIQUETAS_BASE };
  for (const s of series) for (const d of s?.desglose ?? []) etiquetas[d.clave] ??= d.etiqueta;
  return etiquetas;
}


/** Códigos del INEGI en orden de prioridad cuando ningún registro trae un número. */
export const CODIGOS = ['NP', 'ND', 'NSS', 'NA'];
const INFORMATIVOS = ['NP', 'ND', 'NSS'];

/** Número, código del INEGI (NA, NSS, ND, NP) o null (vacío / NULL). */
export function leerValor(texto) {
  const s = (texto ?? '').trim();
  if (s === '' || s.toUpperCase() === 'NULL') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s.toUpperCase();
}

/**
 * Celda de resultado: { v: número|null, c: código|null, p: true si la suma omitió registros NSS/ND/NP }.
 * null significa que la fuente no tiene ese componente (p. ej. sin desagregación por sexo).
 */
class Acumulador {
  suma = 0;
  n = 0;
  codigos = new Set();
  agregar(texto) {
    const x = leerValor(texto);
    if (x === null) return;
    if (typeof x === 'number') {
      this.suma += x;
      this.n++;
    } else this.codigos.add(x);
  }
  celda() {
    if (this.n) return { v: this.suma, c: null, p: INFORMATIVOS.some((k) => this.codigos.has(k)) };
    return { v: null, c: CODIGOS.find((k) => this.codigos.has(k)) ?? null, p: false };
  }
}

/** Suma celdas ya calculadas con la misma regla que al leer los CSV. */
function sumarCeldas(celdas) {
  let suma = 0;
  let n = 0;
  let parcial = false;
  const codigos = new Set();
  for (const c of celdas) {
    if (c.v != null) {
      suma += c.v;
      n++;
      parcial ||= c.p;
    } else if (c.c) codigos.add(c.c);
  }
  if (n) return { v: suma, c: null, p: parcial || INFORMATIVOS.some((k) => codigos.has(k)) };
  return { v: null, c: CODIGOS.find((k) => codigos.has(k)) ?? null, p: false };
}

/** Total agregado de unas filas por componente; null si ninguna fila trae ese componente. */
export function resumirFilas(filas, componentes = COMPONENTES) {
  return Object.fromEntries(componentes.map((comp) => {
    const celdas = filas.map((f) => f[comp]).filter((c) => c != null);
    return [comp, celdas.length ? sumarCeldas(celdas) : null];
  }));
}

/**
 * Total agregado de una serie (suma de todas sus observaciones). Los indicadores guardan el suyo
 * al crearse, porque sumar porcentajes o tasas por entidad no tendría sentido.
 */
export function resumenDe(serie) {
  if (serie.resumen) return serie.resumen;
  const componentes = componentesDe(serie);
  if (serie.tipo === 'indicador') return Object.fromEntries(componentes.map((c) => [c, null]));
  return resumirFilas(serie.filas, componentes);
}

/**
 * Columnas de una serie con algún dato en sus filas. Una variable sin desglose por sexo
 * (p. ej. "Ingresos brutos mensuales") deja hombres y mujeres en null en todas sus filas: no
 * tiene sentido mostrarles una columna. Con `numerico`, solo las que traen números: un mapa no
 * puede pintar un código del INEGI.
 */
export const columnasConDatos = (serie, { numerico = false } = {}) =>
  componentesDe(serie).filter((c) => serie.filas.some((f) => (numerico ? f[c]?.v != null : f[c] != null)));

/**
 * Columnas que alguna de estas series trae realmente, en orden de aparición; "total" siempre se
 * conserva. El total agregado de una variable no aporta nada que sus filas no digan (es su suma),
 * así que basta mirar `resumen` cuando la serie lo trae guardado.
 */
export function componentesPresentes(series) {
  const columnas = ['total'];
  const vistas = new Set(columnas);
  for (const s of series) {
    for (const c of componentesDe(s)) {
      if (vistas.has(c)) continue;
      if (s.resumen?.[c] != null || s.filas.some((f) => f[c] != null)) {
        vistas.add(c);
        columnas.push(c);
      }
    }
  }
  return columnas;
}

/** Nombre de la fila de total agregado, como en los tabulados del INEGI. */
export const etiquetaTotal = (nivel) => ({ Estatal: 'Estados Unidos Mexicanos', Federal: 'Total federal' })[nivel] ?? 'Total';

const colador = new Intl.Collator('es', { numeric: true });

/**
 * @param tabla      descripción de la tabla (leerEstructura)
 * @param filas      CSV de datos ya parseado (con encabezado)
 * @param variables  variables de la tabla a calcular
 * @param catalogos  catálogos del paquete
 * @param desagregarPor  columna de dimensión o null
 * @returns {{variableId:string, filas:object[]}[]}
 */
export function agregarTabla(tabla, filas, variables, catalogos, desagregarPor = null) {
  const [enc = [], ...datos] = filas;
  const idx = new Map(enc.map((h, i) => [h.trim(), i])); // por nombre: el orden puede diferir del diccionario
  const indice = (col) => {
    const i = idx.get(col);
    if (i === undefined) throw new Error(`La tabla ${tabla.clave} no tiene la columna ${col}.`);
    return i;
  };
  const { tipo, columna } = tabla.unidad;
  const iUnidad = columna ? indice(columna) : -1;
  const iDim = desagregarPor ? indice(desagregarPor) : -1;
  const iNombre = idx.get('nombre1') ?? -1;
  const catUnidad = tipo === 'estado' ? catalogos.cve_ent : catalogos[columna];
  const catDim = desagregarPor ? catalogos[desagregarPor] : null;

  const columnas = [...new Set(variables.flatMap((v) => Object.values(v.columnas)))].map((c) => [c, indice(c)]);
  const grupos = new Map();
  for (const f of datos) {
    // Algunas tablas incluyen una fila "TOTAL" que duplicaría la suma (p. ej. CDMX en m1s5p28a).
    if (iNombre >= 0 && (f[iNombre] ?? '').trim().toUpperCase() === 'TOTAL') continue;
    const bruta = iUnidad >= 0 ? (f[iUnidad] ?? '').trim() : '';
    const clave = tipo === 'estado' ? bruta.padStart(2, '0') : tipo === 'institucion' ? bruta : 'FED';
    const catBruta = iDim >= 0 ? (f[iDim] ?? '').trim() : '';
    const k = `${clave}\u0000${catBruta}`;
    let g = grupos.get(k);
    if (!g) {
      const unidad = tipo === 'nacional' ? 'Total federal' : (catUnidad?.[normalizarClave(bruta)] ?? bruta);
      const categoria = iDim >= 0 ? (catDim?.[normalizarClave(catBruta)] ?? catBruta) : '';
      g = { clave, unidad, categoria, catBruta, registros: 0, acum: new Map(columnas.map(([c]) => [c, new Acumulador()])) };
      grupos.set(k, g);
    }
    g.registros++;
    for (const [c, i] of columnas) g.acum.get(c).agregar(f[i]);
  }

  const orden = [...grupos.values()].sort((a, b) => colador.compare(a.clave, b.clave) || colador.compare(a.catBruta, b.catBruta));
  return variables.map((v) => {
    const comps = componentesDe(v);
    return {
      variableId: v.id,
      desglose: v.desglose ?? null, // siempre presente: null = la serie usa las columnas clásicas
      filas: orden.map((g) => {
        const celda = (comp) => (v.columnas[comp] ? g.acum.get(v.columnas[comp]).celda() : null);
        return {
          clave: g.clave,
          unidad: g.unidad,
          categoria: g.categoria,
          ...Object.fromEntries(comps.map((c) => [c, celda(c)])),
          ...(v.medida === 'registros' ? { total: { v: g.registros, c: null, p: false } } : {}),
        };
      }),
    };
  });
}
