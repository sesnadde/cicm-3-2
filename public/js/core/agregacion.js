// Agregación de una tabla INEGI por unidad: entidad federativa (CNGE), institución (CNGF)
// o total federal, con desagregación opcional por una columna de catálogo.
import { normalizarClave } from './inegi.js';
import { claveComponente, columnasEnCruce, COMPONENTES, componentesDe, ETIQUETAS_BASE, MAX_COLUMNAS } from './columnas.js';

// El vocabulario de columnas vive en columnas.js (lo comparte el servidor); se reexporta aquí
// para que los módulos que agregan y exportan tengan un solo sitio de donde importar.
export { columnasEnCruce, COMPONENTES, componentesDe, ETIQUETAS_BASE } from './columnas.js';

/**
 * Nombre que identifica a una serie fuera de su tabla: la pregunta y, después, la variable.
 * En la matriz y en la casilla de selección cada uno va en su sitio (la pregunta encabeza el
 * grupo), pero donde una serie aparece sola —el encabezado de una columna de la tabla ancha, la
 * definición de una letra de la fórmula, el título del mapa— el nombre corto no bastaría.
 */
export const nombreCompleto = (s) => [s?.pregunta, s?.nombre].filter(Boolean).join(' – ');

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
 * Renglones [{ nombre, celda }] de mayor a menor por su cifra, para la tabla y la gráfica de
 * barras por entidad: lo que se compara se lee de corrido, sin buscar el valor más alto.
 * Los que no traen cifra (un código del INEGI o nada) van al final, en orden alfabético: no
 * tienen lugar en una escala, pero tampoco desaparecen.
 */
export const ordenarDescendente = (renglones) => [...renglones].sort((a, b) => {
  const x = a.celda?.v;
  const y = b.celda?.v;
  if (x == null && y == null) return colador.compare(a.nombre, b.nombre);
  if (x == null) return 1;
  if (y == null) return -1;
  return y - x;
});

/**
 * Serie de una variable de respuesta cerrada: una columna por respuesta y, en cada celda, cuántos
 * registros (instituciones) la contestaron. «total» son todos los registros de la unidad, que es
 * el denominador natural de un indicador (A.si / A.total * 100).
 *
 * Solo salen las respuestas que el catálogo prevé Y alguien contestó: un catálogo trae opciones
 * que ninguna institución eligió ("No aplica", "Información no disponible"), y una tabla con
 * ocho columnas en cero no se lee. Lo que aparece en los datos sin estar en el catálogo (o sin
 * respuesta) se conserva al final: ningún registro se pierde de vista.
 */
function serieCategorica(variable, grupos, catalogo) {
  const observadas = new Map(); // código normalizado → cuántos registros en toda la tabla
  for (const g of grupos) {
    for (const [codigo, n] of g.conteos.get(variable.columna)) observadas.set(codigo, (observadas.get(codigo) ?? 0) + n);
  }
  const declaradas = (variable.desglose ?? []).map((d) => ({ ...d, codigo: normalizarClave(d.codigo) }));
  const usadas = new Set(declaradas.map((d) => d.clave));
  const sueltas = [...observadas.keys()]
    .filter((codigo) => !declaradas.some((d) => d.codigo === codigo))
    .sort(colador.compare)
    .map((codigo) => {
      const etiqueta = catalogo?.[codigo] || (codigo === '' ? 'Sin respuesta' : `Código ${codigo}`);
      return { clave: claveComponente(etiqueta, usadas), etiqueta, codigo };
    });
  // Sin ningún registro (tabla vacía) la serie conserva las respuestas del catálogo: una serie
  // sin columnas no se podría guardar ni graficar.
  const vistas = [...declaradas.filter((d) => observadas.has(d.codigo)), ...sueltas];
  const columnas = vistas.length ? vistas : declaradas;
  if (columnas.length > MAX_COLUMNAS) {
    throw new Error(`«${nombreCompleto(variable)}» tiene ${columnas.length} respuestas distintas (el máximo es ${MAX_COLUMNAS}).`);
  }
  return {
    variableId: variable.id,
    desglose: columnas.map(({ clave, etiqueta }) => ({ clave, etiqueta })),
    filas: grupos.map((g) => {
      const cuenta = g.conteos.get(variable.columna);
      return {
        clave: g.clave,
        unidad: g.unidad,
        categoria: g.categoria,
        total: { v: g.registros, c: null, p: false },
        ...Object.fromEntries(columnas.map((c) => [c.clave, { v: cuenta.get(c.codigo) ?? 0, c: null, p: false }])),
      };
    }),
  };
}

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
  // Las preguntas de respuesta cerrada no se suman: se cuenta cuántos registros dio cada código.
  const categoricas = [...new Set(variables.filter((v) => v.medida === 'categoria').map((v) => v.columna))]
    .map((c) => [c, indice(c)]);
  const nuevoGrupo = (clave, unidad, categoria, catBruta) => ({
    clave, unidad, categoria, catBruta, registros: 0,
    acum: new Map(columnas.map(([c]) => [c, new Acumulador()])),
    conteos: new Map(categoricas.map(([c]) => [c, new Map()])),
  });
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
      for (const [c, i] of categoricas) {
        const codigo = normalizarClave(f[i]); // «01» y «1» son la misma respuesta
        const cuenta = d.conteos.get(c);
        cuenta.set(codigo, (cuenta.get(codigo) ?? 0) + 1);
      }
    }
  }

  const orden = [...grupos.values()].sort((a, b) => colador.compare(a.clave, b.clave) || colador.compare(a.catBruta, b.catBruta));
  /** Celda de una variable en un grupo; null = la fuente no tiene esa columna. */
  const valorDe = (v) => (g, comp) => {
    if (!g) return null;
    if (v.medida === 'registros') return { v: g.registros, c: null, p: false };
    return v.columnas[comp] ? g.acum.get(v.columnas[comp]).celda() : null;
  };

  // Una variable de respuesta cerrada ya trae sus propias columnas (las respuestas), así que
  // nunca entra en el cruce: la dimensión, si la hay, le abre filas.
  const categorica = (v) => serieCategorica(v, orden, catalogos[v.columna]);

  if (!enColumnas) {
    return variables.map((v) => {
      if (v.medida === 'categoria') return categorica(v);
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
    if (v.medida === 'categoria') return categorica(v);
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
