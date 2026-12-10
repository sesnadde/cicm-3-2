// Controlador de la interfaz: carga de ZIP → selección de variables → espacio de trabajo
// (tabla, indicadores, mapa, descargas) → guardado en base de datos (solo administración).
import { $, el, aviso, celdaValor, descargar, fechaArchivo, mostrarTooltip, normalizar, ocultarTooltip, recortar, vigilarDialogos } from './ui.js';
import { cargarZip, calcular, descartarPaquete } from './procesador.js';
import { calcularIndicador, calcularIndicadorTotal } from './core/indicadores.js';
import { columnasConDatos, componentesDe, componentesPresentes, etiquetaTotal, etiquetasComponentes, nombreCompleto, ordenarDescendente, resumenDe } from './core/agregacion.js';
import { aCsv, aXlsx, filasAnchas, filasLargas, valorExportable } from './core/exportar.js';
import {
  CASOS_EJEMPLO, CITA, CRITERIOS, ESCALA, PUNTAJE_MAXIMO,
  criteriosRespondidos, esCalificacion, estaCompleta, filasDetalle, filasMatriz, nuevaEvaluacion, porcentajeViabilidad, puntajeTotal,
} from './core/viabilidad.js';
import { ENTIDADES } from './core/entidades.js';
import { CLASES, fuentePorId, fuentesDeClase, OTRA_FUENTE, reconocerFuente, revisarPaquete, urlInegi } from './core/fuentes.js';
import { interpretarManual } from './core/manual.js';
import { dibujarBarras, dibujarMapa, svgComoPng, svgComoTexto } from './mapa.js';
import { zipSync } from '../vendor/fflate.js';
import * as api from './api.js';

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const FILAS_VISIBLES = 300;
const MAX_CATEGORIAS_MAPA = 60;
const OPCIONES_INMEDIATAS = 12; // desagregaciones que se pintan sin esperar a que se abra el menú
const CLAVE_CACHE = 'cicm.trabajo.v1';

const estado = {
  vista: 'inicio', // espacio a la vista: 'inicio' | 'trabajo' (variables) | 'matriz'
  // Embudo de la portada: primero la clase de instrumento ('censo' | 'encuesta') y después la
  // fuente ('CNGE' | 'CNGF' | 'ENCIG' | 'OTRA'). Mientras no haya fuente no se carga nada: de
  // ella dependen la unidad de análisis y las reglas con que se procesa el paquete.
  clase: null,
  fuente: null,
  paquetes: [], // [{ id, nombre, estructura }] abiertos en el worker
  series: [], // espacio de trabajo
  seleccion: [], // ids de series, en orden de selección (define las letras A, B, C…)
  abiertas: new Set(), // series expandidas
  completas: new Set(), // series con todas sus filas visibles
  filtro: '', // texto del buscador del espacio de trabajo
  evaluaciones: [], // matriz de viabilidad: [{ id, nombre, anio, fuente, respuestas, evidencias }]
  perfil: { rol: 'usuario', bd: false },
  guardadas: 0, // series en la base de datos; mientras no se sepa, el encabezado no las ofrece
};

const nuevoId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
// Dos series son la misma si coinciden pregunta, variable, nivel, año y desagregación: desde que
// el nombre no arrastra la pregunta, ella es parte de lo que identifica a la serie (dos tablas
// distintas tienen su propia variable «Total»). Es la misma llave que la de la base de datos.
const llaveSerie = (s) => JSON.stringify([s.pregunta ?? null, s.nombre, s.nivel, s.anio ?? null, s.desagregacion ?? null]);
const seleccionadas = () => estado.seleccion.map((id) => estado.series.find((s) => s.id === id)).filter(Boolean);
const esAdmin = () => estado.perfil.rol === 'admin';

// ---------------------------------------------------------------------------
// Caché temporal del espacio de trabajo (sessionStorage: se borra al cerrar la pestaña)
// ---------------------------------------------------------------------------
let avisoCache = false;
function guardarCache() {
  try {
    sessionStorage.setItem(CLAVE_CACHE, JSON.stringify({
      series: estado.series, seleccion: estado.seleccion, evaluaciones: estado.evaluaciones, vista: estado.vista,
      clase: estado.clase, fuente: estado.fuente,
    }));
  } catch {
    try { sessionStorage.removeItem(CLAVE_CACHE); } catch { /* sin almacenamiento */ }
    if (!avisoCache) aviso('El espacio de trabajo es grande: no se conservará si recargas la página. Descarga tus resultados.');
    avisoCache = true;
  }
}
function leerCache() {
  try {
    const datos = JSON.parse(sessionStorage.getItem(CLAVE_CACHE) ?? 'null');
    if (Array.isArray(datos?.series)) {
      estado.series = datos.series;
      estado.seleccion = (datos.seleccion ?? []).filter((id) => datos.series.some((s) => s.id === id));
    }
    if (Array.isArray(datos?.evaluaciones)) estado.evaluaciones = datos.evaluaciones;
    // La fuente elegida se recupera igual que el resto: recargar no debería volver a preguntar.
    if (fuentePorId(datos?.fuente)) estado.fuente = datos.fuente;
    if (CLASES.some((c) => c.id === datos?.clase)) estado.clase = datos.clase;
    estado.clase ??= fuentePorId(estado.fuente)?.clase ?? null;
    // Al recargar se vuelve al mismo espacio, salvo que ya no tenga nada que mostrar. Una caché
    // anterior a las secciones no lo trae: se deduce de lo que haya guardado.
    if (VISTAS.includes(datos?.vista)) estado.vista = datos.vista;
    else if (estado.series.length) estado.vista = 'trabajo';
    else if (estado.evaluaciones.length) estado.vista = 'matriz';
    if (estado.vista === 'trabajo' && !estado.series.length) estado.vista = 'inicio';
    if (estado.vista === 'matriz' && !estado.evaluaciones.length) estado.vista = 'inicio';
  } catch { /* caché ilegible: se ignora */ }
}

/**
 * Cada función tiene su espacio y el encabezado decide cuál se ve: la portada (qué es esto y
 * cómo se carga un paquete), las variables (tabla, indicadores, mapas y descargas) y la matriz
 * de viabilidad (que no necesita datos cargados). Así ninguna estorba a las otras.
 */
const VISTAS = ['inicio', 'trabajo', 'matriz'];

function mostrarVista(vista) {
  if (!VISTAS.includes(vista)) return;
  estado.vista = vista;
  guardarCache();
  pintarTrabajo();
  // Cambiar de espacio es como cambiar de página: la lectura empieza arriba.
  globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
}

function agregarSeries(nuevas) {
  const existentes = new Set(estado.series.map(llaveSerie));
  let omitidas = 0;
  for (const s of nuevas) {
    if (existentes.has(llaveSerie(s))) { omitidas++; continue; }
    existentes.add(llaveSerie(s));
    estado.series.push(s);
  }
  if (omitidas) aviso(`${omitidas} serie(s) ya estaban en el espacio de trabajo y no se duplicaron.`);
  guardarCache();
  // Agregar variables lleva a su espacio: ahí están la tabla y las acciones que las usan.
  if (estado.series.length) mostrarVista('trabajo');
  else pintarTrabajo();
  return nuevas.length - omitidas;
}

// ---------------------------------------------------------------------------
// Embudo de fuente: ¿censo o encuesta? y, si es censo, ¿estatal o federal?
//
// Los tres instrumentos del INEGI que este portal procesa no se configuran igual: cambia la
// unidad de análisis (entidad federativa, institución federal), el formato del paquete (conteos
// ya agregados o microdatos con factor de expansión) y, por tanto, lo que se puede calcular y si
// hay mapa. Preguntarlo antes de cargar deja esos límites fijados y visibles, en vez de
// deducirlos del archivo cuando ya es tarde para explicárselos a quien no es especialista.
// Todo lo que se pinta aquí sale de core/fuentes.js: un solo sitio que describe cada fuente.
// ---------------------------------------------------------------------------

/** Descripción del formato de un paquete, en los términos de quien lo va a cargar. */
const FORMATOS = {
  censo: 'Conteos ya agregados · un ZIP por módulo',
  microdatos: 'Microdatos · un solo ZIP con la encuesta completa',
};

/** Tarjeta de opción del embudo: título, una línea de explicación y su dato distintivo. */
function opcionEmbudo({ titulo, resumen, meta, alElegir }) {
  const boton = el('button', { type: 'button', class: 'opcion-fuente' },
    el('span', { class: 'opcion-titulo' }, titulo),
    el('span', { class: 'opcion-resumen' }, resumen),
    meta && el('span', { class: 'opcion-meta' }, meta));
  boton.addEventListener('click', alElegir);
  return boton;
}

/** «2025 y 2024» */
const listaEdiciones = (ediciones) =>
  (ediciones.length > 1 ? `${ediciones.slice(0, -1).join(', ')} y ${ediciones.at(-1)}` : String(ediciones[0] ?? ''));

/** Paquetes abiertos que son de esta fuente (la fuente abierta cuenta todos). */
const paquetesDeFuente = (fuente) => (!fuente || fuente.id === 'OTRA'
  ? estado.paquetes
  : estado.paquetes.filter((p) => reconocerFuente(p.estructura)?.id === fuente.id));

function elegirClase(clase) {
  estado.clase = clase;
  const fuentes = fuentesDeClase(clase);
  // Con una sola fuente en la clase (las encuestas) la segunda pregunta no aporta nada: se salta.
  estado.fuente = fuentes.length === 1 ? fuentes[0].id : null;
  guardarCache();
  pintarEmbudo();
  pintarTrabajo();
}

function elegirFuente(id) {
  const fuente = fuentePorId(id);
  estado.fuente = fuente?.id ?? null;
  // La clase la manda la fuente, no la pregunta anterior: así las migas no dicen «Encuesta»
  // cuando se acabó eligiendo un censo (al cargar un ZIP de otra fuente, p. ej.).
  estado.clase = fuente?.clase ?? null;
  guardarCache();
  pintarEmbudo();
  pintarTrabajo();
}

/** Vuelve a un paso anterior del embudo sin perder los paquetes ya abiertos. */
function volverAPaso(paso) {
  if (paso === 'clase') estado.clase = null;
  estado.fuente = null;
  guardarCache();
  pintarEmbudo();
  pintarTrabajo();
}

/**
 * El camino recorrido: cada respuesta dada, pulsable para rehacerla, y una «✕» al final que
 * deshace la elección entera. Sin la ✕, un camino que solo se puede leer parece un rótulo; con
 * ella se ve de un vistazo que la decisión no es definitiva.
 */
function pintarMigas(clase, fuente) {
  const migas = $('#migas');
  const tramos = [];
  if (clase) {
    tramos.push({ etiqueta: clase.titulo, paso: 'clase' });
    if (fuente?.ambitoTitulo) tramos.push({ etiqueta: `Ámbito ${fuente.ambitoTitulo.toLowerCase()}`, paso: 'ambito' });
  } else if (fuente) {
    tramos.push({ etiqueta: fuente.nombre, paso: 'clase' });
  }
  migas.hidden = !tramos.length;
  if (!tramos.length) return migas.replaceChildren();

  const pasos = tramos.flatMap((t, i) => {
    const boton = el('button', {
      type: 'button',
      class: 'miga',
      'aria-label': `Volver a responder: ${t.etiqueta}`,
      'data-ayuda': t.paso === 'clase'
        ? 'Vuelve a la primera pregunta: ¿censo o encuesta?'
        : 'Vuelve a la segunda pregunta: ¿ámbito estatal o federal?',
    }, t.etiqueta);
    boton.addEventListener('click', () => volverAPaso(t.paso));
    return i ? [el('span', { class: 'miga-sep', 'aria-hidden': 'true' }, '›'), boton] : [boton];
  });

  const deshacer = el('button', {
    type: 'button',
    class: 'miga-cerrar',
    'aria-label': 'Deshacer la elección de fuente y volver a la primera pregunta',
    'data-ayuda': 'Deshace la fuente elegida y vuelve a la primera pregunta. Los paquetes ya cargados y el espacio de trabajo se conservan.',
  });
  deshacer.addEventListener('click', () => volverAPaso('clase'));
  // «Elegiste» vale en cualquier punto del embudo: a medio camino todavía no se está viendo
  // ninguna fuente, pero la respuesta ya está dada.
  migas.replaceChildren(el('span', { class: 'migas-rotulo' }, 'Elegiste'), ...pasos, deshacer);
}

/** Ficha de la fuente elegida: qué mide, cómo se procesa, qué permite y qué no. */
function pintarFicha(fuente) {
  const ficha = $('#ficha-fuente');
  ficha.hidden = !fuente;
  if (!fuente) return ficha.replaceChildren();
  const abiertos = paquetesDeFuente(fuente).length;
  const datos = [
    ['Unidad de análisis', fuente.unidad],
    ['Formato del paquete', FORMATOS[fuente.formato] ?? 'El que traiga el paquete'],
    fuente.ediciones.length && ['Ediciones verificadas', listaEdiciones(fuente.ediciones)],
    ['Mapa por entidad', fuente.mapa === null ? 'Depende del paquete' : fuente.mapa ? 'Sí' : 'No: la unidad no es la entidad'],
  ].filter(Boolean);
  const url = urlInegi(fuente, fuente.ediciones[0] ?? null);

  // `replaceChildren` escribe como texto lo que no sea un nodo: una ficha sin nota o sin
  // paquetes abiertos acababa mostrando la palabra «null». Los hijos que no existen se quitan
  // antes de pasarlos (dentro de `el` ya se filtran, pero aquí los hijos van al elemento).
  ficha.replaceChildren(...[
    el('div', { class: 'ficha-cabecera' },
      fuente.siglas && el('span', { class: 'ficha-siglas' }, fuente.siglas),
      el('h2', { class: 'ficha-titulo' }, fuente.nombre)),
    el('p', { class: 'ficha-que' }, fuente.queMide),
    el('dl', { class: 'ficha-datos' }, datos.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))),
    el('h3', { class: 'titulo-seccion' }, 'Último paso · descarga el paquete y arrástralo'),
    el('p', { class: 'ficha-descarga' },
      'Abre ',
      el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url.replace(/^https:\/\/(www\.)?/, '')),
      ', pestaña ', el('em', {}, 'Datos abiertos'), ', y pulsa el botón verde ', el('strong', {}, 'CSV'), '. ',
      el('button', {
        type: 'button', class: 'globo-boton', 'aria-expanded': 'false', 'aria-controls': 'globo-ruta',
        'aria-label': 'Ver la ruta completa hasta el archivo ZIP',
      }, '?'),
      el('div', { class: 'globo globo-ruta', id: 'globo-ruta', role: 'dialog', 'aria-labelledby': 'globo-ruta-titulo', hidden: true },
        el('h3', { class: 'globo-titulo', id: 'globo-ruta-titulo' }, 'La ruta completa hasta el ZIP'),
        el('ol', { class: 'globo-pasos' }, fuente.ruta.map((paso) => el('li', {}, paso))),
        fuente.ejemploZip && el('p', { class: 'globo-nota' }, 'Baja un archivo como ', el('code', {}, fuente.ejemploZip), '.'),
        el('p', { class: 'globo-nota' }, 'No sirven los tabulados predefinidos ni otros formatos (XLSX, PDF, DTA). Si el ZIP trae otra estructura, el portal te lo dice y no se pierde nada.'))),
    el('h3', { class: 'titulo-seccion' }, 'Qué permite esta fuente y qué no'),
    el('ul', { class: 'ficha-limites' }, fuente.limites.map((l) => el('li', {}, l))),
    fuente.nota && el('p', { class: 'ficha-nota' }, fuente.nota),
    abiertos ? el('p', { class: 'ficha-abiertos' },
      `Ya tienes ${abiertos} paquete(s) de esta fuente abierto(s). `,
      el('button', { type: 'button', class: 'enlace', onclick: () => abrirSeleccion() }, 'Elegir variables sin cargar nada más')) : null,
  ].filter(Boolean));
}

/** Zona de carga: bloqueada mientras no hay fuente, y con su texto cuando ya la hay. */
function pintarZonaCarga(fuente) {
  const zona = $('#zona-carga');
  zona.classList.toggle('bloqueada', !fuente);
  $('#entrada-zip').disabled = !fuente;
  const varios = fuente?.formato !== 'microdatos';
  $('#zona-texto').textContent = fuente ? 'Arrastra aquí el archivo ZIP' : 'Primero elige la fuente';
  // Subrayado en «haz clic»: es lo que dice que el recuadro también es un botón.
  $('#zona-sub').replaceChildren(...(fuente
    ? ['o ', el('u', {}, 'haz clic para seleccionarlo')]
    : ['Responde las preguntas de la izquierda']));
  $('#zona-meta').textContent = fuente
    ? `${fuente.siglas ?? 'Paquete del INEGI'} en CSV${varios ? ' · puedes cargar varios módulos o años' : ' · un solo ZIP con la encuesta completa'}`
    : 'Así el portal procesa el paquete con las reglas de su instrumento';
}

function pintarEmbudo() {
  const fuente = fuentePorId(estado.fuente);
  const clase = CLASES.find((c) => c.id === estado.clase) ?? null;
  const enAmbito = Boolean(clase) && !fuente && fuentesDeClase(clase.id).length > 1;

  $('#paso-clase').hidden = Boolean(clase) || Boolean(fuente);
  $('#opciones-clase').replaceChildren(...CLASES.map((c) => opcionEmbudo({
    titulo: c.titulo,
    resumen: c.resumen,
    meta: fuentesDeClase(c.id).map((f) => f.siglas).join(' · '),
    alElegir: () => elegirClase(c.id),
  })));

  $('#paso-ambito').hidden = !enAmbito;
  if (enAmbito) {
    $('#paso-ambito-titulo').textContent = `Paso 2 de 3 · ${clase.pregunta}`;
    $('#opciones-ambito').replaceChildren(...fuentesDeClase(clase.id).map((f) => opcionEmbudo({
      titulo: f.ambitoTitulo ?? f.nombre,
      resumen: f.ambitoResumen ?? f.queMide,
      meta: `${f.siglas} · ${f.mapa ? 'con mapa' : 'sin mapa'} · ediciones ${listaEdiciones(f.ediciones)}`,
      alElegir: () => elegirFuente(f.id),
    })));
  }

  pintarMigas(clase, fuente);
  pintarFicha(fuente);
  pintarZonaCarga(fuente);
}

$('#btn-otra-fuente').addEventListener('click', () => elegirFuente(OTRA_FUENTE.id));
$('#btn-cambiar-fuente').addEventListener('click', () => {
  volverAPaso('clase');
  mostrarVista('inicio');
});

// ---------------------------------------------------------------------------
// Perfil y sesión
// ---------------------------------------------------------------------------
function pintarPerfil() {
  const admin = esAdmin();
  $('#btn-perfil').textContent = admin ? 'Administrador' : 'Iniciar sesión';
  // Sin base de datos no hay a dónde entrar: el encabezado no ofrece lo que no existe.
  $('#btn-perfil').hidden = !admin && !estado.perfil.bd;
  $('#perfil-info').textContent = admin
    ? `Sesión: ${estado.perfil.email}. Puedes guardar series en la base de datos.`
    : 'Perfil público: procesas datos en tu navegador, sin guardarlos.';
  $('#btn-login').hidden = admin || !estado.perfil.bd;
  $('#btn-logout').hidden = !admin;
  $('#btn-guardar').hidden = !admin;
  // El acceso a las series guardadas solo aparece cuando hay alguna que consultar.
  $('#btn-guardadas').hidden = !estado.perfil.bd || !estado.guardadas;
}

/** Cuántas series hay en la base de datos: decide si el encabezado ofrece consultarlas. */
function contarGuardadas(lista) {
  estado.guardadas = lista.length;
  pintarPerfil();
}

const menu = $('#menu-perfil');
const alternarMenu = (abrir = menu.hidden) => {
  menu.hidden = !abrir;
  $('#btn-perfil').setAttribute('aria-expanded', String(abrir));
};
$('#btn-perfil').addEventListener('click', () => alternarMenu());
document.addEventListener('click', (e) => { if (!e.target.closest('.perfil')) alternarMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') alternarMenu(false); });

/** Alterna entre contraseña oculta y visible, y deja el foco donde estaba. */
function verClave(mostrar) {
  const campo = $('#login-password');
  const boton = $('#btn-ver-clave');
  campo.type = mostrar ? 'text' : 'password';
  boton.setAttribute('aria-pressed', String(mostrar));
  const etiqueta = mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña';
  boton.setAttribute('aria-label', etiqueta);
  boton.title = etiqueta;
  $('.ico-ojo', boton).hidden = mostrar;
  $('.ico-ojo-tachado', boton).hidden = !mostrar;
}
$('#btn-ver-clave').addEventListener('click', () => {
  verClave($('#login-password').type === 'password');
  $('#login-password').focus();
});

$('#btn-login').addEventListener('click', () => {
  alternarMenu(false);
  $('#login-error').textContent = '';
  $('#form-login').reset();
  verClave(false); // nunca se abre el diálogo con una contraseña anterior a la vista
  $('#dlg-login').showModal();
});
$('#form-login').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'entrar') return;
  e.preventDefault();
  try {
    estado.perfil = await api.entrar($('#login-email').value, $('#login-password').value);
    $('#form-login').reset(); // no dejar la contraseña en el DOM
    verClave(false);
    $('#dlg-login').close();
    pintarPerfil();
    aviso('Sesión iniciada como administrador.', 'exito');
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});
$('#btn-logout').addEventListener('click', async () => {
  alternarMenu(false);
  await api.salir().catch(() => {});
  estado.perfil = { rol: 'usuario', bd: estado.perfil.bd };
  pintarPerfil();
});

// ---------------------------------------------------------------------------
// Carga de ZIP y selección de variables
// ---------------------------------------------------------------------------
const dlgVariables = $('#dlg-variables');
const marcadas = new Map(); // `${paqueteId}|${variableId}` → { paqueteId, tabla, variableId }
const desagregaciones = new Map(); // `${paqueteId}|${tabla}` → columna
// `${paqueteId}|${tabla}` → 'columnas' cuando la desagregación va en columnas (si no está, en filas)
const modosDesagregacion = new Map();

function progreso(pct, texto) {
  $('#carga').hidden = false;
  $('#carga-texto').textContent = texto;
  $('#progreso-barra').style.width = `${pct}%`;
  $('#progreso').setAttribute('aria-valuenow', String(Math.round(pct)));
}

/** Identidad de un paquete, para no cargar dos veces el mismo censo y año. */
const llavePaquete = (e) => `${e.censo}|${e.anio}|${e.identificador ?? e.titulo}|${e.tablas.length}`;

/** Abre el diálogo en la lista de variables de los paquetes ya cargados. */
function abrirSeleccion() {
  pintarSeleccion(null);
  $('#carga').hidden = true;
  if (!dlgVariables.open) dlgVariables.showModal();
}

/**
 * Pide el archivo al navegador. Sin fuente elegida no se abre el selector: antes hay que pasar
 * por el embudo, que es lo que fija con qué reglas se procesa el paquete.
 */
function pedirArchivos() {
  if (!estado.fuente) {
    mostrarVista('inicio');
    aviso('Primero elige la fuente: ¿censo o encuesta? Y, si es censo, ¿estatal o federal?', 'error');
    return;
  }
  entrada.click();
}

/**
 * Un ZIP de otra de las tres fuentes se procesaría con la unidad de análisis equivocada, así que
 * no se carga a medias: se pregunta si cambiar de fuente. Los paquetes ya abiertos se conservan.
 * @returns {Promise<boolean>} si se puede seguir con estos archivos
 */
function confirmarOtraFuente(problema) {
  $('#dlg-fuente-mensaje').textContent = problema.mensaje;
  $('#dlg-fuente-nota').textContent = `Si cambias, el portal lo procesará como ${problema.sugerida.siglas} `
    + `(unidad de análisis: ${problema.sugerida.unidadCorta}). Lo que ya está en el espacio de trabajo se conserva.`;
  $('#btn-fuente-cambiar').textContent = `Cambiar a ${problema.sugerida.siglas} y cargarlo`;
  const dlg = $('#dlg-fuente');
  return new Promise((resolver) => {
    // Cerrar el diálogo dispara «close», así que la decisión se cierra una sola vez: pulsar
    // «Cambiar» no debe resolverse después como si se hubiera cancelado.
    let decidido = false;
    const terminar = (seguir) => {
      if (decidido) return;
      decidido = true;
      dlg.removeEventListener('close', alCerrar);
      $('#btn-fuente-cambiar').removeEventListener('click', alCambiar);
      if (seguir) elegirFuente(problema.sugerida.id);
      resolver(seguir);
    };
    const alCerrar = () => terminar(false);
    const alCambiar = () => { terminar(true); dlg.close(); };
    dlg.addEventListener('close', alCerrar);
    $('#btn-fuente-cambiar').addEventListener('click', alCambiar);
    dlg.showModal();
  });
}

async function cargarArchivos(archivos) {
  const zips = [...archivos].filter((a) => /\.zip$/i.test(a.name));
  if (!zips.length) return aviso('Selecciona un archivo .zip de datos abiertos del INEGI.', 'error');
  if (!estado.fuente) {
    mostrarVista('inicio');
    return aviso('Primero elige la fuente: ¿censo o encuesta? Y, si es censo, ¿estatal o federal?', 'error');
  }
  if (!dlgVariables.open) dlgVariables.showModal();
  $('#seleccion').hidden = !estado.paquetes.length;
  $('#btn-siguiente').disabled = true;
  let ultimo = null;
  let repetidos = 0;
  let rechazados = 0; // paquetes de otra fuente que se decidió no cargar
  for (const [i, archivo] of zips.entries()) {
    const prefijo = zips.length > 1 ? `Archivo ${i + 1} de ${zips.length}: ` : '';
    // Mismo archivo (nombre y tamaño) que uno ya abierto: se descarta sin descomprimirlo.
    if (estado.paquetes.some((p) => p.nombre === archivo.name && p.bytes === archivo.size)) {
      repetidos++;
      continue;
    }
    try {
      const { id, estructura } = await cargarZip(archivo, (pct, texto) => progreso(pct, prefijo + texto));
      // ¿Es de la fuente que se eligió en el embudo? Un paquete de otra se procesaría con otra
      // unidad de análisis; uno que no es de las tres se admite, pero avisando de que el portal
      // no puede comprobar nada sobre él.
      const problema = revisarPaquete(fuentePorId(estado.fuente), estructura, archivo.name);
      if (problema?.tipo === 'otra-fuente') {
        if (!await confirmarOtraFuente(problema)) {
          await descartarPaquete(id).catch(() => {});
          rechazados++;
          continue;
        }
      } else if (problema) {
        aviso(problema.mensaje);
      }
      // El mismo paquete renombrado: se compara censo, año e identificador de los metadatos.
      const yaEsta = estado.paquetes.find((p) => llavePaquete(p.estructura) === llavePaquete(estructura));
      if (yaEsta) {
        await descartarPaquete(id).catch(() => {});
        repetidos++;
        aviso(`${archivo.name} contiene el mismo paquete que «${yaEsta.nombre}», ya cargado: no se duplicó.`);
        continue;
      }
      estado.paquetes.push({ id, nombre: archivo.name, bytes: archivo.size, estructura });
      ultimo = id;
    } catch (err) {
      aviso(`${archivo.name}: ${err.message}`, 'error');
    }
  }
  if (repetidos) aviso(`${repetidos} archivo(s) ya estaban cargados y se omitieron.`);
  if (rechazados) aviso(`${rechazados} archivo(s) no se cargaron porque son de otra fuente.`);
  if (!estado.paquetes.length) {
    // Sin ningún paquete abierto no hay lista de variables que mostrar: el diálogo se cierra y
    // la explicación queda en la portada, donde está la zona de carga.
    dlgVariables.close();
    if (!rechazados) aviso('No se pudo cargar el archivo. Revisa que sea un ZIP de datos abiertos del INEGI en CSV.', 'error');
    return;
  }
  progreso(100, ultimo || repetidos ? 'Listo.' : 'No se pudo cargar el archivo; puedes usar los paquetes ya cargados.');
  pintarSeleccion(ultimo);
}

/** Quita un paquete abierto: sus variables marcadas y su ZIP en el worker. */
async function quitarPaquete(paqueteId) {
  const p = estado.paquetes.find((x) => x.id === paqueteId);
  if (!p) return;
  estado.paquetes = estado.paquetes.filter((x) => x.id !== paqueteId);
  for (const llave of [...marcadas.keys()]) if (llave.startsWith(`${paqueteId}|`)) marcadas.delete(llave);
  for (const llave of [...desagregaciones.keys()]) if (llave.startsWith(`${paqueteId}|`)) desagregaciones.delete(llave);
  for (const llave of [...modosDesagregacion.keys()]) if (llave.startsWith(`${paqueteId}|`)) modosDesagregacion.delete(llave);
  await descartarPaquete(paqueteId).catch(() => {});
  aviso(`Se quitó «${p.nombre}». Las variables que ya habías agregado al espacio de trabajo se conservan.`);
  pintarSeleccion(null);
  pintarTrabajo();
}

function pintarSeleccion(paqueteAbierto) {
  const lista = $('#lista-variables');
  lista.replaceChildren();
  const advertencias = [];
  for (const p of [...estado.paquetes].reverse()) {
    const e = p.estructura;
    advertencias.push(...e.advertencias.map((a) => `${e.censo} ${e.anio}: ${a}`));
    const quitar = el('button', { type: 'button', class: 'mini quitar-paquete' }, 'Quitar paquete');
    quitar.addEventListener('click', () => {
      const marcadasAqui = [...marcadas.keys()].filter((k) => k.startsWith(`${p.id}|`)).length;
      if (quitar.dataset.confirmar !== 'si') {
        quitar.dataset.confirmar = 'si';
        quitar.textContent = marcadasAqui ? `¿Quitar? Perderás ${marcadasAqui} marcada(s)` : '¿Quitar este paquete?';
        return;
      }
      quitarPaquete(p.id);
    });
    lista.append(el('div', { class: 'paquete-cabecera' },
      el('h3', { class: 'sub' }, `${e.titulo} · ${p.nombre}`, el('span', { class: 'clave' }, ` (${e.tablas.length} tablas)`)),
      quitar));
    for (const t of e.tablas) {
      const llaveTabla = `${p.id}|${t.clave}`;
      const cuenta = el('span', { class: 'cuenta' });
      const actualizarCuenta = () => {
        const n = t.variables.filter((v) => marcadas.has(`${p.id}|${v.id}`)).length;
        cuenta.textContent = n ? ` · ${n} seleccionada(s)` : '';
      };
      const detalles = el('details', { class: 'grupo-tabla', open: p.id === paqueteAbierto && e.tablas.length <= 3 },
        el('summary', {}, `${t.titulo} `, el('span', { class: 'clave' }, `(${t.clave} · ${t.nivel})`), cuenta));
      detalles.dataset.buscar = normalizar(`${t.titulo} ${t.clave} ${t.contenido}`);
      if (t.dimensiones.length) {
        const elegida = desagregaciones.get(llaveTabla) ?? '';
        const opcionVacia = () => el('option', { value: '' }, 'Sin desagregar (total por unidad)');
        const opciones = () => t.dimensiones.map((d) => el('option', { value: d.columna }, `Por ${d.etiqueta.toLowerCase()}`));
        const select = el('select', { class: 'campo', 'aria-label': `Desagregación de ${t.clave}` }, opcionVacia());
        // Las encuestas traen cientos de preguntas por las que desagregar en cada tabla: crear
        // todas las opciones de todas las tablas de golpe haría muy lenta la ventana. Se arma
        // la lista al usar el menú.
        if (t.dimensiones.length <= OPCIONES_INMEDIATAS) {
          select.append(...opciones());
        } else {
          const puesta = t.dimensiones.find((d) => d.columna === elegida);
          if (puesta) select.append(el('option', { value: puesta.columna }, `Por ${puesta.etiqueta.toLowerCase()}`));
          const llenar = () => {
            if (select.dataset.completo) return;
            select.dataset.completo = 'si';
            select.replaceChildren(opcionVacia(), ...opciones());
            select.value = desagregaciones.get(llaveTabla) ?? '';
          };
          for (const ev of ['focus', 'pointerdown']) select.addEventListener(ev, llenar);
        }
        select.value = elegida;
        // En filas, cada categoría abre su propia fila (una por entidad y categoría) y los
        // indicadores se calculan dentro de cada una; en columnas, las categorías son columnas de
        // la misma fila, que es lo que permite compararlas (A.mujeres / A.total * 100).
        const modo = el('select', {
          class: 'campo modo',
          'aria-label': `Cómo desagregar ${t.clave}`,
        }, el('option', { value: 'filas' }, 'en filas'), el('option', { value: 'columnas' }, 'en columnas'));
        // La desagregación por institución (sin catálogo) son cientos de categorías: en columnas
        // la tabla no cabría, así que esa opción se bloquea en vez de fallar al calcular.
        const soloFilas = (columna) => Boolean(columna) && (t.dimensiones.find((d) => d.columna === columna)?.soloFilas ?? false);
        const ajustarModo = () => {
          const columna = select.value;
          const bloqueado = soloFilas(columna);
          modo.disabled = !columna || bloqueado;
          modo.title = bloqueado
            ? 'Esta desagregación solo puede ir en filas: una columna por institución haría la tabla demasiado ancha.'
            : 'En filas: una fila por unidad y categoría. En columnas: una columna por categoría, para comparar categorías de la misma unidad en un indicador (A.mujeres / A.total * 100) y en el mapa.';
          if (modo.disabled) {
            modo.value = 'filas';
            modosDesagregacion.delete(llaveTabla);
          }
        };
        modo.value = modosDesagregacion.get(llaveTabla) ?? 'filas';
        ajustarModo();
        modo.addEventListener('change', () => {
          if (modo.value === 'columnas') modosDesagregacion.set(llaveTabla, 'columnas');
          else modosDesagregacion.delete(llaveTabla);
        });
        select.addEventListener('change', () => {
          if (select.value) desagregaciones.set(llaveTabla, select.value);
          else desagregaciones.delete(llaveTabla);
          ajustarModo();
        });
        detalles.append(el('label', { class: 'desagregar' }, 'Desagregar:', select, modo));
      }
      for (const v of t.variables) {
        const llave = `${p.id}|${v.id}`;
        const check = el('input', { type: 'checkbox', checked: marcadas.has(llave) });
        check.addEventListener('change', () => {
          if (check.checked) marcadas.set(llave, { paqueteId: p.id, tabla: t.clave, variableId: v.id });
          else marcadas.delete(llave);
          actualizarCuenta();
          $('#btn-siguiente').disabled = !marcadas.size;
          actualizarVaciar();
        });
        const opcion = el('label', { class: 'opcion-variable' }, check, el('span', {}, v.etiqueta));
        opcion.dataset.buscar = normalizar(v.etiqueta);
        detalles.append(opcion);
      }
      actualizarCuenta();
      lista.append(detalles);
    }
  }
  if (!estado.paquetes.length) lista.append(el('p', { class: 'vacio' }, 'No hay paquetes abiertos. Carga un ZIP de datos abiertos del INEGI.'));
  $('#advertencias').hidden = !advertencias.length;
  $('#advertencias').textContent = advertencias.join(' ');
  const total = estado.paquetes.reduce((s, p) => s + p.estructura.tablas.length, 0);
  $('#seleccion-paquete').textContent = `${estado.paquetes.length} paquete(s) · ${total} tablas. Abre una tabla para ver sus variables.`;
  $('#seleccion').hidden = false;
  $('#btn-siguiente').disabled = !marcadas.size;
  $('#buscar-variable').value = '';
  actualizarVaciar();
}

/** El botón «Vaciar» solo desmarca; el texto dice cuántas variables desmarcará. */
function actualizarVaciar() {
  const boton = $('#btn-vaciar');
  boton.textContent = marcadas.size ? `Vaciar selección (${marcadas.size})` : 'Vaciar selección';
  boton.disabled = !marcadas.size;
  boton.title = 'Desmarca todas las variables. No quita los paquetes cargados ni lo que ya está en el espacio de trabajo.';
}

$('#buscar-variable').addEventListener('input', (e) => {
  const q = normalizar(e.target.value.trim());
  for (const d of $('#lista-variables').querySelectorAll('details')) {
    // Antes de la primera búsqueda se recuerda si la tabla estaba abierta, para poder volver
    // a agruparla igual que estaba cuando se borra el texto del buscador.
    if (q && d.dataset.abiertoAntes === undefined) d.dataset.abiertoAntes = String(d.open);
    const tablaCoincide = d.dataset.buscar.includes(q);
    let alguna = false;
    for (const o of d.querySelectorAll('.opcion-variable')) {
      const visible = !q || tablaCoincide || o.dataset.buscar.includes(q);
      o.hidden = !visible;
      alguna ||= visible;
    }
    d.hidden = Boolean(q) && !alguna;
    if (q) {
      d.open = alguna;
    } else if (d.dataset.abiertoAntes !== undefined) {
      d.open = d.dataset.abiertoAntes === 'true';
      delete d.dataset.abiertoAntes;
    }
  }
});

$('#btn-vaciar').addEventListener('click', () => {
  const n = marcadas.size;
  marcadas.clear();
  desagregaciones.clear();
  modosDesagregacion.clear();
  pintarSeleccion(null);
  aviso(`Se desmarcaron ${n} variable(s). Los paquetes cargados siguen disponibles.`);
});

$('#btn-siguiente').addEventListener('click', async () => {
  const boton = $('#btn-siguiente');
  boton.disabled = true;
  progreso(60, 'Calculando variables…');
  try {
    const nuevas = [];
    for (const p of estado.paquetes) {
      const porTabla = new Map();
      for (const m of marcadas.values()) {
        if (m.paqueteId !== p.id) continue;
        if (!porTabla.has(m.tabla)) porTabla.set(m.tabla, []);
        porTabla.get(m.tabla).push(m.variableId);
      }
      if (!porTabla.size) continue;
      const peticiones = [...porTabla].map(([tabla, variables]) => ({
        tabla,
        variables,
        desagregarPor: desagregaciones.get(`${p.id}|${tabla}`) ?? null,
        desagregarEn: modosDesagregacion.get(`${p.id}|${tabla}`) ?? 'filas',
      }));
      for (const r of await calcular(p.id, peticiones, progreso)) nuevas.push(construirSerie(p.estructura, r));
    }
    const agregadas = agregarSeries(nuevas);
    marcadas.clear();
    dlgVariables.close();
    if (agregadas) aviso(`${agregadas} variable(s) agregadas al espacio de trabajo.`, 'exito');
  } catch (err) {
    aviso(err.message, 'error');
    progreso(0, 'No se pudieron calcular las variables.');
  } finally {
    boton.disabled = !marcadas.size;
  }
});

function construirSerie(estructura, resultado) {
  const tabla = estructura.tablas.find((t) => t.clave === resultado.tabla);
  const variable = tabla.variables.find((v) => v.id === resultado.variableId);
  const dim = tabla.dimensiones.find((d) => d.columna === resultado.desagregarPor);
  // La misma variable desagregada en filas y en columnas son dos series distintas: la
  // desagregación lo dice, porque es parte de lo que identifica a una serie guardada.
  const enColumnas = Boolean(dim) && resultado.desagregarEn === 'columnas';
  // La nota metodológica viene del lector del formato; un conteo de registros no la lleva.
  const nota = variable.medida === 'registros' ? '' : (tabla.nota ?? '');
  return {
    id: nuevoId(),
    tipo: 'variable',
    // El asunto de la tabla (o la pregunta de la encuesta) va aparte del nombre de la variable:
    // en la matriz tiene su propia columna y en las descargas, la suya.
    pregunta: variable.pregunta ?? null,
    nombre: variable.nombre + (dim ? ` (por ${dim.etiqueta.toLowerCase()})` : ''),
    // De qué instrumento salió: en el espacio de trabajo pueden convivir variables de varias
    // fuentes y la cifra no significa lo mismo en cada una (conteo censal o estimación).
    siglas: estructura.censo ?? null,
    nivel: tabla.nivel,
    anio: estructura.anio,
    periodo: tabla.periodo,
    fuente: [`INEGI. ${estructura.titulo}. ${estructura.unidadDeAnalisis} ${tabla.clave}: ${tabla.contenido}`, nota].filter(Boolean).join(' '),
    desagregacion: dim ? `${dim.etiqueta}${enColumnas ? ' (en columnas)' : ''}` : null,
    // Columnas propias de la variable: en una encuesta, las respuestas de la pregunta.
    desglose: resultado.desglose ?? null,
    filas: resultado.filas,
    // Los microdatos traen su total agregado calculado sobre todos los registros (un promedio
    // no se obtiene sumando los promedios de cada entidad).
    ...(resultado.resumen ? { resumen: resultado.resumen } : {}),
  };
}

for (const boton of document.querySelectorAll('.nav-seccion')) {
  boton.addEventListener('click', () => mostrarVista(boton.dataset.vista));
}
// La marca vuelve a la portada sin recargar: recargar conservaría el espacio en el que estabas.
$('.marca').addEventListener('click', (e) => { e.preventDefault(); mostrarVista('inicio'); });

const entrada = $('#entrada-zip');
entrada.addEventListener('change', () => { cargarArchivos(entrada.files); entrada.value = ''; });
// Menú «Agregar datos»: las tres maneras de traer datos caben en una sola entrada de la barra,
// con teclado completo (flechas, Inicio/Fin, Esc). Antes eran tres botones compitiendo con los
// otros cinco; aquí la barra solo muestra el punto de entrada y el menú explica cada opción.
const menuAgregar = $('#menu-agregar');
const botonAgregar = $('#btn-agregar');
const opcionesAgregar = () => [...menuAgregar.querySelectorAll('.menu-opcion')].filter((b) => !b.hidden);

function abrirMenuAgregar(abrir, conFoco = false) {
  botonAgregar.setAttribute('aria-expanded', String(abrir));
  menuAgregar.hidden = !abrir;
  if (abrir) cerrarAyuda();
  if (conFoco) (abrir ? opcionesAgregar()[0] : botonAgregar)?.focus();
}

botonAgregar.addEventListener('click', () => abrirMenuAgregar(menuAgregar.hidden));
botonAgregar.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  abrirMenuAgregar(true, true);
});
// Elegir una opción cierra el menú; su propio manejador (cargar ZIP, más variables…) sigue corriendo.
menuAgregar.addEventListener('click', () => abrirMenuAgregar(false));
menuAgregar.addEventListener('keydown', (e) => {
  const opciones = opcionesAgregar();
  const i = opciones.indexOf(document.activeElement);
  const destino = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: opciones.length - 1 }[e.key];
  if (destino === undefined) return;
  e.preventDefault();
  opciones[(destino + opciones.length) % opciones.length]?.focus();
});
// Al salir del menú (Tab, clic fuera o Esc) se cierra: lo que no se está usando no ocupa pantalla.
menuAgregar.addEventListener('focusout', (e) => {
  if (!menuAgregar.contains(e.relatedTarget) && e.relatedTarget !== botonAgregar) abrirMenuAgregar(false);
});
document.addEventListener('click', (e) => {
  if (!menuAgregar.hidden && !e.target.closest('.menu-contenedor')) abrirMenuAgregar(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !menuAgregar.hidden) abrirMenuAgregar(false, true);
});

$('#btn-otro-zip').addEventListener('click', () => pedirArchivos());
$('#btn-mas-variables').addEventListener('click', () => abrirSeleccion());
const zona = $('#zona-carga');
// Con la zona bloqueada el <input> está deshabilitado, así que el clic no abriría nada: en vez
// de no pasar nada, se dice qué falta.
zona.addEventListener('click', (e) => {
  if (estado.fuente) return;
  e.preventDefault();
  aviso('Primero elige la fuente: ¿censo o encuesta? Y, si es censo, ¿estatal o federal?', 'error');
  $('#opciones-clase').querySelector('.opcion-fuente')?.focus();
});
for (const ev of ['dragenter', 'dragover']) zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add('activa'); });
for (const ev of ['dragleave', 'drop']) zona.addEventListener(ev, () => zona.classList.remove('activa'));
zona.addEventListener('drop', (e) => { e.preventDefault(); cargarArchivos(e.dataTransfer.files); });
// Soltar un ZIP en cualquier parte de la página (también en el espacio de trabajo)
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { if (!e.target.closest('#zona-carga')) { e.preventDefault(); cargarArchivos(e.dataTransfer.files); } });

// ---------------------------------------------------------------------------
// Espacio de trabajo
// ---------------------------------------------------------------------------
// El texto buscable de una serie no cambia después de crearla: se normaliza una sola vez.
const buscables = new WeakMap();
const buscableDe = (s) => {
  let t = buscables.get(s);
  if (t === undefined) buscables.set(s, t = normalizar(`${s.nombre} ${s.pregunta ?? ''} ${s.siglas ?? ''} ${s.nivel} ${s.anio ?? ''} ${s.fuente ?? ''} ${s.formula ?? ''}`));
  return t;
};

/** Series que pasan el filtro del buscador del espacio de trabajo. */
function seriesVisibles() {
  const q = normalizar(estado.filtro.trim());
  return q ? estado.series.filter((s) => buscableDe(s).includes(q)) : estado.series;
}

/**
 * Las acciones que operan sobre las variables marcadas (tabla, indicador, guardar) se apagan
 * mientras no haya selección, pero siguen visibles y explicando en su globo qué falta: un botón
 * que desaparece no enseña nada, y uno `disabled` ni siquiera recibe el ratón para explicarse.
 * Por eso se marcan con aria-disabled y al pulsarlas avisan (exigirSeleccion).
 */
const AYUDA_ACCIONES = {
  '#btn-tabla': [
    'Arma con las variables seleccionadas una tabla en formato ancho (una fila por entidad) y la descarga en Excel o CSV.',
    'Primero marca variables con las casillas de la tabla: con ellas se arma la tabla ancha.',
  ],
  '#btn-indicador': [
    'Combina las variables seleccionadas con una fórmula. Se nombran A, B, C… en el orden en que las marcaste; con una basta (A.mujeres / A.total * 100).',
    'Primero marca con sus casillas las variables que entran en la fórmula; con una basta (A.mujeres / A.total * 100).',
  ],
  '#btn-guardar': [
    'Guarda las variables seleccionadas en la base de datos para reutilizarlas desde cualquier sesión.',
    'Primero marca las variables que quieres guardar en la base de datos.',
  ],
};

/** Muestra el espacio activo y marca su sección en el encabezado, con lo que hay en cada uno. */
function pintarNavegacion() {
  for (const vista of VISTAS) {
    $(`#vista-${vista}`).hidden = estado.vista !== vista;
    const boton = $(`#nav-${vista}`);
    if (estado.vista === vista) boton.setAttribute('aria-current', 'page');
    else boton.removeAttribute('aria-current');
  }
  for (const [selector, n] of [['#nav-cuenta-trabajo', estado.series.length], ['#nav-cuenta-matriz', estado.evaluaciones.length]]) {
    const cuenta = $(selector);
    cuenta.hidden = !n;
    cuenta.textContent = String(n);
  }
}

function pintarAcciones(n) {
  for (const [selector, [conSeleccion, sinSeleccion]] of Object.entries(AYUDA_ACCIONES)) {
    const boton = $(selector);
    boton.setAttribute('aria-disabled', String(!n));
    boton.dataset.ayuda = n ? conSeleccion : sinSeleccion;
  }
  $('#barra-rotulo').textContent = n ? `Con ${n} variable${n > 1 ? 's' : ''}` : 'Con lo seleccionado';
}

function pintarTrabajo() {
  const hay = estado.series.length > 0;
  pintarNavegacion();
  $('#btn-mas-variables').hidden = !estado.paquetes.length;
  // La fuente activa gobierna lo que se puede cargar desde aquí: se dice y se puede cambiar.
  const fuente = fuentePorId(estado.fuente);
  $('#fuente-activa').hidden = !fuente;
  if (fuente) {
    const abiertos = paquetesDeFuente(fuente).length;
    $('#fuente-activa-texto').textContent = `Fuente: ${fuente.siglas ?? fuente.nombre}`
      + ` · unidad de análisis: ${fuente.unidadCorta}`
      + (abiertos ? ` · ${abiertos} paquete(s) abierto(s)` : '');
  }
  // Quien entra solo a evaluar un indicador no necesita el buscador ni la leyenda de códigos,
  // ni las acciones que operan sobre variables que todavía no existen.
  $('#buscar-serie').hidden = !hay;
  $('#leyenda-trabajo').hidden = !hay;
  $('#btn-descargar').hidden = !hay;
  $('.barra-seleccion').hidden = !hay;
  pintarEvaluaciones();
  const tabla = $('#tabla-trabajo');
  for (const tb of tabla.querySelectorAll('tbody')) tb.remove();
  const visibles = seriesVisibles();
  // Solo se muestran las columnas de componentes que alguna variable visible trae con datos.
  const comps = componentesPresentes(visibles);
  // El nombre de cada columna lo pone la serie: las clásicas (Total, Hombres, Mujeres) o las
  // respuestas de la pregunta cuando viene de una encuesta (Sí, No, Mucha confianza…).
  const etiquetas = etiquetasComponentes(visibles);
  const nColumnas = 6 + comps.length + 1;
  $('#encabezado-trabajo').replaceChildren(
    el('th', { class: 'col-check' }, $('#check-todas')),
    el('th', {}, 'Variable'), el('th', { class: 'col-pregunta' }, 'Pregunta'),
    el('th', {}, 'Nivel'), el('th', {}, 'Año'), el('th', {}, 'Estado/Institución'),
    ...comps.map((c) => el('th', { class: 'num' }, etiquetas[c] ?? c)),
    el('th', { class: 'col-accion', 'aria-label': 'Eliminar' }));
  visibles.forEach((s) => tabla.append(cuerpoSerie(s, comps)));
  if (!visibles.length) {
    tabla.append(el('tbody', {}, el('tr', {}, el('td', { colspan: nColumnas, class: 'vacio' },
      hay ? 'Ninguna variable coincide con la búsqueda.'
        : `Aún no hay variables. Con «Agregar datos» cargas un ZIP ${fuente ? `del ${fuente.siglas ?? 'INEGI'}` : 'del INEGI'}, traes variables de los paquetes abiertos o capturas cifras a mano.`))));
  }
  const n = estado.seleccion.length;
  pintarAcciones(n);
  // La casilla de cabecera actúa sobre lo que se está viendo, no sobre lo que el filtro oculta.
  const visiblesSeleccionadas = visibles.filter((s) => estado.seleccion.includes(s.id)).length;
  $('#check-todas').checked = visibles.length > 0 && visiblesSeleccionadas === visibles.length;
  $('#check-todas').indeterminate = visiblesSeleccionadas > 0 && visiblesSeleccionadas < visibles.length;
  const filtrando = visibles.length !== estado.series.length;
  $('#ayuda-seleccion').textContent = (filtrando ? `Se muestran ${visibles.length} de ${estado.series.length} variables. ` : '') + (n
    ? `${n} seleccionada(s)${filtrando ? ', incluidas las ocultas por la búsqueda' : ''}. En «Crear indicador» se nombran con las letras que aparecen junto a cada variable.`
    : 'Selecciona variables con las casillas para crear tablas, indicadores, descargar o guardar.');
  marcarDesplazamiento();
}

/**
 * La columna de acciones va anclada al borde derecho (CSS). Su sombra solo se dibuja cuando
 * queda tabla por recorrer: sin desplazamiento, la columna se ve como cualquier otra.
 */
const contenedorTrabajo = $('#tabla-trabajo').closest('.tabla-contenedor');
function marcarDesplazamiento() {
  const { scrollLeft, scrollWidth, clientWidth } = contenedorTrabajo;
  contenedorTrabajo.classList.toggle('desplazada', scrollWidth - clientWidth - scrollLeft > 1);
}
contenedorTrabajo.addEventListener('scroll', marcarDesplazamiento, { passive: true });
addEventListener('resize', marcarDesplazamiento);

$('#buscar-serie').addEventListener('input', (e) => {
  estado.filtro = e.target.value;
  pintarTrabajo();
});

function cuerpoSerie(s, comps) {
  const nColumnas = comps.length + 7; // casilla, variable, pregunta, nivel, año, unidad … y la de acciones
  const tbody = el('tbody');
  const pos = estado.seleccion.indexOf(s.id);
  const abierta = estado.abiertas.has(s.id);
  const completo = nombreCompleto(s);
  const check = el('input', { type: 'checkbox', checked: pos >= 0, 'aria-label': `Seleccionar ${completo}` });
  check.addEventListener('change', () => {
    estado.seleccion = check.checked ? [...estado.seleccion, s.id] : estado.seleccion.filter((x) => x !== s.id);
    guardarCache();
    pintarTrabajo();
  });
  // Un mapa por categoría solo tiene sentido con pocas categorías (no, p. ej., una por institución).
  const tieneEntidades = s.nivel === 'Estatal' && s.filas.some((f) => ENTIDADES[f.clave])
    && new Set(s.filas.map((f) => f.categoria ?? '')).size <= MAX_CATEGORIAS_MAPA;
  const quitar = el('button', { type: 'button', class: 'boton-icono eliminar', title: `Eliminar «${completo}» del espacio de trabajo`, 'aria-label': `Eliminar ${completo}` });
  quitar.addEventListener('click', () => {
    estado.series = estado.series.filter((x) => x.id !== s.id);
    estado.seleccion = estado.seleccion.filter((x) => x !== s.id);
    guardarCache();
    pintarTrabajo();
  });
  const etiquetaTipo = s.origen === 'bd' ? ['guardada', 'Guardada'] : s.tipo === 'indicador' ? ['indicador', 'Indicador'] : s.tipo === 'manual' ? ['manual', 'Manual'] : null;
  // De la fuente se muestra hasta la clave de tabla; el texto completo va en el título y en las descargas.
  const fuenteCorta = s.tipo === 'variable' ? s.fuente?.split(':')[0] : s.fuente;
  const meta = [s.desagregacion && `Desagregada por ${s.desagregacion.toLowerCase()}`, s.formula && `Fórmula: ${s.formula}`, fuenteCorta].filter(Boolean).join(' · ');
  // La fila de la tarjeta muestra el total agregado; un indicador calculado solo sobre el total no tiene más filas.
  const soloTotal = s.filas.length === 1 && s.filas[0].clave === 'TOTAL';
  // Cuando la única observación es el total —una tabla federal cuya unidad es el total nacional—
  // no hay nada que desplegar: la tarjeta ya muestra esa cifra. Si la fila trae categoría (la
  // tabla se desagregó), el detalle sí dice algo que la tarjeta no.
  const sinDetalle = s.filas.length === 1 && !s.filas[0].categoria
    && (soloTotal || s.filas[0].unidad === etiquetaTotal(s.nivel));
  // Un indicador calculado solo sobre el total no tiene filas que mostrar, pero sí una definición:
  // qué variable es cada letra de la fórmula. Las letras no se comparten entre indicadores.
  const alternar = el('button', { type: 'button', class: 'mini', 'aria-expanded': String(abierta) },
    `${abierta ? '▾ Ocultar' : '▸ Ver'} ${sinDetalle ? 'definición' : `${s.filas.length} valor(es)`}`);
  alternar.addEventListener('click', () => {
    abierta ? estado.abiertas.delete(s.id) : estado.abiertas.add(s.id);
    pintarTrabajo();
  });
  const resumen = resumenDe(s);
  const celdaTotal = (c) => {
    const td = celdaValor(resumen[c]);
    td.classList.add('total-serie');
    td.title = soloTotal ? 'Indicador calculado sobre el total agregado'
      : s.filas.length === 1 ? `Único valor: ${s.filas[0].unidad}`
        : `Total agregado de las ${s.filas.length} observaciones`;
    return td;
  };
  tbody.append(el('tr', { class: `serie-cabecera${pos >= 0 ? ' seleccionada' : ''}` },
    el('td', { class: 'col-check' }, check),
    el('td', {},
      pos >= 0 ? el('span', { class: 'letras' }, el('b', {}, LETRAS[pos] ?? '?')) : null,
      el('span', { class: 'serie-nombre', title: completo }, s.nombre),
      // De qué fuente salió la variable: con dos instrumentos abiertos a la vez es lo que
      // distingue un conteo censal de una estimación de encuesta.
      s.siglas && el('span', { class: 'etiqueta-tipo fuente', title: fuentePorId(s.siglas)?.nombre ?? s.siglas }, s.siglas),
      etiquetaTipo && el('span', { class: `etiqueta-tipo ${etiquetaTipo[0]}` }, etiquetaTipo[1]),
      el('span', { class: 'serie-meta', title: s.fuente ?? '' }, recortar(meta, 220))),
    // El asunto de la tabla, en su propia columna: se repite en todas las variables de la misma
    // tabla, así que dentro del nombre solo hacía larguísima cada fila. Completo, en el título.
    el('td', { class: 'col-pregunta', title: s.pregunta ?? '' },
      s.pregunta ? el('span', { class: 'pregunta-texto' }, recortar(s.pregunta, 220)) : el('span', { class: 'sin-dato' }, '—')),
    el('td', {}, s.nivel),
    el('td', {}, s.anio ?? '—'),
    el('td', {},
      el('div', { class: 'serie-acciones izq' },
        (!sinDetalle || s.letras?.length) && alternar,
        tieneEntidades && el('button', { type: 'button', class: 'mini', onclick: () => abrirMapa(s) }, 'Mapa')),
      el('span', { class: 'serie-meta' }, soloTotal ? 'Calculado sobre el total agregado' : `Total: ${etiquetaTotal(s.nivel)}`)),
    ...comps.map((c) => celdaTotal(c)),
    el('td', { class: 'col-accion' }, quitar)));
  if (abierta && s.letras?.length) {
    // Nombre completo de cada letra, sin recortar: es lo que da sentido a la fórmula.
    tbody.append(el('tr', { class: 'fila-definicion' }, el('td'),
      el('td', { colspan: nColumnas - 2 },
        el('p', { class: 'definicion-titulo' }, 'Fórmula: ', el('code', {}, s.formula)),
        el('ul', { class: 'definicion-letras' }, s.letras.map((c) => el('li', {},
          el('b', {}, c.letra), ' = ', c.nombre,
          el('span', { class: 'serie-meta' }, [c.nivel, c.anio].filter(Boolean).join(' · ')))))),
      el('td', { class: 'col-accion' })));
  }
  if (abierta && !sinDetalle) {
    const limite = estado.completas.has(s.id) ? Infinity : FILAS_VISIBLES;
    for (const f of s.filas.slice(0, limite)) {
      tbody.append(el('tr', { class: 'fila-valor' }, el('td'), el('td'), el('td'), el('td'), el('td'),
        el('td', {}, f.unidad, f.categoria ? el('span', { class: 'serie-meta categoria' }, f.categoria) : null),
        ...comps.map((c) => celdaValor(f[c])), el('td', { class: 'col-accion' })));
    }
    if (s.filas.length > limite) {
      const mas = el('button', { type: 'button', class: 'enlace' }, `Mostrar las ${s.filas.length} filas`);
      mas.addEventListener('click', () => { estado.completas.add(s.id); pintarTrabajo(); });
      tbody.append(el('tr', { class: 'mas-filas' },
        el('td', { colspan: nColumnas - 1 }, `Se muestran ${limite} de ${s.filas.length}. `, mas),
        el('td', { class: 'col-accion' })));
    }
  }
  return tbody;
}

$('#check-todas').addEventListener('change', (e) => {
  const ids = seriesVisibles().map((s) => s.id);
  estado.seleccion = e.target.checked
    ? [...estado.seleccion, ...ids.filter((id) => !estado.seleccion.includes(id))]
    : estado.seleccion.filter((id) => !ids.includes(id));
  guardarCache();
  pintarTrabajo();
});

function exigirSeleccion(minimo = 1) {
  if (estado.seleccion.length >= minimo) return seleccionadas();
  aviso('Primero selecciona al menos una variable con su casilla.', 'error');
  return null;
}

// ---------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------
const comun = (valores) => (new Set(valores).size === 1 ? valores[0] : null);

/**
 * Todas las series son estatales con valores por entidad (requisito para calcular por entidad).
 * Se exige el nivel: las claves de institución federal (10–32) coinciden con claves de entidad.
 */
const porEntidadDisponible = (series) => series.every((s) => s.nivel === 'Estatal' && s.filas.some((f) => ENTIDADES[f.clave]));

/** Calcula el indicador con las opciones del diálogo. Lanza ErrorFormula si la fórmula no es válida. */
function calcularDesdeDialogo() {
  const series = seleccionadas().slice(0, LETRAS.length);
  const entradas = Object.fromEntries(series.map((s, i) => [LETRAS[i], s]));
  const formula = $('#indicador-formula').value.trim();
  const nivel = comun(series.map((s) => s.nivel)) ?? 'Mixto';
  // Siempre se calcula sobre el total agregado de cada variable (y los subtotales de hombres y mujeres).
  const resumen = calcularIndicadorTotal(formula, entradas);
  const porEntidad = $('#indicador-por-entidad').checked && porEntidadDisponible(series);
  const filas = porEntidad
    ? calcularIndicador(formula, entradas)
    : [{ clave: 'TOTAL', unidad: etiquetaTotal(nivel), categoria: '', ...resumen }];
  // El indicador hereda las columnas de sus variables: con series de encuesta se calcula por
  // respuesta (Sí, No…) igual que con los censos se calcula por sexo.
  const desglose = [...new Map(series.flatMap((s) => s.desglose ?? []).map((d) => [d.clave, d])).values()];
  return { series, formula, nivel, resumen, porEntidad, filas, desglose: desglose.length ? desglose : null };
}

function previsualizarIndicador() {
  const previa = $('#indicador-previa');
  previa.replaceChildren();
  $('#indicador-error').textContent = '';
  if (!$('#indicador-formula').value.trim()) return null;
  try {
    const r = calcularDesdeDialogo();
    const filas = [{ unidad: `${etiquetaTotal(r.nivel)} (total agregado)`, ...r.resumen }, ...(r.porEntidad ? r.filas.slice(0, 5) : [])];
    // Solo los componentes que el indicador produce: sin desglose por sexo no se pintan sus columnas.
    const comps = componentesPresentes([{ filas, resumen: r.resumen, tipo: 'indicador', desglose: r.desglose }]);
    const etiquetas = etiquetasComponentes(r.series);
    const tabla = el('table', { class: 'tabla-datos' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Vista previa'), ...comps.map((c) => el('th', { class: 'num' }, etiquetas[c] ?? c)))),
      el('tbody', {}, filas.map((f) => el('tr', {}, el('td', {}, f.unidad + (f.categoria ? ` · ${f.categoria}` : '')), ...comps.map((c) => celdaValor(f[c]))))));
    previa.append(el('div', { class: 'tabla-contenedor tabla-modal' }, tabla));
    return r;
  } catch (err) {
    $('#indicador-error').textContent = err.message;
    return null;
  }
}

/** Escribe un componente donde está el cursor de la fórmula y deja el foco ahí mismo. */
function insertarEnFormula(token) {
  const campo = $('#indicador-formula');
  const ini = campo.selectionStart ?? campo.value.length;
  campo.setRangeText(token, ini, campo.selectionEnd ?? ini, 'end');
  campo.focus();
  previsualizarIndicador();
}

const COLUMNAS_A_LA_VISTA = 10;

/**
 * Fichas con las columnas de una variable (Total, Mujeres, Amonestación pública…). Se escriben
 * solas en la fórmula al pulsarlas: nadie tiene por qué adivinar la clave de una columna.
 */
function fichasDeColumnas(letra, columnas, etiquetas) {
  const ficha = (c) => {
    const token = `${letra}.${c}`;
    const etiqueta = etiquetas[c] ?? c;
    return el('li', {}, el('button', {
      type: 'button', class: 'mini ficha-columna', 'data-token': token,
      title: `Escribir ${token} en la fórmula`, 'aria-label': `Escribir ${token}, ${etiqueta}, en la fórmula`,
    }, etiqueta, el('code', {}, token)));
  };
  const fichas = columnas.map(ficha);
  // Una tabla de censo puede traer decenas de categorías: se muestran las primeras y el resto
  // queda a un clic, para que el diálogo siga siendo legible. Esconder una sola no vale la pena.
  const ocultas = fichas.length > COLUMNAS_A_LA_VISTA + 1 ? fichas.length - COLUMNAS_A_LA_VISTA : 0;
  const lista = el('ul', { class: 'columnas-serie' }, ocultas ? fichas.slice(0, COLUMNAS_A_LA_VISTA) : fichas);
  if (ocultas) {
    lista.append(el('li', {}, el('details', { class: 'ayuda mas-columnas' },
      el('summary', {}, `${ocultas} columnas más`),
      el('ul', { class: 'columnas-serie' }, fichas.slice(COLUMNAS_A_LA_VISTA)))));
  }
  return lista;
}

/** Ajusta la plantilla de porcentaje por columna a lo que trae la variable A. */
function plantillaDeColumna(columnas, etiquetas) {
  const li = $('#plantilla-columna');
  // Sin total no hay porcentaje; con él se prefiere «mujeres», y si no, la primera columna.
  const elegida = !columnas.includes('total') ? null
    : columnas.includes('mujeres') ? 'mujeres'
      : columnas.find((c) => c !== 'total');
  li.hidden = !elegida;
  if (!elegida) return;
  const formula = `A.${elegida} / A.total * 100`;
  const etiqueta = etiquetas[elegida] ?? elegida;
  const boton = li.firstElementChild;
  boton.dataset.formula = formula;
  boton.dataset.nombre = `Porcentaje de ${etiqueta.toLowerCase()} en A`;
  boton.replaceChildren(`Porcentaje de ${recortar(etiqueta.toLowerCase(), 28)}`, el('code', {}, formula));
}

$('#btn-indicador').addEventListener('click', () => {
  const series = exigirSeleccion();
  if (!series) return;
  if (series.length > LETRAS.length) return aviso(`Un indicador admite hasta ${LETRAS.length} variables.`, 'error');
  // Las columnas de cada variable (sexos, respuestas de una pregunta, categorías de una tabla)
  // se ofrecen como fichas: así se construye «A.amonestacion_publica / A.total * 100» sin teclear.
  const etiquetas = etiquetasComponentes(series);
  const porLetra = series.map(columnasConDatos);
  $('#indicador-letras').replaceChildren(...series.map((s, i) => el('li', {},
    el('b', {}, LETRAS[i]), el('div', { class: 'letra-detalle' },
      el('span', {}, `${nombreCompleto(s)} (${s.nivel}${s.anio ? `, ${s.anio}` : ''})`),
      porLetra[i].length > 1 ? fichasDeColumnas(LETRAS[i], porLetra[i], etiquetas) : null))));
  $('#indicador-columnas-ayuda').hidden = !porLetra.some((c) => c.length > 1);
  plantillaDeColumna(porLetra[0], etiquetas);
  $('#form-indicador').reset();
  const disponible = porEntidadDisponible(series);
  $('#indicador-por-entidad').disabled = !disponible;
  $('#indicador-por-entidad-ayuda').textContent = disponible
    ? '(permite ver el indicador en el mapa)'
    : '(disponible cuando todas las variables tienen valores por entidad federativa)';
  previsualizarIndicador();
  $('#dlg-indicador').showModal();
});
// Las fichas de columnas escriben su componente donde esté el cursor.
$('#indicador-letras').addEventListener('click', (e) => {
  const ficha = e.target.closest('button[data-token]');
  if (ficha) insertarEnFormula(ficha.dataset.token);
});
// Plantillas: escriben la fórmula (y un nombre, si está vacío) y muestran la vista previa.
$('#indicador-plantillas').addEventListener('click', (e) => {
  const boton = e.target.closest('button[data-formula]');
  if (!boton) return;
  $('#indicador-formula').value = boton.dataset.formula;
  $('#indicador-formula').setSelectionRange(boton.dataset.formula.length, boton.dataset.formula.length);
  if (!$('#indicador-nombre').value.trim()) $('#indicador-nombre').value = boton.dataset.nombre;
  // La participación por entidad solo tiene sentido con el cálculo por entidad activado.
  if (/suma\(|promedio\(|min\(|max\(/.test(boton.dataset.formula) && !$('#indicador-por-entidad').disabled) {
    $('#indicador-por-entidad').checked = true;
  }
  previsualizarIndicador();
  $('#indicador-formula').focus();
});
$('#indicador-formula').addEventListener('input', previsualizarIndicador);
$('#indicador-por-entidad').addEventListener('change', previsualizarIndicador);
$('#form-indicador').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'crear') return;
  e.preventDefault();
  const r = previsualizarIndicador();
  if (!r) return void ($('#indicador-error').textContent ||= 'Escribe una fórmula.');
  agregarSeries([{
    id: nuevoId(),
    tipo: 'indicador',
    // Un indicador no sale de una tabla: no tiene pregunta, su nombre lo escribe quien lo crea.
    pregunta: null,
    nombre: $('#indicador-nombre').value.trim(),
    nivel: r.nivel,
    anio: comun(r.series.map((s) => s.anio ?? null)),
    periodo: comun(r.series.map((s) => s.periodo ?? null)),
    fuente: `Indicador calculado con ${r.series.map((s, i) => `${LETRAS[i]} = ${nombreCompleto(s)}`).join('; ')}`.slice(0, 1000),
    // Las letras solo valen dentro de este indicador: se guarda a qué variable corresponde cada
    // una para poder mostrarlo después (en otro indicador, la "A" puede ser otra variable).
    letras: r.series.map((s, i) => ({ letra: LETRAS[i], nombre: nombreCompleto(s), nivel: s.nivel, anio: s.anio ?? null })),
    formula: r.formula,
    desagregacion: r.porEntidad ? comun(r.series.map((s) => s.desagregacion ?? null)) : null,
    desglose: r.desglose,
    filas: r.filas,
    resumen: r.resumen,
  }]);
  $('#dlg-indicador').close();
});

// ---------------------------------------------------------------------------
// Información capturada manualmente
// ---------------------------------------------------------------------------
$('#btn-manual').addEventListener('click', () => {
  $('#form-manual').reset();
  $('#manual-anio').value = new Date().getFullYear();
  $('#manual-error').textContent = '';
  $('#dlg-manual').showModal();
});
$('#btn-rellenar').addEventListener('click', () => {
  $('#manual-nivel').value = 'Estatal';
  $('#manual-valores').value = Object.values(ENTIDADES).map((n) => `${n}, `).join('\n');
  $('#manual-valores').focus();
});

$('#form-manual').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'agregar') return;
  e.preventDefault();
  const nivel = $('#manual-nivel').value;
  const { filas, errores } = interpretarManual($('#manual-valores').value, nivel);
  if (errores.length || !filas.length) {
    $('#manual-error').textContent = errores.slice(0, 4).join(' ') || 'Captura al menos una fila con valores.';
    return;
  }
  const anio = Number($('#manual-anio').value) || null;
  agregarSeries([{
    id: nuevoId(), tipo: 'manual', pregunta: null, nombre: $('#manual-nombre').value.trim(), nivel, anio, periodo: null,
    fuente: $('#manual-fuente').value.trim() || 'Captura manual', desagregacion: null, filas,
  }]);
  $('#dlg-manual').close();
});

// ---------------------------------------------------------------------------
// Tabla ancha y descargas
// ---------------------------------------------------------------------------
const nombreArchivo = (base, ext) => `${base}-${fechaArchivo()}.${ext}`;
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Baja unas filas como CSV o como Excel, con el nombre y la hoja que le correspondan. */
const descargarTabla = (filas, base, hoja, formato) => (formato === 'csv'
  ? descargar(nombreArchivo(base, 'csv'), aCsv(filas), 'text/csv;charset=utf-8')
  : descargar(nombreArchivo(base, 'xlsx'), new Blob([aXlsx(filas, zipSync, hoja)], { type: MIME_XLSX })));
let filasTabla = [];

$('#btn-tabla').addEventListener('click', () => {
  const series = exigirSeleccion();
  if (!series) return;
  filasTabla = filasAnchas(series);
  const [enc, ...cuerpo] = filasTabla;
  const tabla = el('table', { class: 'tabla-datos' },
    // El nombre completo va dentro de un span (la hoja de estilos lo acota para que un
    // encabezado de veinte líneas no se coma la ventana) y también como título emergente.
    el('thead', {}, el('tr', {}, enc.map((h, i) => el('th', { class: i > 2 ? 'num' : '', title: h }, el('span', {}, h))))),
    el('tbody', {}, cuerpo.slice(0, 1000).map((f) => el('tr', { class: 'fila-valor' },
      f.map((v, i) => el('td', { class: i > 2 ? 'num' : '' }, typeof v === 'number' ? new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(v) : v))))));
  $('#tabla-ancha').replaceChildren(tabla);
  if (cuerpo.length > 1000) $('#tabla-ancha').append(el('p', { class: 'vacio' }, `Se muestran 1000 de ${cuerpo.length} filas; la descarga incluye todas.`));
  $('#dlg-tabla').showModal();
});
$('#btn-tabla-csv').addEventListener('click', () => descargarTabla(filasTabla, 'tabla', 'Tabla', 'csv'));
$('#btn-tabla-xlsx').addEventListener('click', () => descargarTabla(filasTabla, 'tabla', 'Tabla', 'xlsx'));

$('#btn-descargar').addEventListener('click', () => {
  $('#form-descargar').alcance.value = estado.seleccion.length ? 'seleccion' : 'todas';
  $('#dlg-descargar').showModal();
});
$('#form-descargar').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'descargar') return;
  const f = e.target;
  const series = f.alcance.value === 'seleccion' ? seleccionadas() : estado.series;
  if (!series.length) {
    e.preventDefault();
    return aviso('No hay variables seleccionadas.', 'error');
  }
  descargarTabla(filasLargas(series), 'resultados-inegi', 'Resultados', f.formato.value);
});

// ---------------------------------------------------------------------------
// Evaluación de viabilidad de indicadores (cuestionario de los diez criterios → matriz)
// ---------------------------------------------------------------------------
const formEvaluacion = $('#form-evaluacion');
let evaluacionEnEdicion = null; // id de la evaluación que se edita; null si es nueva
let siguienteEjemplo = 0;

/** Arma el cuestionario una sola vez a partir de los criterios de la metodología. */
function construirCuestionario() {
  $('#evaluacion-criterios').replaceChildren(...CRITERIOS.map((c) => el('fieldset', { class: 'criterio' },
    el('legend', {}, `${c.clave}. ${c.nombre}`),
    el('p', { class: 'criterio-pregunta' }, c.pregunta),
    el('div', { class: 'escala' }, ESCALA.map((e) => el('label', { class: 'opcion-escala', title: e.descripcion },
      el('input', { type: 'radio', name: c.clave, value: String(e.valor) }),
      el('span', {}, e.etiqueta),
      el('b', {}, String(e.valor))))),
    el('label', { class: 'etiqueta evidencia' }, 'Evidencia y argumentación',
      el('textarea', { class: 'campo', name: `ev_${c.clave}`, rows: '2', maxlength: '1000', placeholder: 'Qué se revisó y por qué se asignó esa calificación' })),
    el('details', { class: 'ayuda' },
      el('summary', {}, 'Qué evalúa este criterio'),
      el('p', {}, c.definicion),
      c.apoyo ? el('ul', {}, c.apoyo.map((a) => el('li', {}, a))) : null))));
  $('#evaluacion-escala').replaceChildren(...ESCALA.map((e) => el('li', {},
    el('b', {}, `${e.valor} · ${e.etiqueta}. `), `${e.resumen} ${e.descripcion}`)));
  $('#evaluacion-cita').textContent = `Criterios tomados de: ${CITA} Documento de carácter preliminar, no aprobado por el Comité Coordinador.`;
}

/** Celda de la matriz: la puntuación del criterio, o un guion si aún no se responde. */
const celdaPuntos = (valor) => (esCalificacion(valor)
  ? el('td', { class: `num puntos p${valor}`, title: ESCALA.find((e) => e.valor === valor).resumen }, String(valor))
  : el('td', { class: 'num puntos' }, el('span', { class: 'codigo', title: 'Sin responder' }, '—')));

function leerFormulario() {
  const respuestas = {};
  const evidencias = {};
  for (const c of CRITERIOS) {
    const marcado = formEvaluacion.elements[c.clave].value;
    if (marcado !== '') respuestas[c.clave] = Number(marcado);
    const texto = formEvaluacion.elements[`ev_${c.clave}`].value.trim();
    if (texto) evidencias[c.clave] = texto;
  }
  return {
    nombre: $('#evaluacion-nombre').value.trim(),
    anio: Number($('#evaluacion-anio').value) || null,
    fuente: $('#evaluacion-fuente').value.trim(),
    formula: $('#evaluacion-formula').value.trim(),
    respuestas,
    evidencias,
  };
}

function escribirFormulario(evaluacion) {
  formEvaluacion.reset(); // deja todos los botones sin marcar antes de poner los de esta evaluación
  $('#evaluacion-nombre').value = evaluacion.nombre ?? '';
  $('#evaluacion-anio').value = evaluacion.anio ?? '';
  $('#evaluacion-fuente').value = evaluacion.fuente ?? '';
  $('#evaluacion-formula').value = evaluacion.formula ?? '';
  for (const c of CRITERIOS) {
    const valor = evaluacion.respuestas?.[c.clave];
    if (esCalificacion(valor)) formEvaluacion.elements[c.clave].value = String(valor);
    formEvaluacion.elements[`ev_${c.clave}`].value = evaluacion.evidencias?.[c.clave] ?? '';
  }
  actualizarPrevia();
}

/** Encabezado de la matriz: una columna por criterio, más el puntaje y la viabilidad. */
const encabezadoMatriz = (titulo) => [
  el('th', {}, 'Indicador'),
  ...CRITERIOS.map((c) => el('th', { class: 'num', title: titulo(c) }, c.clave)),
  el('th', { class: 'num' }, 'Puntaje'),
  el('th', { class: 'num' }, 'Viabilidad'),
];

/** Las celdas de calificación de un indicador. Sin los diez criterios no hay porcentaje. */
const celdasMatriz = (respuestas) => [
  ...CRITERIOS.map((c) => celdaPuntos(respuestas?.[c.clave])),
  el('td', { class: 'num' }, `${puntajeTotal(respuestas)} de ${PUNTAJE_MAXIMO}`),
  el('td', { class: 'num viabilidad' }, estaCompleta(respuestas) ? `${porcentajeViabilidad(respuestas)}%` : '—'),
];

/** La fila de la matriz se rellena sola conforme se responde el cuestionario. */
function actualizarPrevia() {
  const ev = leerFormulario();
  const respondidos = criteriosRespondidos(ev.respuestas);
  const completa = respondidos === CRITERIOS.length;
  $('#evaluacion-previa').replaceChildren(el('div', { class: 'tabla-contenedor tabla-modal' },
    el('table', { class: 'tabla-datos tabla-matriz' },
      el('thead', {}, el('tr', {}, encabezadoMatriz((c) => c.nombre))),
      el('tbody', {}, el('tr', { class: 'fila-valor' },
        el('td', {}, ev.nombre || el('span', { class: 'codigo' }, 'Indicador sin nombre')),
        ...celdasMatriz(ev.respuestas))))));
  $('#evaluacion-contador').textContent = completa
    ? `Los ${CRITERIOS.length} criterios están respondidos`
    : `${respondidos} de ${CRITERIOS.length} criterios respondidos`;
  $('#btn-guardar-evaluacion').disabled = !completa;
}

/** Si hay una sola variable seleccionada, se proponen su nombre, año y fuente. */
function sugerirDesdeSeleccion() {
  const [serie, ...resto] = seleccionadas();
  if (!serie || resto.length) return nuevaEvaluacion();
  // Un indicador del espacio de trabajo llega con su fórmula: la actividad la pide junto a la calificación.
  return { ...nuevaEvaluacion(), nombre: nombreCompleto(serie), anio: serie.anio ?? null, fuente: serie.fuente ?? '', formula: serie.formula ?? '' };
}

/** Carga una evaluación en el cuestionario; `edita` distingue corregir una de la matriz. */
function cargarEvaluacion(evaluacion, edita = false) {
  evaluacionEnEdicion = edita ? evaluacion.id : null;
  $('#evaluacion-error').textContent = '';
  escribirFormulario(evaluacion);
  $('#btn-guardar-evaluacion').textContent = edita ? 'Guardar cambios' : 'Agregar a la matriz';
}

function abrirEvaluacion(evaluacion = null) {
  cargarEvaluacion(evaluacion ?? sugerirDesdeSeleccion(), Boolean(evaluacion));
  $('#dlg-evaluacion').showModal();
}

// La evaluación de viabilidad se abre desde su propio espacio («Matriz de evaluación»), al que
// se llega por el encabezado: no necesita datos cargados ni un atajo en la portada.
$('#btn-evaluar-otro').addEventListener('click', () => abrirEvaluacion());
formEvaluacion.addEventListener('change', actualizarPrevia);
formEvaluacion.addEventListener('input', (e) => { if (e.target.id === 'evaluacion-nombre') actualizarPrevia(); });

// Los dos casos del documento, para ver la matriz llena y comparar con los resultados publicados.
$('#btn-ejemplo-evaluacion').addEventListener('click', () => {
  const caso = CASOS_EJEMPLO[siguienteEjemplo++ % CASOS_EJEMPLO.length];
  cargarEvaluacion(caso);
  aviso(`Ejemplo del documento: «${caso.nombre}». Puedes cambiar cualquier respuesta.`);
});

formEvaluacion.addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'guardar') return;
  e.preventDefault();
  const datos = leerFormulario();
  if (!datos.nombre) return void ($('#evaluacion-error').textContent = 'Escribe el nombre del indicador que se evalúa.');
  if (!estaCompleta(datos.respuestas)) {
    return void ($('#evaluacion-error').textContent = `El porcentaje de viabilidad se calcula sobre los ${CRITERIOS.length} criterios: faltan ${CRITERIOS.length - criteriosRespondidos(datos.respuestas)}.`);
  }
  const existente = estado.evaluaciones.find((x) => x.id === evaluacionEnEdicion);
  if (existente) Object.assign(existente, datos);
  else estado.evaluaciones.push({ id: nuevoId(), ...datos });
  guardarCache();
  // El resultado vive en la matriz: al responder se cambia a ese espacio.
  mostrarVista('matriz');
  $('#dlg-evaluacion').close();
  aviso(`${datos.nombre}: ${porcentajeViabilidad(datos.respuestas)}% de viabilidad (${puntajeTotal(datos.respuestas)} de ${PUNTAJE_MAXIMO} puntos).`, 'exito');
});

function pintarEvaluaciones() {
  const hay = estado.evaluaciones.length > 0;
  // La matriz vacía no se esconde: explica qué pasa al responder el cuestionario.
  $('#matriz-contenedor').hidden = !hay;
  $('#leyenda-matriz').hidden = !hay;
  $('#btn-descargar-evaluacion').hidden = !hay;
  $('#btn-evaluar-otro-texto').textContent = hay ? 'Evaluar otro indicador' : 'Evaluar indicador';
  $('#matriz-sub').textContent = hay
    ? 'Cada renglón es un indicador; las diez columnas centrales registran la puntuación de cada criterio y la última, el porcentaje de viabilidad resultante.'
    : 'Aún no has evaluado ningún indicador. Pulsa «Evaluar indicador», responde los diez criterios de la metodología de viabilidad y la matriz se llena sola; no hace falta cargar ningún archivo.';
  if (!hay) return;
  $('#encabezado-matriz').replaceChildren(
    ...encabezadoMatriz((c) => `${c.nombre}: ${c.pregunta}`),
    el('th', { class: 'col-accion', 'aria-label': 'Quitar' }));
  $('#cuerpo-matriz').replaceChildren(...estado.evaluaciones.map((ev) => {
    const editar = el('button', { type: 'button', class: 'mini' }, 'Ver o editar respuestas');
    editar.addEventListener('click', () => abrirEvaluacion(ev));
    const quitar = el('button', { type: 'button', class: 'boton-icono eliminar', title: 'Quitar de la matriz', 'aria-label': `Quitar ${ev.nombre} de la matriz` });
    quitar.addEventListener('click', () => {
      estado.evaluaciones = estado.evaluaciones.filter((x) => x.id !== ev.id);
      guardarCache();
      pintarTrabajo();
    });
    const meta = [ev.anio, ev.fuente].filter(Boolean).join(' · ');
    return el('tr', { class: 'fila-valor' },
      el('td', {},
        el('span', { class: 'serie-nombre' }, ev.nombre),
        // La fórmula va junto a la calificación: la hoja del taller las pide en el mismo bloque.
        ev.formula ? el('span', { class: 'serie-meta' }, 'Fórmula: ', el('code', {}, ev.formula)) : null,
        meta ? el('span', { class: 'serie-meta', title: ev.fuente ?? '' }, recortar(meta, 160)) : null,
        el('div', { class: 'serie-acciones izq' }, editar)),
      ...celdasMatriz(ev.respuestas),
      el('td', { class: 'col-accion' }, quitar));
  }));
}

$('#btn-descargar-evaluacion').addEventListener('click', () => $('#dlg-descargar-evaluacion').showModal());
$('#form-descargar-evaluacion').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'descargar') return;
  const detalle = e.target.contenido.value === 'detalle';
  const filas = detalle ? filasDetalle(estado.evaluaciones) : filasMatriz(estado.evaluaciones);
  const base = detalle ? 'evaluacion-viabilidad-detalle' : 'matriz-viabilidad';
  descargarTabla(filas, base, detalle ? 'Detalle' : 'Matriz', e.target.formato.value);
});

// ---------------------------------------------------------------------------
// Mapa coroplético
// ---------------------------------------------------------------------------
let mapaActual = null;

async function abrirMapa(serie) {
  const componentes = columnasConDatos(serie, { numerico: true });
  if (!componentes.length) return aviso('Esta variable no tiene valores numéricos para mapear.', 'error');
  const categorias = [...new Set(serie.filas.map((f) => f.categoria ?? ''))];
  const etiquetas = etiquetasComponentes([serie]);
  $('#mapa-componente').replaceChildren(...componentes.map((c) => el('option', { value: c }, etiquetas[c] ?? c)));
  $('#mapa-categoria').replaceChildren(...categorias.map((c) => el('option', { value: c }, c || '(sin categoría)')));
  $('#mapa-categoria-etiqueta').hidden = categorias.length < 2;
  $('#mapa-con-titulo').value = 'si'; // cada mapa se abre con su encabezado puesto
  mapaActual = { serie, etiquetas, vista: 'mapa' }; // y siempre en la pestaña del mapa
  marcarPestanaVista();
  $('#dlg-mapa').showModal();
  await redibujarMapa();
}

/** Recalcula los valores de la entidad con el componente y la categoría elegidos. */
async function redibujarMapa() {
  const { serie, etiquetas } = mapaActual;
  const comp = $('#mapa-componente').value;
  const cat = $('#mapa-categoria').value;
  mapaActual.comp = comp;
  mapaActual.valores = new Map(serie.filas.filter((f) => (f.categoria ?? '') === cat && ENTIDADES[f.clave]).map((f) => [f.clave, f[comp]]));
  mapaActual.subtitulo = [etiquetas[comp] ?? comp, cat, serie.anio].filter(Boolean).join(' · ');
  // Lo que se ve es lo que se descarga: el encabezado se quita del propio dibujo, no al exportar.
  mapaActual.conTitulo = $('#mapa-con-titulo').value !== 'no';
  await pintarVistaEntidad();
}

/**
 * Pinta la pestaña activa con esos mismos valores: el mapa, la gráfica de barras o la tabla.
 * Las tres ordenan y colorean igual, así que cambiar de pestaña no cambia lo que dicen los datos,
 * solo cómo se leen. El pie cambia con la vista: una imagen se descarga en SVG o PNG y una tabla,
 * en CSV o Excel.
 */
async function pintarVistaEntidad() {
  const { serie, valores, subtitulo, conTitulo, vista } = mapaActual;
  const dibujo = { titulo: nombreCompleto(serie), subtitulo, fuente: serie.fuente ?? '', valores, conTitulo };
  const esTabla = vista === 'tabla';
  $('#mapa').hidden = vista !== 'mapa';
  $('#barras').hidden = vista !== 'barras';
  $('#tabla-entidad').hidden = !esTabla;
  // El encabezado solo existe en el dibujo; una tabla no lo lleva.
  $('#mapa-encabezado-etiqueta').hidden = esTabla;
  $('#mapa-encabezado-ayuda').hidden = esTabla;
  $('#mapa-descargas-imagen').hidden = esTabla;
  $('#mapa-descargas-tabla').hidden = !esTabla;
  if (vista === 'mapa') mapaActual.svg = await dibujarMapa($('#mapa'), dibujo);
  else if (vista === 'barras') mapaActual.svg = dibujarBarras($('#barras'), dibujo);
  else pintarTablaEntidad();
}

/** Renglones de la vista, siempre de mayor a menor. */
const renglonesVista = () => ordenarDescendente(Object.entries(ENTIDADES)
  .map(([clave, nombre]) => ({ clave, nombre, celda: mapaActual.valores.get(clave) })));

function pintarTablaEntidad() {
  const { comp, etiquetas } = mapaActual;
  const tabla = el('table', { class: 'tabla-datos' },
    el('thead', {}, el('tr', {},
      el('th', {}, 'Clave'),
      el('th', {}, 'Entidad federativa'),
      el('th', { class: 'num' }, etiquetas[comp] ?? comp))),
    el('tbody', {}, renglonesVista().map((r) => el('tr', { class: 'fila-valor' },
      el('td', { class: 'clave' }, r.clave),
      el('td', {}, r.nombre),
      celdaValor(r.celda)))));
  $('#tabla-entidad').replaceChildren(tabla);
}

/** La descarga de la tabla conserva la cita del dato: sin ella la cifra no se puede reutilizar. */
const filasVista = () => {
  const { serie, comp, etiquetas } = mapaActual;
  return [
    ['Clave', 'Entidad federativa', etiquetas[comp] ?? comp, 'Variable', 'Año', 'Fuente'],
    ...renglonesVista().map((r) => [r.clave, r.nombre, valorExportable(r.celda), nombreCompleto(serie), serie.anio ?? '', serie.fuente ?? '']),
  ];
};

function marcarPestanaVista() {
  for (const b of document.querySelectorAll('#pestanas-vista .pestana')) {
    b.setAttribute('aria-selected', String(b.dataset.vista === mapaActual.vista));
  }
}

async function cambiarVistaEntidad(vista) {
  if (!mapaActual || vista === mapaActual.vista) return;
  mapaActual.vista = vista;
  marcarPestanaVista();
  await pintarVistaEntidad();
}
$('#pestanas-vista').addEventListener('click', (e) => {
  const boton = e.target.closest('[data-vista]');
  if (boton) cambiarVistaEntidad(boton.dataset.vista);
});
// Flechas entre pestañas, como en cualquier barra de pestañas: el foco se mueve y la vista cambia.
$('#pestanas-vista').addEventListener('keydown', (e) => {
  const paso = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!paso) return;
  const botones = [...document.querySelectorAll('#pestanas-vista .pestana')];
  const i = botones.indexOf(e.target);
  if (i < 0) return;
  e.preventDefault();
  const destino = botones[(i + paso + botones.length) % botones.length];
  destino.focus();
  cambiarVistaEntidad(destino.dataset.vista);
});

$('#mapa-componente').addEventListener('change', redibujarMapa);
$('#mapa-categoria').addEventListener('change', redibujarMapa);
$('#mapa-con-titulo').addEventListener('change', redibujarMapa);
/** El nombre del archivo distingue las dos versiones: suelen descargarse las dos. */
const nombreMapa = (ext) => {
  const base = mapaActual.vista === 'barras' ? 'barras' : 'mapa';
  return nombreArchivo(mapaActual.conTitulo ? base : `${base}-sin-titulo`, ext);
};
$('#btn-mapa-svg').addEventListener('click', () => descargar(nombreMapa('svg'), svgComoTexto(mapaActual.svg), 'image/svg+xml'));
$('#btn-mapa-png').addEventListener('click', async () => {
  try {
    descargar(nombreMapa('png'), await svgComoPng(mapaActual.svg));
  } catch (err) {
    aviso(err.message, 'error');
  }
});
$('#btn-entidad-csv').addEventListener('click', () => descargarTabla(filasVista(), 'por-entidad', 'Por entidad', 'csv'));
$('#btn-entidad-xlsx').addEventListener('click', () => descargarTabla(filasVista(), 'por-entidad', 'Por entidad', 'xlsx'));

// ---------------------------------------------------------------------------
// Base de datos: guardar (administración) y consultar series guardadas
// ---------------------------------------------------------------------------
$('#btn-guardar').addEventListener('click', async () => {
  const series = exigirSeleccion();
  if (!series) return;
  const boton = $('#btn-guardar');
  boton.disabled = true;
  try {
    const cuerpo = series.map(({ id, origen, ...s }) => s);
    const { guardadas } = await api.guardarSeries(cuerpo);
    aviso(`${guardadas.length} serie(s) guardadas en la base de datos.`, 'exito');
    api.listarSeries().then(contarGuardadas).catch(() => {});
  } catch (err) {
    aviso(`No se guardó: ${err.message}`, 'error');
    if (/administrador/i.test(err.message)) {
      estado.perfil = await api.sesion().catch(() => ({ rol: 'usuario', bd: true }));
      pintarPerfil();
    }
  } finally {
    boton.disabled = false;
  }
});

async function pintarGuardadas() {
  const contenedor = $('#lista-guardadas');
  contenedor.replaceChildren(el('p', { class: 'vacio' }, 'Cargando…'));
  try {
    const lista = await api.listarSeries();
    contarGuardadas(lista);
    if (!lista.length) return contenedor.replaceChildren(el('p', { class: 'vacio' }, 'Aún no hay series guardadas.'));
    const fecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' });
    contenedor.replaceChildren(el('table', { class: 'tabla-datos' },
      el('thead', {}, el('tr', {}, ['Serie', 'Tipo', 'Nivel', 'Año', 'Filas', 'Actualizada', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, lista.map((s) => {
        const agregar = el('button', { type: 'button', class: 'mini' }, 'Agregar');
        agregar.addEventListener('click', async () => {
          agregar.disabled = true;
          try {
            const { id, guardado_por, actualizado_en, n_filas, ...completa } = await api.obtenerSerie(s.id);
            if (agregarSeries([{ ...completa, id: nuevoId(), origen: 'bd' }])) aviso('Serie agregada al espacio de trabajo.', 'exito');
          } catch (err) {
            aviso(err.message, 'error');
          } finally {
            agregar.disabled = false;
          }
        });
        let eliminar = null;
        if (esAdmin()) {
          eliminar = el('button', { type: 'button', class: 'mini' }, 'Eliminar');
          eliminar.addEventListener('click', async () => {
            if (eliminar.dataset.confirmar !== 'si') {
              eliminar.dataset.confirmar = 'si';
              eliminar.textContent = '¿Eliminar definitivamente?';
              return;
            }
            try {
              await api.eliminarSerie(s.id);
              aviso('Serie eliminada.', 'exito');
              pintarGuardadas();
            } catch (err) {
              aviso(err.message, 'error');
            }
          });
        }
        return el('tr', { class: 'fila-valor' },
          el('td', {}, s.nombre,
            s.pregunta ? el('span', { class: 'serie-meta', title: s.pregunta }, recortar(s.pregunta, 120)) : null,
            s.desagregacion ? el('span', { class: 'serie-meta' }, `Desagregada por ${s.desagregacion.toLowerCase()}`) : null),
          el('td', {}, s.tipo), el('td', {}, s.nivel), el('td', {}, s.anio ?? '—'), el('td', { class: 'num' }, s.n_filas),
          el('td', {}, fecha.format(new Date(s.actualizado_en))),
          el('td', {}, el('div', { class: 'serie-acciones' }, agregar, eliminar)));
      }))));
  } catch (err) {
    contenedor.replaceChildren(el('p', { class: 'vacio' }, `No se pudieron consultar: ${err.message}`));
  }
}
$('#btn-guardadas').addEventListener('click', () => {
  $('#dlg-guardadas').showModal();
  pintarGuardadas();
});

// ---------------------------------------------------------------------------
// Ayuda contextual del inicio
// ---------------------------------------------------------------------------
/**
 * Dos niveles de ayuda, cada uno del tamaño de su contenido: un término del oficio se explica
 * en una línea (el mismo globo del mapa) y el detalle de un paso, en una tarjeta que se abre
 * al pulsar su icono «?». Así la pantalla solo muestra lo que hace falta para avanzar.
 */
const globoDe = (boton) => $(`#${boton.getAttribute('aria-controls')}`);

function cerrarGlobos(excepto = null) {
  for (const b of document.querySelectorAll('.globo-boton[aria-expanded="true"]')) {
    if (b === excepto) continue;
    b.setAttribute('aria-expanded', 'false');
    globoDe(b).hidden = true;
  }
}

// Cualquier elemento con `data-ayuda` explica para qué sirve al pasar el ratón o al enfocarlo con
// el teclado: los términos del oficio (.termino) y los botones de la barra de trabajo, cuyo texto
// no alcanza a decir de qué depende cada acción. Los manejadores se delegan en el documento, así
// que también explican lo que se pinta después (las tarjetas del embudo, la ficha de la fuente);
// el texto se lee al mostrarlo, no al registrarlo, porque puede cambiar (pintarAcciones).
const conAyuda = (e) => e.target.closest?.('[data-ayuda]');
// El elemento cuyo globo se está mostrando: moverse entre un botón y su icono no debe cerrarlo
// y volverlo a abrir (los eventos delegados sí ven esa entrada y salida; pointerenter no).
let conGlobo = null;
function mostrarAyudaDe(t) {
  if (!t?.dataset.ayuda || t === conGlobo) return;
  conGlobo = t;
  const r = t.getBoundingClientRect();
  mostrarTooltip(t.dataset.ayuda, r.left - 14, r.top);
}
function ocultarAyuda(destino) {
  // Solo se cierra al salir del elemento entero, no al pasar a uno de sus hijos.
  if (!conGlobo || (destino && conGlobo.contains(destino))) return;
  cerrarAyuda();
}
/** Cierra el globo de ayuda y olvida de quién era, para que vuelva a abrirse al señalarlo. */
function cerrarAyuda() {
  conGlobo = null;
  ocultarTooltip();
}
for (const evento of ['pointerover', 'focusin']) {
  document.addEventListener(evento, (e) => mostrarAyudaDe(conAyuda(e)));
}
for (const evento of ['pointerout', 'focusout']) {
  document.addEventListener(evento, (e) => { if (conAyuda(e)) ocultarAyuda(e.relatedTarget); });
}
// Un término es solo texto: al tocarlo se muestra su definición. Un botón, en cambio, actúa;
// su globo estorbaría encima del diálogo que acaba de abrir.
document.addEventListener('click', (e) => {
  const t = conAyuda(e);
  if (!t) return;
  if (t.classList.contains('termino')) {
    conGlobo = null; // al tocar el término, su definición se vuelve a mostrar aunque ya estuviera
    mostrarAyudaDe(t);
  } else cerrarAyuda();
});

document.addEventListener('click', (e) => {
  const boton = e.target.closest('.globo-boton');
  if (!boton) {
    if (!e.target.closest('.globo')) cerrarGlobos();
    return;
  }
  cerrarGlobos(boton);
  const globo = globoDe(boton);
  const abrir = boton.getAttribute('aria-expanded') !== 'true';
  boton.setAttribute('aria-expanded', String(abrir));
  globo.hidden = !abrir;
  if (!abrir) return;
  // El globo cuelga de la línea del icono y su punta lo señala, sin salirse del borde
  // (icono y globo miden su posición desde el mismo paso).
  globo.style.top = `${boton.offsetTop + boton.offsetHeight + 9}px`;
  const x = boton.offsetLeft - globo.offsetLeft + boton.offsetWidth / 2 - 4;
  globo.style.setProperty('--punta', `${Math.min(Math.max(x, 14), globo.offsetWidth - 26)}px`);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const abierto = $('.globo-boton[aria-expanded="true"]');
  if (!abierto) return;
  // Dentro de un diálogo, Esc cierra primero el globo y no el diálogo entero: se cancela el
  // cierre nativo para que una duda resuelta no cueste perder el mapa que se estaba mirando.
  e.preventDefault();
  cerrarGlobos();
  abierto.focus();
});

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------
for (const b of document.querySelectorAll('[data-cerrar]')) b.addEventListener('click', () => b.closest('dialog').close());
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => { cerrarAyuda(); cerrarGlobos(); });
vigilarDialogos();

construirCuestionario();
leerCache();
pintarEmbudo();
pintarTrabajo();
pintarPerfil();
api.sesion().then((p) => {
  estado.perfil = p;
  pintarPerfil();
  if (p.bd) return api.listarSeries().then(contarGuardadas);
}).catch(() => {});
