// Agregación de una tabla INEGI por unidad: entidad federativa (CNGE), institución (CNGF)
// o total federal, con desagregación opcional por una columna de catálogo.
import { normalizarClave } from './inegi.js';
import { columnasEnCruce, COMPONENTES, componentesDe, ETIQUETAS_BASE } from './columnas.js';

// El vocabulario de columnas vive en columnas.js (lo comparte el servidor); se reexporta aquí
// para que los módulos que agregan y exportan tengan un solo sitio de donde importar.
export { columnasEnCruce, COMPONENTES, componentesDe, ETIQUETAS_BASE } from './columnas.js';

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
 * @param desagregarEn   'filas' (una fila por unidad y categoría) o 'columnas' (una columna por
 *   categoría, para que un indicador pueda comparar categorías de la misma unidad)
 * @returns {{variableId:string, filas:object[]}[]}
 */
export function agregarTabla(tabla, filas, variables, catalogos, desagregarPor = null, desagregarEn = 'filas') {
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
  // El catálogo se busca por el nombre real de la columna de unidad: en el censo estatal es
  // `cve_ent` desde 2025 y `entidad_a` en las ediciones anteriores.
  const catUnidad = catalogos[columna] ?? (tipo === 'estado' ? catalogos.cve_ent : null);
  const catDim = desagregarPor ? catalogos[desagregarPor] : null;
  const enColumnas = iDim >= 0 && desagregarEn === 'columnas';

  const columnas = [...new Set(variables.flatMap((v) => Object.values(v.columnas)))].map((c) => [c, indice(c)]);
  const nuevoGrupo = (clave, unidad, categoria, catBruta) =>
    ({ clave, unidad, categoria, catBruta, registros: 0, acum: new Map(columnas.map(([c]) => [c, new Acumulador()])) });
  const grupos = new Map();
  // Con la desagregación en columnas, la fila de cada unidad necesita además su total sobre
  // TODOS sus registros: el mismo valor que daría la tabla sin desagregar, no una suma de
  // categorías (así los códigos del INEGI y las sumas parciales se resuelven igual).
  const totales = enColumnas ? new Map() : null;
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
      g = nuevoGrupo(clave, unidad, categoria, catBruta);
      grupos.set(k, g);
    }
    const destinos = [g];
    if (totales) {
      let t = totales.get(clave);
      if (!t) totales.set(clave, t = nuevoGrupo(g.clave, g.unidad, '', ''));
      destinos.push(t);
    }
    for (const d of destinos) {
      d.registros++;
      for (const [c, i] of columnas) d.acum.get(c).agregar(f[i]);
    }
  }

  const orden = [...grupos.values()].sort((a, b) => colador.compare(a.clave, b.clave) || colador.compare(a.catBruta, b.catBruta));
  /** Celda de una variable en un grupo; null = la fuente no tiene esa columna. */
  const valorDe = (v) => (g, comp) => {
    if (!g) return null;
    if (v.medida === 'registros') return { v: g.registros, c: null, p: false };
    return v.columnas[comp] ? g.acum.get(v.columnas[comp]).celda() : null;
  };

  if (!enColumnas) {
    return variables.map((v) => {
      const comps = componentesDe(v);
      const valor = valorDe(v);
      return {
        variableId: v.id,
        desglose: v.desglose ?? null, // siempre presente: null = la serie usa las columnas clásicas
        filas: orden.map((g) => ({
          clave: g.clave,
          unidad: g.unidad,
          categoria: g.categoria,
          ...Object.fromEntries(comps.map((c) => [c, valor(g, c)])),
          ...(v.medida === 'registros' ? { total: { v: g.registros, c: null, p: false } } : {}),
        })),
      };
    });
  }

  // Las categorías de la dimensión, en el mismo orden en que irían como filas.
  const categorias = [...new Map(orden.map((g) => [g.catBruta, { bruta: g.catBruta, etiqueta: g.categoria || 'Sin dato' }])).values()]
    .sort((a, b) => colador.compare(a.bruta, b.bruta));
  const porUnidad = new Map(); // clave de unidad → categoría bruta → grupo
  for (const g of orden) {
    if (!porUnidad.has(g.clave)) porUnidad.set(g.clave, new Map());
    porUnidad.get(g.clave).set(g.catBruta, g);
  }
  const unidades = [...totales.values()].sort((a, b) => colador.compare(a.clave, b.clave));

  return variables.map((v) => {
    const propias = v.medida === 'registros' ? [] : componentesDe(v).filter((c) => v.columnas[c]);
    const etiquetas = { ...ETIQUETAS_BASE, ...Object.fromEntries((v.desglose ?? []).map((d) => [d.clave, d.etiqueta])) };
    const { desglose, celdas } = columnasEnCruce(categorias, propias, etiquetas);
    const comps = componentesDe({ desglose });
    const valor = valorDe(v);
    // Columna «total» de la fila: la de la variable sobre todos los registros de la unidad. Si la
    // fuente no publica un total pero la variable solo trae una columna, esa columna hace de total.
    const compTotal = v.medida === 'registros' || v.columnas.total ? 'total' : (propias.length === 1 ? propias[0] : null);
    return {
      variableId: v.id,
      desglose,
      filas: unidades.map((t) => {
        const suyas = porUnidad.get(t.clave);
        const fila = {
          clave: t.clave,
          unidad: t.unidad,
          categoria: '',
          ...Object.fromEntries(comps.map((c) => [c, null])),
        };
        fila.total = compTotal ? valor(t, compTotal) : null;
        for (const c of celdas) fila[c.clave] = valor(suyas?.get(c.bruta), c.comp);
        return fila;
      }),
    };
  });
}
