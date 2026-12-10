// Lectura y agregación de los paquetes de MICRODATOS de las encuestas del INEGI
// (ENCIG, y cualquier otra con la misma estructura). Se diferencian de los censos de gobierno
// en casi todo, y por eso tienen su propio módulo; los patrones están en docs/analisis-inegi.md.
//
//   ZIP
//   ├── 0_indice_tablas_<encuesta>_<año>.csv        índice de secciones (opcional)
//   └── <carpeta de sección>/
//       ├── conjunto_de_datos/<carpeta>.csv         MICRODATOS: una fila por persona/vivienda/trámite
//       ├── diccionario_de_datos/diccionario_de_datos_<carpeta>.csv
//       ├── catalogos/<columna>.csv                 etiquetas de cada código
//       └── metadatos/metadatos_<encuesta>_<año>.txt
//
// Como los datos son respuestas individuales y no conteos ya sumados, cada columna de pregunta
// se ofrece como una "tabla" cuyas variables son sus categorías de respuesta, estimadas con el
// factor de expansión de la encuesta (FAC_P18, FAC_TRA o FAC_VIV).
import { parseCsv } from './csv.js';
import { ErrorPaquete, comoObjetos, leerMetadatos, normalizarClave } from './inegi.js';
import { claveComponente, columnasEnCruce, componentesDe, ETIQUETAS_BASE, MAX_COLUMNAS } from './columnas.js';
import { recortar, resumirEtiquetas } from './texto.js';
import { etiquetaTotal } from './agregacion.js';

const RE_DATOS = /^(.*?)([^/]+)\/conjunto_de_datos\/([^/]+)\.csv$/i;
/** Factores de expansión, en orden de preferencia (la ENCIG es una encuesta de personas). */
const FACTORES = ['FAC_P18', 'FAC_TRA', 'FAC_VIV'];
/** Columnas de control del diseño muestral e identificadores: ni variables ni desagregaciones. */
const CONTROL = /^(ID_|CVEGEO|CVE_ENT|CVE_MUN|NOM_|UPM|UPM_DIS|EST_DIS|V_SEL|R_ELE|R_DEF|R_INF|N_REN|PRO_VIV|FECHA_CAPT|NOMBRE|FAC_|NAC_DIA|NAC_MES|CODIGO$)/i;
/** Columnas que describen el registro, no una pregunta: sirven para desagregar, no como variable. */
const SOLO_DIMENSION = /^(CVE_AREAM|EST|N_TRA|NT_TIPO|TT_TIPO)$/i;
const MAX_CATEGORIAS_NUMERICAS = 40; // tramos de una columna numérica usable como desagregación

const PREFERENCIA = new Map(FACTORES.map((f, i) => [f, i]));
const colador = new Intl.Collator('es', { numeric: true });
const redondear = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

/** Subpaquetes (secciones) que hay dentro del ZIP, con sus rutas de datos y diccionario. */
export function subpaquetes(rutas) {
  const porMinusculas = new Map(rutas.map((r) => [r.toLowerCase(), r]));
  const real = (ruta) => porMinusculas.get(ruta.toLowerCase());
  const encontrados = [];
  for (const ruta of rutas) {
    const m = ruta.match(RE_DATOS);
    if (!m) continue;
    const [, antes, carpeta, base] = m;
    if (/^0_indice/i.test(base)) continue;
    const raiz = `${antes}${carpeta}/`;
    // El archivo de datos se llama "conjunto_de_datos_<X>.csv" y su diccionario
    // "diccionario_de_datos_<X>.csv"; si el nombre no sigue el patrón, vale el único CSV
    // que haya en la carpeta de diccionarios.
    const enDiccionarios = rutas.filter((r) => r.toLowerCase().startsWith(`${raiz}diccionario_de_datos/`.toLowerCase()) && r.toLowerCase().endsWith('.csv'));
    const rutaDicc = real(`${raiz}diccionario_de_datos/diccionario_de_datos_${base.replace(/^conjunto_de_datos_/i, '')}.csv`)
      ?? real(`${raiz}diccionario_de_datos/diccionario_de_datos_${base}.csv`)
      ?? (enDiccionarios.length === 1 ? enDiccionarios[0] : null);
    if (!rutaDicc) continue;
    encontrados.push({ carpeta, base, raiz, rutaDatos: ruta, rutaDicc });
  }
  return encontrados;
}

// ---------------------------------------------------------------------------
// Diccionario: una fila por valor válido (NOMBRE_CAMPO, NEMONICO, TIPO, LONGITUD, RANGO_CLAVES)
// ---------------------------------------------------------------------------
// Un código siempre lleva algún dígito ("1", "01", "23A"); "DDMMAAAA" es una plantilla de fecha.
const esCodigo = (s) => /^(?=.*\d)[0-9A-Za-zÑñ]{1,8}$/.test(s);
const esNueves = (s) => /^9+$/.test(s);
const RE_RANGO = /^(\d+)\s*(?:…|\.{2,}|-|a)\s*(\d+)$/;

/**
 * Interpreta los valores válidos de una columna. Devuelve:
 *   { clase: 'categoria', codigos: ['1','2'…] }         respuestas con catálogo
 *   { clase: 'numero', min, max, centinelas: ['99'] }    cantidades, con códigos de no respuesta
 *   { clase: 'texto' }                                   texto libre, fechas, identificadores
 */
export function interpretarRangos(rangos) {
  const codigos = [];
  let min = null;
  let max = null;
  let hayRango = false;
  for (const bruto of rangos) {
    const celda = String(bruto ?? '').trim();
    if (!celda) continue;
    const partes = celda.split(',').map((s) => s.trim()).filter(Boolean);
    // "0000001, …, 9999999": los puntos suspensivos sueltos unen el primero y el último valor.
    if (partes.some((p) => /^(…|\.{2,})$/.test(p))) {
      const numeros = partes.filter((p) => /^\d+$/.test(p)).map(Number);
      if (numeros.length < 2) return { clase: 'texto' };
      hayRango = true;
      min = Math.min(min ?? numeros[0], ...numeros);
      max = Math.max(max ?? numeros[0], ...numeros);
      continue;
    }
    for (const parte of partes) {
      const r = RE_RANGO.exec(parte);
      if (r) {
        hayRango = true;
        min = Math.min(min ?? Number(r[1]), Number(r[1]));
        max = Math.max(max ?? Number(r[2]), Number(r[2]));
      } else if (esCodigo(parte)) {
        codigos.push(parte);
      } else {
        return { clase: 'texto' }; // "Mínimo 6 caracteres", "DDMMAAAA"…
      }
    }
  }
  if (!hayRango) return codigos.length ? { clase: 'categoria', codigos: [...new Set(codigos)] } : { clase: 'texto' };
  // Junto a un rango, los códigos "99", "999"… son no respuesta; el resto amplía el rango.
  const centinelas = [];
  for (const c of new Set(codigos)) {
    const x = Number(c);
    if (!Number.isFinite(x)) return { clase: 'texto' };
    if (esNueves(c) && x > max) centinelas.push(c);
    else { min = Math.min(min, x); max = Math.max(max, x); }
  }
  return { clase: 'numero', min, max, centinelas };
}

/** Columnas del diccionario, en orden, agrupando las filas repetidas de cada columna. */
function leerDiccionario(texto, clave) {
  const filas = comoObjetos(parseCsv(texto));
  if (!filas.length || filas[0].NEMONICO === undefined || filas[0].NOMBRE_CAMPO === undefined) {
    throw new ErrorPaquete(`El diccionario de ${clave} no tiene el formato de microdatos (NOMBRE_CAMPO, NEMONICO, TIPO, LONGITUD, RANGO_CLAVES).`);
  }
  const columnas = new Map();
  for (const f of filas) {
    const nombre = (f.NEMONICO ?? '').trim().toUpperCase();
    if (!nombre) continue;
    if (!columnas.has(nombre)) columnas.set(nombre, { columna: nombre, titulo: (f.NOMBRE_CAMPO ?? '').trim(), tipo: (f.TIPO ?? '').trim(), rangos: [] });
    columnas.get(nombre).rangos.push(f.RANGO_CLAVES ?? '');
  }
  for (const c of columnas.values()) Object.assign(c, interpretarRangos(c.rangos));
  return [...columnas.values()];
}

/**
 * Catálogo de una columna: código → etiqueta. Los catálogos de la ENCIG repiten en bloque los
 * valores de otras columnas de la sección (p. ej. p11_1_01.csv trae 25 veces la misma lista),
 * así que se lee hasta el primer código repetido: ahí termina el bloque de esta columna.
 */
export function leerCatalogoMicro(filas) {
  const mapa = {};
  for (const f of filas.slice(1)) {
    const clave = normalizarClave(f[0]);
    if (clave === '') continue;
    if (Object.hasOwn(mapa, clave)) break;
    mapa[clave] = (f.at(-1) ?? '').trim();
  }
  return mapa;
}

// ---------------------------------------------------------------------------
// Estructura del paquete
// ---------------------------------------------------------------------------
/** "conjunto_de_datos_encig2025_01_sec_11" → { censo: 'encig', anio: 2025, seccion: '01_sec_11' } */
function identificar(carpeta) {
  const m = /([a-z]+)(\d{4})/i.exec(carpeta);
  const seccion = (m ? carpeta.slice(m.index + m[0].length) : carpeta).replace(/^[_-]+/, '') || carpeta;
  return { censo: m?.[1].toLowerCase() ?? null, anio: m ? Number(m[2]) : null, seccion };
}

/**
 * Lee el índice de secciones del ZIP: la primera línea es el título de la encuesta y después
 * viene una tabla "Nombre de archivo", "Título de Tablas".
 */
function leerIndice(texto) {
  const filas = parseCsv(texto ?? '');
  const titulo = filas[0]?.length && filas[0][0].trim() && !filas[0][1]?.trim() ? filas[0][0].trim() : null;
  const descripciones = {};
  for (const f of filas.slice(1)) {
    const nombre = (f[0] ?? '').trim();
    const desc = (f[1] ?? '').trim();
    if (nombre && desc) descripciones[nombre.toLowerCase()] = desc;
  }
  return { titulo, descripciones };
}

/** Lista corta de las columnas, para la casilla de selección: "Sí · No · No sabe". */
const resumirDesglose = (desglose) => resumirEtiquetas(desglose.map((d) => d.etiqueta), 150);

/**
 * Variables de una columna analizable. Las respuestas de la pregunta NO son variables sueltas:
 * son las columnas de una sola variable (su desglose), igual que hombres y mujeres en los censos.
 * Las cantidades sí son variables distintas: sumar pesos y promediar calificaciones no son la
 * misma medida ni comparten unidad.
 */
function construirVariables(clave, titulo, columna, catalogo) {
  const variables = [];
  const usadasEtiqueta = new Set();
  const usadasClave = new Set();
  const etiquetar = (codigo, porDefecto) => {
    let etiqueta = catalogo?.[normalizarClave(codigo)] || porDefecto;
    if (usadasEtiqueta.has(etiqueta)) etiqueta = `${etiqueta} (${codigo})`; // catálogos con etiquetas repetidas
    usadasEtiqueta.add(etiqueta);
    return etiqueta;
  };
  const categoria = (codigo, porDefecto) => {
    const etiqueta = etiquetar(codigo, porDefecto);
    return { clave: claveComponente(etiqueta, usadasClave), etiqueta, medida: 'categoria', codigo };
  };
  // En los microdatos la tabla ES la pregunta y la variable es lo que se mide de ella (su
  // distribución de respuestas, la suma, el promedio…): el nombre no la repite, la lleva aparte.
  const añadir = (sufijo, etiqueta, nombre, extra) =>
    variables.push({ id: `${clave}:${sufijo}`, tabla: clave, etiqueta, pregunta: titulo, nombre, columna: columna.columna, ...extra });

  if (columna.clase === 'categoria') {
    const desglose = columna.codigos.map((codigo) => categoria(codigo, `Código ${codigo}`));
    añadir('#desglose', `Respuestas: ${resumirDesglose(desglose)}`, 'Respuestas', { medida: 'desglose', desglose });
  } else {
    const rango = { min: columna.min, max: columna.max };
    añadir('#suma', 'Suma', 'Suma', { medida: 'suma', ...rango });
    añadir('#promedio', 'Promedio', 'Promedio', { medida: 'promedio', ...rango });
    // Casos con valor válido y no respuesta cuentan personas: son columnas de una misma variable.
    // Sin códigos de no respuesta no hay nada que desglosar: basta una columna de casos válidos.
    const valido = { clave: claveComponente('Con valor válido', usadasClave), etiqueta: 'Con valor válido', medida: 'respuestas', ...rango };
    if (columna.centinelas.length) {
      const desglose = [valido, ...columna.centinelas.map((codigo) => categoria(codigo, `No sabe / no responde (${codigo})`))];
      añadir('#desglose', `Respuestas: ${resumirDesglose(desglose)}`, 'Respuestas', { medida: 'desglose', desglose });
    } else {
      añadir('#respuestas', 'Casos con respuesta válida', 'Casos con respuesta válida', { medida: 'respuestas', ...rango });
    }
  }
  añadir('#registros', 'Número de registros (muestra)', 'Número de registros (muestra)', { medida: 'registros' });
  return variables;
}

/**
 * Columnas numéricas que en realidad son claves (P7_1 "Entidad donde se realizó el trámite",
 * P7_2 "Municipio…"): sumarlas o promediarlas no significaría nada. El diccionario no las
 * distingue, pero su catálogo describe el rango como "Clave de la Entidad".
 */
const esClave = (c, catalogo) => c.clase === 'numero'
  && c.rangos.some((r) => /^clave\b/i.test(catalogo?.[normalizarClave(String(r).trim())] ?? ''));

/** Una pregunta con respuestas: al menos dos categorías, y no tantas como para ser un identificador. */
const categoriaUsable = (c) => c.clase === 'categoria' && c.codigos.length >= 2 && c.codigos.length <= MAX_COLUMNAS;

const analizable = (c, catalogo) => !CONTROL.test(c.columna) && !SOLO_DIMENSION.test(c.columna) && !esClave(c, catalogo)
  && (categoriaUsable(c) || (c.clase === 'numero' && c.max > c.min));

const desagregable = (c) => !CONTROL.test(c.columna)
  && (categoriaUsable(c) || (c.clase === 'numero' && c.max - c.min + 1 <= MAX_CATEGORIAS_NUMERICAS));

/**
 * Lee la estructura de un paquete de microdatos (no los datos).
 * @param {string[]} rutas  rutas dentro del ZIP
 * @param {(rutas:string[]) => Record<string,string>} leerVarias  devuelve el texto de varias rutas
 */
export function leerEstructuraMicrodatos(rutas, leerVarias, subs = subpaquetes(rutas)) {
  if (!subs.length) throw new ErrorPaquete('El ZIP no tiene carpetas de microdatos del INEGI.');

  const rutaIndice = rutas.find((r) => /(^|\/)0_indice[^/]*\.csv$/i.test(r) && !/\/conjunto_de_datos\//i.test(r));
  for (const s of subs) {
    s.rutasCatalogos = rutas.filter((r) => r.toLowerCase().startsWith(`${s.raiz}catalogos/`.toLowerCase()) && r.toLowerCase().endsWith('.csv'));
    s.rutaMeta = rutas.find((r) => r.toLowerCase().startsWith(`${s.raiz}metadatos/`.toLowerCase()) && r.toLowerCase().endsWith('.txt'));
  }
  const necesarias = [
    ...(rutaIndice ? [rutaIndice] : []),
    ...subs.flatMap((s) => [s.rutaDicc, ...s.rutasCatalogos, ...(s.rutaMeta ? [s.rutaMeta] : [])]),
  ];
  const textos = leerVarias([...new Set(necesarias)]);

  const indice = leerIndice(rutaIndice && textos[rutaIndice]);
  const meta = leerMetadatos(subs.map((s) => s.rutaMeta && textos[s.rutaMeta]).find(Boolean));
  const { censo, anio } = identificar(subs.find((s) => identificar(s.carpeta).censo)?.carpeta ?? subs[0].carpeta);

  const advertencias = [];
  const catalogos = {}; // mezcla de todas las secciones; solo se usa dentro del worker
  const tablas = [];
  const titulosUsados = new Set();

  for (const s of subs) {
    const { seccion } = identificar(s.carpeta);
    const columnas = leerDiccionario(textos[s.rutaDicc], seccion);
    const porNombre = new Map(columnas.map((c) => [c.columna, c]));

    const catalogosSeccion = {};
    for (const ruta of s.rutasCatalogos) {
      const nombre = ruta.split('/').pop().replace(/\.csv$/i, '').toUpperCase();
      const mapa = leerCatalogoMicro(parseCsv(textos[ruta]));
      catalogosSeccion[nombre] = mapa;
      catalogos[nombre.toLowerCase()] ??= mapa;
    }

    const factor = FACTORES.filter((f) => porNombre.has(f)).sort((a, b) => PREFERENCIA.get(a) - PREFERENCIA.get(b))[0] ?? null;
    if (!factor) advertencias.push(`La sección ${seccion} no trae factor de expansión; sus variables se cuentan sin ponderar.`);
    const unidad = porNombre.has('CVE_ENT') ? { tipo: 'estado', columna: 'CVE_ENT' } : { tipo: 'nacional', columna: null };
    if (unidad.tipo !== 'estado') advertencias.push(`La sección ${seccion} no trae CVE_ENT; sus variables solo se calculan a nivel nacional.`);

    // Las dimensiones no llevan sus etiquetas: viven en micro.catalogos, que no sale del worker.
    const dimensiones = columnas.filter(desagregable).filter((c) => c.columna !== unidad.columna)
      .map((c) => ({ columna: c.columna, etiqueta: recortar(c.titulo || c.columna, 120) }));
    const columnasAnalizables = columnas.filter((c) => analizable(c, catalogosSeccion[c.columna]));
    if (!columnasAnalizables.length) {
      advertencias.push(`La sección ${seccion} no tiene columnas con respuestas analizables; se omitió.`);
      continue;
    }

    const descripcion = indice.descripciones[s.base.toLowerCase()] ?? indice.descripciones[s.carpeta.toLowerCase()] ?? '';
    for (const c of columnasAnalizables) {
      const clave = `${seccion}.${c.columna}`;
      // Dos preguntas pueden compartir el texto del diccionario: el nombre lleva la columna
      // para que las variables del paquete no se repitan.
      let titulo = c.titulo || c.columna;
      if (titulosUsados.has(titulo)) titulo = `${titulo} (${c.columna})`;
      if (titulosUsados.has(titulo)) titulo = `${titulo} (${seccion})`;
      titulosUsados.add(titulo);
      tablas.push({
        clave,
        titulo,
        contenido: recortar([`${titulo} (columna ${c.columna})`, descripcion].filter(Boolean).join('. '), 600),
        periodo: anio ? String(anio) : null,
        nivel: unidad.tipo === 'estado' ? 'Estatal' : 'Federal',
        unidad,
        factor,
        // La nota metodológica la redacta quien conoce el formato: las cifras de una encuesta son
        // estimaciones de población, no el número de personas entrevistadas.
        nota: factor ? `Estimación con el factor de expansión ${factor}.` : '',
        dimensiones: dimensiones.filter((d) => d.columna !== c.columna),
        variables: construirVariables(clave, titulo, c, catalogosSeccion[c.columna]),
        rutaDatos: s.rutaDatos,
        // Lo que la agregación necesita y el worker no manda al hilo principal.
        micro: { seccion, catalogos: catalogosSeccion },
      });
    }
  }
  if (!tablas.length) throw new ErrorPaquete('El paquete no contiene preguntas utilizables.');

  const nombreCenso = censo ? censo.toUpperCase() : 'Microdatos';
  return {
    censo: nombreCenso,
    anio,
    titulo: meta.titulo ?? indice.titulo ?? `${nombreCenso}${anio ? ` ${anio}` : ''}`,
    identificador: meta.identificador,
    tipo: 'microdatos',
    unidadDeAnalisis: 'Pregunta', // en una encuesta cada tabla del portal es una pregunta
    tablas,
    catalogos,
    advertencias,
  };
}

// ---------------------------------------------------------------------------
// Agregación: una sola pasada por el archivo de microdatos
// ---------------------------------------------------------------------------
const nuevoGrupo = (clave, unidad, categoria, catBruta, n, conPeso) => ({
  clave, unidad, categoria, catBruta, registros: 0, suma: new Float64Array(n),
  // Solo los promedios necesitan acumular aparte el peso del factor de expansión.
  peso: conPeso ? new Float64Array(n) : null,
});

function celda(grupo, v, j) {
  if (v.medida === 'registros') return { v: grupo.registros, c: null, p: false };
  if (v.medida === 'promedio') {
    return grupo.peso[j] > 0 ? { v: redondear(grupo.suma[j] / grupo.peso[j], 4), c: null, p: false } : { v: null, c: 'NA', p: false };
  }
  return { v: grupo.suma[j], c: null, p: false };
}

/**
 * Columnas que produce una variable. Las de desglose dan la columna «total» (todas las
 * respuestas de la pregunta) y una por cada respuesta; las demás, una sola columna.
 */
function columnasDeVariable(v) {
  if (v.medida !== 'desglose') {
    return [{ clave: 'total', medida: v.medida, codigo: v.codigo ?? null, min: v.min ?? null, max: v.max ?? null }];
  }
  return [
    { clave: 'total', medida: 'respuestas', codigo: null, min: null, max: null },
    ...v.desglose.map((d) => ({ clave: d.clave, medida: d.medida, codigo: d.codigo ?? null, min: d.min ?? null, max: d.max ?? null })),
  ];
}

/**
 * Calcula varias peticiones sobre el MISMO archivo de microdatos recorriéndolo una sola vez.
 * @param peticiones [{ tabla, variables, desagregarPor }] ya resueltas (objetos, no claves)
 * @param recorrer   (alFila) => void  recorre el CSV; la primera fila es el encabezado
 * @returns una lista de series por petición: [{ variableId, filas, resumen }]
 */
export function agregarMicrodatos(peticiones, recorrer) {
  let planes = null;

  const preparar = (encabezado) => {
    const idx = new Map(encabezado.map((h, i) => [h.trim().toUpperCase(), i]));
    const planes = peticiones.map(({ tabla, variables, desagregarPor, desagregarEn = 'filas' }) => {
      const indice = (columna) => {
        const i = idx.get(String(columna).toUpperCase());
        if (i === undefined) throw new Error(`El archivo de microdatos de ${tabla.clave} no tiene la columna ${columna}.`);
        return i;
      };
      const dim = desagregarPor ? tabla.dimensiones.find((d) => d.columna === desagregarPor) : null;
      // Una variable ocupa tantas ranuras del acumulador como columnas tiene: una por respuesta
      // más el total, o una sola si es una medida simple (suma, promedio, registros).
      const vars = [];
      const porVariable = variables.map((v) => columnasDeVariable(v).map((col) => {
        vars.push({
          ...col,
          i: col.medida === 'registros' ? -1 : indice(v.columna),
          codigo: col.codigo == null ? null : normalizarClave(col.codigo),
        });
        return { clave: col.clave, j: vars.length - 1 };
      }));
      // Varias columnas de salida leen la MISMA columna del CSV: todas las respuestas de una
      // pregunta, y su total. Se agrupan por columna para leerla, recortarla y normalizarla una
      // sola vez por fila en vez de una vez por respuesta.
      const lectores = new Map();
      vars.forEach((v, j) => {
        if (v.i < 0) return; // número de registros: se cuenta aparte
        let lec = lectores.get(v.i);
        if (!lec) lectores.set(v.i, lec = { i: v.i, categorias: null, cuentaTodo: [], rangos: [] });
        if (v.medida === 'categoria') {
          lec.categorias ??= new Map();
          lec.categorias.set(v.codigo, [...(lec.categorias.get(v.codigo) ?? []), j]);
        } else if (v.min === null) lec.cuentaTodo.push(j); // cualquier respuesta cuenta
        else lec.rangos.push({ j, medida: v.medida, min: v.min, max: v.max });
      });
      const conPeso = vars.some((v) => v.medida === 'promedio');
      return {
        tabla,
        variables,
        vars,
        porVariable,
        lectores: [...lectores.values()],
        conPeso,
        iUnidad: tabla.unidad.columna ? indice(tabla.unidad.columna) : -1,
        iFactor: tabla.factor ? indice(tabla.factor) : -1,
        iDim: dim ? indice(dim.columna) : -1,
        enColumnas: Boolean(dim) && desagregarEn === 'columnas',
        mapaDim: dim ? (tabla.micro.catalogos[dim.columna] ?? {}) : null,
        catalogoUnidad: tabla.micro.catalogos[tabla.unidad.columna] ?? {},
        grupos: new Map(),
        total: nuevoGrupo('TOTAL', etiquetaTotal(tabla.nivel), '', '', vars.length, conPeso),
      };
    });
    // Todas las peticiones de esta llamada salen del mismo archivo, así que comparten la columna
    // de unidad y la del factor: se leen una vez por fila, no una por petición.
    const [base] = planes;
    if (planes.some((pl) => pl.iUnidad !== base.iUnidad || pl.iFactor !== base.iFactor)) {
      throw new Error('Las peticiones de un mismo archivo de microdatos deben compartir unidad y factor de expansión.');
    }
    return planes;
  };

  /** Suma una fila a la vez en el grupo de la unidad y en el total agregado. */
  const acumular = (grupos, lectores, fila, peso) => {
    for (const g of grupos) g.registros++;
    for (const lec of lectores) {
      const bruto = (fila[lec.i] ?? '').trim();
      if (!bruto) continue;
      if (lec.categorias) {
        const ranuras = lec.categorias.get(normalizarClave(bruto));
        if (ranuras) for (const j of ranuras) for (const g of grupos) g.suma[j] += peso;
      }
      for (const j of lec.cuentaTodo) for (const g of grupos) g.suma[j] += peso;
      if (!lec.rangos.length) continue;
      const x = Number(bruto);
      if (!Number.isFinite(x)) continue;
      for (const r of lec.rangos) {
        if (x < r.min || x > r.max) continue;
        if (r.medida === 'respuestas') { for (const g of grupos) g.suma[r.j] += peso; continue; }
        // El promedio necesita además el peso acumulado; la suma, no.
        if (r.medida === 'promedio') { for (const g of grupos) { g.suma[r.j] += peso * x; g.peso[r.j] += peso; } continue; }
        for (const g of grupos) g.suma[r.j] += peso * x;
      }
    }
  };

  const par = [null, null]; // se reutiliza en cada fila: grupo de la unidad y total agregado
  recorrer((fila) => {
    if (!planes) { planes = preparar(fila); return; }
    const [base] = planes;
    const bruta = base.iUnidad >= 0 ? (fila[base.iUnidad] ?? '').trim() : '';
    const clave = base.iUnidad >= 0 ? bruta.padStart(2, '0') : 'FED';
    const factor = base.iFactor >= 0 ? Number(fila[base.iFactor]) : 1;
    const peso = Number.isFinite(factor) ? factor : 0;
    for (const pl of planes) {
      const catBruta = pl.iDim >= 0 ? (fila[pl.iDim] ?? '').trim() : '';
      const llave = pl.iDim >= 0 ? `${clave}\u0000${catBruta}` : clave;
      let g = pl.grupos.get(llave);
      if (!g) {
        const unidad = pl.iUnidad >= 0 ? (pl.catalogoUnidad[normalizarClave(bruta)] ?? bruta) : etiquetaTotal(pl.tabla.nivel);
        const categoria = pl.iDim >= 0 ? (pl.mapaDim[normalizarClave(catBruta)] ?? catBruta) : '';
        g = nuevoGrupo(clave, unidad, categoria, catBruta, pl.vars.length, pl.conPeso);
        pl.grupos.set(llave, g);
      }
      par[0] = g;
      par[1] = pl.total;
      acumular(par, pl.lectores, fila, peso);
    }
  });
  if (!planes) throw new ErrorPaquete('El archivo de microdatos está vacío.');

  return planes.map((pl) => {
    const orden = [...pl.grupos.values()].sort((a, b) => colador.compare(a.clave, b.clave) || colador.compare(a.catBruta, b.catBruta));
    const valores = (grupo, columnas) => Object.fromEntries(columnas.map(({ clave, j }) => [clave, celda(grupo, pl.vars[j], j)]));
    if (!pl.enColumnas) {
      return pl.variables.map((v, iv) => ({
        variableId: v.id,
        // Las respuestas de la pregunta viajan con la serie: son sus columnas.
        desglose: v.desglose ? v.desglose.map((d) => ({ clave: d.clave, etiqueta: d.etiqueta })) : null,
        filas: orden.map((g) => ({
          clave: g.clave,
          unidad: g.unidad,
          categoria: g.categoria,
          ...valores(g, pl.porVariable[iv]),
        })),
        // El total agregado se calcula sobre todos los registros: un promedio no se puede
        // obtener sumando los promedios de cada entidad.
        resumen: valores(pl.total, pl.porVariable[iv]),
      }));
    }

    // Desagregación en columnas: una fila por unidad y una columna por categoría. Juntar los
    // grupos de una misma unidad es exacto incluso para los promedios, porque cada grupo guarda
    // aparte el peso del factor de expansión.
    const juntar = (grupos, clave, unidad) => {
      const g = nuevoGrupo(clave, unidad, '', '', pl.vars.length, pl.conPeso);
      for (const x of grupos) {
        g.registros += x.registros;
        for (let j = 0; j < pl.vars.length; j++) {
          g.suma[j] += x.suma[j];
          if (g.peso) g.peso[j] += x.peso[j];
        }
      }
      return g;
    };
    const categorias = [...new Map(orden.map((g) => [g.catBruta, { bruta: g.catBruta, etiqueta: g.categoria || 'Sin dato' }])).values()]
      .sort((a, b) => colador.compare(a.bruta, b.bruta));
    const porUnidad = new Map(); // clave de unidad → categoría bruta → grupo
    for (const g of orden) {
      if (!porUnidad.has(g.clave)) porUnidad.set(g.clave, new Map());
      porUnidad.get(g.clave).set(g.catBruta, g);
    }
    const unidades = [...porUnidad].map(([clave, suyas]) => juntar([...suyas.values()], clave, [...suyas.values()][0].unidad));
    // El total agregado se pivota igual: una columna por categoría, sobre todos los registros.
    const globales = new Map(categorias.map((c) => [c.bruta, juntar(orden.filter((g) => g.catBruta === c.bruta), 'TOTAL', '')]));

    return pl.variables.map((v, iv) => {
      const columnas = pl.porVariable[iv];
      const jDe = new Map(columnas.map((c) => [c.clave, c.j]));
      const etiquetas = { ...ETIQUETAS_BASE, ...Object.fromEntries((v.desglose ?? []).map((d) => [d.clave, d.etiqueta])) };
      const { desglose, celdas } = columnasEnCruce(categorias, columnas.map((c) => c.clave), etiquetas);
      const comps = componentesDe({ desglose });
      const valor = (g, comp) => {
        const j = jDe.get(comp);
        return g && j !== undefined ? celda(g, pl.vars[j], j) : null;
      };
      const fila = (base, porCategoria) => {
        const f = Object.fromEntries(comps.map((c) => [c, null]));
        f.total = valor(base, 'total');
        for (const c of celdas) f[c.clave] = valor(porCategoria.get(c.bruta), c.comp);
        return f;
      };
      return {
        variableId: v.id,
        desglose,
        filas: unidades.map((t) => ({ clave: t.clave, unidad: t.unidad, categoria: '', ...fila(t, porUnidad.get(t.clave)) })),
        resumen: fila(pl.total, globales),
      };
    });
  });
}
