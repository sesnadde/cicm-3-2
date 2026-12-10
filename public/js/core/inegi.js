// Lectura de la estructura de un paquete de datos abiertos del INEGI (censos de gobierno).
// Los patrones en que se basa están documentados en docs/analisis-inegi.md.
import { parseCsv } from './csv.js';
import { claveComponente, ETIQUETAS_BASE, MAX_COLUMNAS, SEXOS } from './columnas.js';
import { claveEntidad, ENTIDADES } from './entidades.js';
import { resumirEtiquetas } from './texto.js';

export class ErrorPaquete extends Error {}

const RE_INDICE = /(^|\/)conjunto_de_datos\/0_indice_([a-z]+)(\d{4})\.csv$/i;

/** ¿El ZIP es un paquete de censo con índice de tablas (y no microdatos de encuesta)? */
export const tieneIndiceClasico = (rutas) => rutas.some((r) => RE_INDICE.test(r));

const RE_SUFIJO = /_[a-z]+\d{4}\.csv$/i;
const ROLES = { Total: 'total', Subtotal: 'total', Hombres: 'hombres', Mujeres: 'mujeres' };
const RE_SIN_ESPECIFICAR = /^No (especificado|identificado)$/i;

/** Convierte filas CSV (con encabezado) en objetos. */
export function comoObjetos(filas) {
  const [enc = [], ...resto] = filas;
  const claves = enc.map((c) => c.trim());
  return resto.map((f) => Object.fromEntries(claves.map((c, i) => [c, (f[i] ?? '').trim()])));
}

/** Columnas con conteos (0-999999999999999) o marcas (1) admiten suma. */
const esMarca = (codigo) => /^1\s*,/.test(codigo);
const esSumable = (codigo) => codigo.startsWith('0-999999999999999') || esMarca(codigo);

/**
 * Quita el periodo: "Personal adscrito …, según sexo, al cierre del año 2024." → "Personal adscrito …, según sexo".
 * Se conserva "según …" porque distingue tablas con el mismo sujeto (m1s1p8 vs m1s1p9).
 * "al momento de la aplicación del cuestionario" también es el momento de referencia, no parte
 * del asunto: sin quitarlo, toda pregunta de existencia arrastra cuarenta caracteres iguales.
 */
export function tituloCorto(contenido) {
  const corte = contenido.search(/,\s+(al cierre|al momento|durante)\b/i);
  return (corte > 0 ? contenido.slice(0, corte) : contenido).replace(/\.\s*$/, '').trim();
}

/** Etiqueta de un grupo: se quita el "Total" final, porque "X - Total - Hombres" pertenece a X. */
function claveGrupo(partes) {
  const base = [...partes];
  while (base.at(-1) === 'Total') base.pop();
  return base.join(' - ');
}

/**
 * Agrupa las columnas sumables de una tabla por lo que miden, a partir de la DESCRIPCION del
 * diccionario ("X - Hombres", "X - Subtotal", "Total - Mujeres"…). Cada grupo guarda la columna
 * de cada sexo; el resto de la etiqueta es lo que distingue a unos grupos de otros.
 */
function agrupar(columnas) {
  const grupos = new Map();
  for (const c of columnas.filter((x) => esSumable(x.codigo))) {
    const partes = c.descripcion.split(' - ').map((s) => s.trim());
    // En las marcas (0/1) "Mujeres" es una categoría (p. ej. "Grupo vulnerable - Mujeres"), no un sexo.
    const rolFinal = esMarca(c.codigo) ? undefined : ROLES[partes.at(-1)];
    const rol = rolFinal ?? 'total';
    let clave = claveGrupo(rolFinal ? partes.slice(0, -1) : partes);
    if (grupos.get(clave)?.columnas[rol]) clave = `${c.descripcion} (${c.columna})`; // colisión: variable propia
    const g = grupos.get(clave) ?? { clave, columnas: {}, marca: false, orden: grupos.size, hijos: [], padre: null };
    g.columnas[rol] = c.columna;
    g.marca ||= esMarca(c.codigo);
    grupos.set(clave, g);
  }
  // "X - No especificado" es el tercer sexo de X (saisexnt), no otra categoría, cuando no trae
  // columnas propias y X sí distingue hombres y mujeres.
  for (const [clave, g] of [...grupos]) {
    const partes = clave.split(' - ');
    if (partes.length < 2 || !RE_SIN_ESPECIFICAR.test(partes.at(-1))) continue;
    if (g.marca || !g.columnas.total || Object.keys(g.columnas).length > 1) continue;
    const padre = grupos.get(claveGrupo(partes.slice(0, -1)));
    if (!padre || padre.marca || padre.columnas.no_especificado) continue;
    if (!padre.columnas.hombres && !padre.columnas.mujeres) continue;
    padre.columnas.no_especificado = g.columnas.total;
    grupos.delete(clave);
  }
  return grupos;
}

/**
 * Cuelga cada grupo del grupo más específico cuya etiqueta lo prefija ("Auditorías aplicadas"
 * es el padre de "Auditorías aplicadas - Desempeño"). Las categorías de una tabla con total
 * ("Total || Amonestación pública || …") no llevan prefijo: cuelgan de ese total.
 */
function emparentar(grupos) {
  const nodos = [...grupos.values()];
  const raiz = grupos.get('') ?? null;
  for (const n of nodos) {
    if (!n.clave) continue;
    const partes = n.clave.split(' - ');
    for (let k = partes.length - 1; k >= 1 && !n.padre; k--) n.padre = grupos.get(partes.slice(0, k).join(' - ')) ?? null;
  }
  if (raiz) for (const n of nodos) if (n !== raiz && !n.padre && n.marca === raiz.marca) n.padre = raiz;
  for (const n of nodos) n.padre?.hijos.push(n);
  return nodos;
}

/**
 * Rubros sin un total que los encabece: las opciones de una misma pregunta, reconocibles por un
 * primer segmento común ("Grupo vulnerable - Mujeres", "Grupo vulnerable - Juventudes"…) o, si no
 * lo hay, porque todas son marcas de la tabla (una casilla por opción). Devuelve los grupos
 * inventados que las reúnen.
 */
function familiasSinTotal(nodos) {
  const sueltos = () => nodos.filter((n) => !n.padre && !n.hijos.length);
  const familias = [];
  const crear = (clave, hijos, etiquetaPropia = null) => {
    const f = { clave, etiquetaPropia, columnas: {}, marca: hijos.every((h) => h.marca), orden: hijos[0].orden, hijos, padre: null };
    for (const h of hijos) h.padre = f;
    familias.push(f);
  };

  const porPrefijo = new Map();
  for (const n of sueltos()) {
    const i = n.clave.indexOf(' - ');
    if (i < 0) continue;
    const prefijo = n.clave.slice(0, i);
    if (!porPrefijo.has(prefijo)) porPrefijo.set(prefijo, []);
    porPrefijo.get(prefijo).push(n);
  }
  for (const [prefijo, hijos] of porPrefijo) if (hijos.length >= 2) crear(prefijo, hijos);

  const marcas = sueltos().filter((n) => n.marca);
  if (marcas.length >= 2) crear('', marcas, 'Rubros marcados');
  return familias;
}

/** Primer segmento que comparten todas las columnas ("Medio de presentación - Presencial"…). */
function segmentoComun(etiquetas) {
  const primero = etiquetas[0]?.split(' - ')[0];
  const comun = primero && etiquetas.length > 1 && etiquetas.every((e) => e.startsWith(`${primero} - `));
  return comun ? primero : '';
}

/**
 * Una variable sin categorías: sus columnas son las clásicas (total, hombres, mujeres…).
 *
 * `pregunta` es el asunto de la tabla y `nombre` solo lo que distingue a esta variable dentro
 * de ella: juntarlos daba nombres de doscientos caracteres que repetían la pregunta en cada
 * fila de la matriz y en cada encabezado de las tablas descargadas.
 */
function variableSimple(nodo, tabla, titulo, sufijo = '') {
  const etiqueta = (nodo.clave || 'Total') + (nodo.marca ? ' (registros marcados)' : '') + sufijo;
  const primera = nodo.columnas.total ?? SEXOS.map((s) => nodo.columnas[s]).find(Boolean);
  return { id: `${tabla}:${primera}`, tabla, etiqueta, pregunta: titulo, nombre: etiqueta, medida: 'suma', columnas: nodo.columnas };
}

/**
 * Una variable por cada sexo que la tabla distingue, con las categorías en columnas: en vez de
 * ocho variables "Amonestación pública", "Amonestación privada"… queda una con esas columnas.
 * La columna "total" es la del propio grupo; si no la trae (rubros sin total), se suman las suyas.
 */
function variablesDeFamilia(nodo, tabla, titulo) {
  const hijos = [...nodo.hijos].sort((a, b) => a.orden - b.orden);
  const prefijo = nodo.clave ? `${nodo.clave} - ` : '';
  let etiquetas = hijos.map((h) => (h.clave.startsWith(prefijo) ? h.clave.slice(prefijo.length) : h.clave).replace(/^Total - /, ''));
  const comun = segmentoComun(etiquetas);
  if (comun) etiquetas = etiquetas.map((e) => e.slice(comun.length + 3));
  const usadas = new Set();
  const desglose = etiquetas.map((e, i) => ({ clave: claveComponente(e, usadas), etiqueta: e || `Columna ${i + 1}` }));

  const propio = [nodo.etiquetaPropia ?? nodo.clave, comun].filter(Boolean).join(' – ');
  const etiquetaBase = (propio || 'Total') + (nodo.marca ? ' (registros marcados)' : '');
  // Los sexos que el grupo distingue; una familia inventada (rubros sin total) solo tiene el total.
  const roles = ['total', ...SEXOS].filter((r) => nodo.columnas[r]);
  const variables = [];
  const gastadas = new Set();

  for (const rol of roles.length ? roles : ['total']) {
    const deHijos = hijos.map((h) => h.columnas[rol] ?? null);
    // Si la fuente no publica el total del rubro, la columna Total queda vacía ("—"): sumar las
    // categorías o los sexos inventaría un dato que el INEGI no da.
    const propia = nodo.columnas[rol] ?? null;
    // Sin al menos dos columnas (o una y su total) no hay nada que desglosar: queda suelta.
    const cuantas = deHijos.filter(Boolean).length;
    if (cuantas === 0 || (cuantas === 1 && !propia)) continue;
    const columnas = propia ? { total: propia } : {};
    const columnasDe = [];
    hijos.forEach((h, i) => {
      if (!deHijos[i]) return;
      columnas[desglose[i].clave] = deHijos[i];
      columnasDe.push(desglose[i]);
      gastadas.add(deHijos[i]);
    });
    if (propia) gastadas.add(propia);
    // El total de la tabla no se nombra: su desglose por sexo es "… – Hombres", no "… – Total – Hombres".
    const etiqueta = rol === 'total' ? etiquetaBase
      : propio ? `${etiquetaBase} – ${ETIQUETAS_BASE[rol]}` : ETIQUETAS_BASE[rol];
    const id = propia ?? `#${rol}-${deHijos.find(Boolean)}`;
    variables.push({
      id: `${tabla}:${id}`,
      tabla,
      etiqueta: `${etiqueta} (columnas: ${resumirEtiquetas(columnasDe.map((d) => d.etiqueta), 120)})`,
      pregunta: titulo,
      nombre: etiqueta,
      medida: 'suma',
      columnas,
      desglose: columnasDe,
    });
  }

  // Lo que no cupo en ninguna columna sigue siendo una variable propia: en las tablas de tres
  // dimensiones (grupo jerárquico × plaza × sexo) el sexo cuelga de la categoría, no del total.
  for (const n of [nodo, ...hijos]) {
    const resto = Object.fromEntries(Object.entries(n.columnas).filter(([, c]) => !gastadas.has(c)));
    if (!Object.keys(resto).length) continue;
    const sufijo = n === nodo && variables.length ? ` – ${Object.keys(resto).map((r) => ETIQUETAS_BASE[r]).join(' y ')}` : '';
    variables.push(variableSimple({ ...n, columnas: resto }, tabla, titulo, sufijo));
  }
  return variables;
}

/** Columnas que identifican al registro, nunca una pregunta con respuestas. */
const IDENTIFICADORAS = new Set(['cvegeo', 'cve_ent', 'numeral', 'nombre1']);

/**
 * Columnas de respuesta cerrada: las que no traen una cantidad sino un código de catálogo
 * (1 Sí, 2 En proceso, 3 No, 9 No identificado…). En las tablas de entes del censo estatal son
 * la pregunta misma: cada registro es una institución y la columna dice qué contestó.
 */
export const columnasCategoricas = (columnas, catalogos, unidad = { columna: null }) =>
  columnas.filter((c) => {
    if (IDENTIFICADORAS.has(c.columna) || c.columna === unidad.columna || esSumable(c.codigo)) return false;
    const n = Object.keys(catalogos[c.columna] ?? {}).length;
    return n >= 2 && n <= MAX_COLUMNAS;
  });

/**
 * Una variable por cada pregunta de respuesta cerrada: sus columnas son las opciones del
 * catálogo (Sí, No, No identificado…) y cada celda cuenta los registros que la contestaron.
 * No es una desagregación: es el valor que se quiere ver de esa variable, y por eso se elige
 * marcándola, igual que se marca una cantidad.
 */
function variablesCategoricas(tabla, titulo, columnas, catalogos, unidad) {
  return columnasCategoricas(columnas, catalogos, unidad).map((c) => {
    const catalogo = catalogos[c.columna];
    const usadas = new Set();
    const desglose = Object.entries(catalogo).map(([codigo, descrip]) => {
      const etiqueta = descrip || `Código ${codigo}`;
      return { clave: claveComponente(etiqueta, usadas), etiqueta, codigo };
    });
    const asunto = c.descripcion || c.columna;
    return {
      id: `${tabla}:@${c.columna}`,
      tabla,
      etiqueta: `${asunto} (respuestas: ${resumirEtiquetas(desglose.map((d) => d.etiqueta), 120)})`,
      pregunta: titulo,
      nombre: asunto,
      medida: 'categoria',
      // La columna del CSV cuyos códigos se cuentan; `columnas` queda vacío (no se suma nada).
      columna: c.columna,
      columnas: {},
      desglose,
    };
  });
}

/** Dos columnas del diccionario pueden traer la misma DESCRIPCION: dentro de una tabla (que ya
 * es la pregunta) el nombre tiene que seguir distinguiéndolas, y se le añade la columna. */
function desempatarNombres(variables) {
  const vistos = new Set();
  for (const v of variables) {
    if (vistos.has(v.nombre)) v.nombre = `${v.nombre} (${v.columna ?? v.id.split(':').pop()})`;
    vistos.add(v.nombre);
  }
  return variables;
}

/**
 * Variables de una tabla de censo. Las columnas sumables que son categorías de una misma cosa
 * (tipo de sanción, rango de edad, grupo atendido…) se reconocen por su etiqueta y pasan a ser
 * columnas de una sola variable, igual que las respuestas de una pregunta de encuesta.
 */
export function construirVariables(tabla, titulo, columnas, catalogos = {}, unidad = { columna: null }) {
  const nodos = emparentar(agrupar(columnas));
  nodos.push(...familiasSinTotal(nodos));
  // Una variable no puede tener cientos de columnas: si se pasa, sus categorías vuelven a ser
  // variables sueltas.
  for (const n of nodos) if (n.hijos.length > MAX_COLUMNAS) for (const h of n.hijos.splice(0)) h.padre = null;

  const variables = nodos
    .filter((n) => n.hijos.length || (!n.padre && (n.columnas.total || SEXOS.some((s) => n.columnas[s]))))
    .sort((a, b) => a.orden - b.orden)
    .flatMap((n) => (n.hijos.length ? variablesDeFamilia(n, tabla, titulo) : variableSimple(n, tabla, titulo)));
  variables.push(...variablesCategoricas(tabla, titulo, columnas, catalogos, unidad));
  variables.push({ id: `${tabla}:#registros`, tabla, etiqueta: 'Número de registros', pregunta: titulo, nombre: 'Número de registros', medida: 'registros', columnas: {} });
  return desempatarNombres(variables);
}

function leerCatalogo(filas, nombre) {
  const [enc = []] = filas;
  const h = enc.map((c) => c.trim());
  const iClave = Math.max(0, h.indexOf(nombre));
  let iDesc = h.indexOf('descrip');
  if (iDesc < 0) iDesc = h.indexOf('nom_ent');
  if (iDesc < 0) iDesc = h.length - 1;
  const mapa = {};
  for (const f of filas.slice(1)) mapa[normalizarClave(f[iClave])] = (f[iDesc] ?? '').trim();
  return mapa;
}

/** Claves de catálogo comparables: "01" y "1" son la misma clave. */
export const normalizarClave = (v) => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? String(Number(s)) : s;
};

/** Campos Identifier y Title del archivo de metadatos que acompaña a cualquier paquete del INEGI. */
export function leerMetadatos(texto) {
  const campo = (nombre) => texto?.match(new RegExp(`^${nombre}:\\s*(.+)$`, 'mi'))?.[1].trim() ?? null;
  return { identificador: campo('Identifier'), titulo: campo('Title')?.replace(/\.\s*$/, '') };
}

/** Claves que un catálogo tiene que reconocer para ser el de las 32 entidades federativas. */
const MINIMO_ENTIDADES = 30;

/** ¿El catálogo de esta columna es el de las entidades federativas (01 Aguascalientes…)? */
function esCatalogoDeEntidades(mapa) {
  if (!mapa) return false;
  let aciertos = 0;
  for (const [cve, etiqueta] of Object.entries(mapa)) {
    const k = String(cve).padStart(2, '0');
    if (ENTIDADES[k] && claveEntidad(etiqueta) === k) aciertos++;
  }
  return aciertos >= MINIMO_ENTIDADES;
}

/**
 * Columna que identifica a la entidad federativa, o null si la tabla no es estatal.
 *
 * El INEGI renombró esa columna entre ediciones del censo estatal: hasta el CNGE 2024 era
 * `entidad_a` (clave numérica 1–32 con su propio catálogo) y desde 2025 es `cve_ent`. Buscar
 * solo `cve_ent` dejaba la edición anterior sin unidad de análisis: se leía como si fuera
 * federal, sin mapa ni agregación por entidad. Por eso, si no está `cve_ent`, se acepta
 * cualquier columna cuyo catálogo sea el de las 32 entidades, sea cual sea su nombre.
 * `cvegeo` queda fuera: en 2025 trae las mismas claves y duplicaría a `cve_ent`.
 */
function columnaDeEntidad(columnas, catalogos) {
  const nombres = columnas.map((c) => c.columna);
  if (nombres.includes('cve_ent')) return 'cve_ent';
  const candidatas = nombres.filter((n) => n !== 'cvegeo' && esCatalogoDeEntidades(catalogos[n]));
  return candidatas.find((n) => /^entidad/i.test(n)) ?? candidatas[0] ?? null;
}

function describirTabla({ clave, contenido, rutaDatos, columnas, catalogos }) {
  const colInst = columnas.find((c) => c.columna.startsWith('instadmi_') && catalogos[c.columna]);
  const colEnt = columnaDeEntidad(columnas, catalogos);
  const unidad = colEnt
    ? { tipo: 'estado', columna: colEnt }
    : colInst ? { tipo: 'institucion', columna: colInst.columna } : { tipo: 'nacional', columna: null };
  const titulo = tituloCorto(contenido || clave);
  const variables = construirVariables(clave, titulo, columnas, catalogos, unidad);
  // Una pregunta de respuesta cerrada ya es una variable que se marca: solo sigue ofreciéndose
  // como desagregación cuando la tabla trae cantidades que desglosar por ella (personal por
  // sexo, presupuesto por tipo de trámite). En una tabla de puras preguntas —las de entes del
  // censo estatal— la única desagregación que queda es la institución.
  const hayCantidades = variables.some((v) => v.medida === 'suma');
  const categoricas = new Set(columnasCategoricas(columnas, catalogos, unidad).map((c) => c.columna));
  const dimensiones = columnas
    .filter((c) => !['cve_ent', 'cvegeo', unidad.columna].includes(c.columna))
    .filter((c) => catalogos[c.columna] || c.columna === 'nombre1')
    .filter((c) => hayCantidades || !categoricas.has(c.columna))
    // Sin catálogo (el nombre de la institución) las categorías son cientos: en columnas la
    // tabla sería ilegible y rebasaría el tope, así que esa desagregación solo va en filas.
    .map((c) => ({ columna: c.columna, etiqueta: c.descripcion || c.columna, soloFilas: !catalogos[c.columna] }));
  return {
    clave,
    contenido,
    titulo,
    periodo: (contenido.match(/\b(?:19|20)\d{2}\b/g) ?? []).pop() ?? null,
    nivel: unidad.tipo === 'estado' ? 'Estatal' : 'Federal',
    unidad,
    dimensiones,
    variables,
    rutaDatos,
  };
}

/**
 * Lee índice, diccionarios, catálogos y metadatos (no los datos).
 * @param {string[]} rutas  rutas dentro del ZIP
 * @param {(rutas:string[]) => Record<string,string>} leerVarias  devuelve el texto de varias rutas
 */
export function leerEstructura(rutas, leerVarias) {
  const indice = rutas.find((r) => RE_INDICE.test(r));
  if (!indice) {
    throw new ErrorPaquete('El ZIP no tiene la estructura de datos abiertos del INEGI: ni índice de tablas de un censo (conjunto_de_datos/0_indice_*.csv) ni carpetas de microdatos de una encuesta (<sección>/conjunto_de_datos/ con su diccionario_de_datos).');
  }
  const m = indice.match(RE_INDICE);
  const raiz = indice.slice(0, m.index + m[1].length);
  const censo = m[2].toLowerCase();
  const anio = Number(m[3]);
  const sufijo = `_${censo}${anio}.csv`;
  const porMinusculas = new Map(rutas.map((r) => [r.toLowerCase(), r]));
  const real = (ruta) => porMinusculas.get(ruta.toLowerCase());
  const enCarpeta = (carpeta, ext) =>
    rutas.filter((r) => r.toLowerCase().startsWith(`${raiz}${carpeta}/`.toLowerCase()) && r.toLowerCase().endsWith(ext));

  const rutasCatalogos = enCarpeta('catalogos', '.csv');
  const rutaMeta = enCarpeta('metadatos', '.txt')[0];
  const base = leerVarias([indice, ...rutasCatalogos, ...(rutaMeta ? [rutaMeta] : [])]);

  const catalogos = {};
  for (const ruta of rutasCatalogos) {
    const nombre = ruta.split('/').pop().replace(RE_SUFIJO, '');
    catalogos[nombre] = leerCatalogo(parseCsv(base[ruta]), nombre);
  }

  const advertencias = [];
  const pendientes = [];
  for (const { ARCHIVO: clave, CONTENIDO: contenido = '' } of comoObjetos(parseCsv(base[indice]))) {
    if (!clave) continue;
    const rutaDatos = real(`${raiz}conjunto_de_datos/${clave}${sufijo}`);
    const rutaDicc = real(`${raiz}diccionario_de_datos/diccionario_de_datos_${clave}${sufijo}`);
    if (!rutaDatos || !rutaDicc) {
      advertencias.push(`La tabla ${clave} aparece en el índice pero falta su archivo de datos o su diccionario; se omitió.`);
      continue;
    }
    pendientes.push({ clave, contenido, rutaDatos, rutaDicc });
  }
  const diccionarios = leerVarias(pendientes.map((p) => p.rutaDicc));

  const tablas = [];
  for (const p of pendientes) {
    const columnas = comoObjetos(parseCsv(diccionarios[p.rutaDicc])).map((r) => ({
      columna: r.COLUMNA,
      descripcion: r.DESCRIPCION ?? '',
      codigo: r.CODIGO_VALIDO ?? '',
    }));
    if (!columnas.length || !columnas[0].columna) {
      advertencias.push(`El diccionario de ${p.clave} no tiene el formato esperado (COLUMNA, DESCRIPCION, CODIGO_VALIDO); se omitió.`);
      continue;
    }
    tablas.push(describirTabla({ ...p, columnas, catalogos }));
  }
  if (!tablas.length) throw new ErrorPaquete('El paquete no contiene tablas utilizables.');

  const meta = leerMetadatos(rutaMeta && base[rutaMeta]);
  return {
    censo: censo.toUpperCase(),
    // Las dos estructuras que el portal sabe leer se nombran igual (`tipo`), para que la
    // interfaz y la validación no tengan que deducir el formato de la ausencia del campo.
    tipo: 'censo',
    unidadDeAnalisis: 'Tabla',
    anio,
    titulo: meta.titulo ?? `${censo.toUpperCase()} ${anio}`,
    identificador: meta.identificador,
    tablas,
    catalogos,
    advertencias,
  };
}
