// Dibujos por entidad federativa: el mapa coroplético y la gráfica de barras. Los dos usan el
// mismo tono (carmesí institucional) de claro a oscuro, las mismas clases por quintiles y el
// mismo gris para "sin dato", de modo que un estado conserva su color al cambiar de vista.
// Todo el estilo va como atributos SVG para que la descarga (SVG/PNG) se vea igual que en pantalla.
import { ENTIDADES } from './core/entidades.js';
import { ordenarDescendente } from './core/agregacion.js';
import { recortar } from './core/texto.js';
import { mostrarTooltip, ocultarTooltip, numero } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const RAMPA = ['#f6d5df', '#eb9bb3', '#dc5a82', '#c81045', '#6e1739'];
const SIN_DATO = '#d9dadc';
const TINTA = '#191b1f';
const TENUE = '#5c5f64';
const FUENTE = 'Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif';
const MARGEN_SUP = 78;
const MARGEN_INF = 40;
const MARGEN_SIN_TITULO = 12; // solo el aire sobre el mapa cuando se descarga sin encabezado

let geometria;
const cargarGeometria = async () => (geometria ??= await (await fetch('data/mexico-estados.json')).json());

const nodo = (etiqueta, atributos = {}, texto) => {
  const n = document.createElementNS(NS, etiqueta);
  for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
  if (texto != null) n.textContent = texto;
  return n;
};

/** Clases por cuantiles: devuelve { clase(v), rangos: [[min, max], …] }. */
export function clasificar(valores, k = RAMPA.length) {
  const orden = [...valores].sort((a, b) => a - b);
  const limites = [...new Set(Array.from({ length: k - 1 }, (_, i) => orden[Math.floor(((i + 1) * orden.length) / k)]))]
    .filter((l) => l > orden[0]);
  const clase = (v) => limites.filter((l) => v >= l).length;
  const rangos = Array.from({ length: limites.length + 1 }, () => [Infinity, -Infinity]);
  for (const v of orden) {
    const r = rangos[clase(v)];
    r[0] = Math.min(r[0], v);
    r[1] = Math.max(r[1], v);
  }
  return { clase, rangos };
}

const colorDeClase = (i, n) => (n === 1 ? RAMPA[3] : RAMPA[Math.round((i * (RAMPA.length - 1)) / (n - 1))]);

/**
 * Lienzo blanco común a las dos vistas: encabezado arriba (si se pidió) y cita de la fuente al
 * pie. Devuelve el <svg> y dónde empieza el dibujo, para que el mapa y las barras compartan
 * márgenes y tipografía y se descarguen con el mismo aspecto.
 */
function lienzo({ titulo, subtitulo, fuente, ancho, altoDibujo, conTitulo, descripcion }) {
  // Sin encabezado el dibujo no deja una banda blanca arriba: el lienzo se recorta con él.
  const margenSup = conTitulo ? MARGEN_SUP : MARGEN_SIN_TITULO;
  const alto = altoDibujo + margenSup + MARGEN_INF;
  const svg = nodo('svg', {
    xmlns: NS, viewBox: `0 0 ${ancho} ${alto}`, width: ancho, height: alto,
    'font-family': FUENTE, role: 'img', 'aria-label': descripcion,
  });
  svg.append(nodo('rect', { width: ancho, height: alto, fill: '#ffffff' }));
  if (conTitulo) {
    svg.append(nodo('text', { x: 16, y: 30, 'font-size': 22, fill: TINTA }, recortar(titulo, 95)));
    svg.append(nodo('text', { x: 16, y: 56, 'font-size': 15, fill: TENUE }, subtitulo));
  }
  const pie = () => svg.append(nodo('text', { x: 16, y: alto - 14, 'font-size': 12, fill: TENUE }, `Fuente: ${fuente}`.slice(0, 160)));
  return { svg, margenSup, alto, pie };
}

/** Celdas de las 32 entidades, con el texto que se muestra al señalarlas. */
const renglonesEntidad = (valores) => Object.entries(ENTIDADES).map(([clave, nombre]) => {
  const celda = valores.get(clave);
  const texto = celda?.v != null ? numero(celda.v) + (celda.p ? ' (suma parcial)' : '') : (celda?.c ?? 'Sin dato');
  return { clave, nombre, celda, texto };
});

/** Escala de color compartida: la misma clase da el mismo tono en el mapa y en las barras. */
function escalaColor(renglones) {
  const numeros = renglones.map((r) => r.celda?.v).filter((v) => v != null);
  const { clase, rangos } = numeros.length ? clasificar(numeros) : { clase: () => 0, rangos: [] };
  return { numeros, rangos, color: (v) => (v == null ? SIN_DATO : colorDeClase(clase(v), rangos.length)) };
}

/** El globo de ayuda sigue al puntero y también aparece al llegar con el teclado. */
function conTooltip(nodoSvg, texto) {
  nodoSvg.addEventListener('pointermove', (e) => mostrarTooltip(texto, e.clientX, e.clientY));
  nodoSvg.addEventListener('pointerleave', ocultarTooltip);
  nodoSvg.addEventListener('focus', () => {
    const r = nodoSvg.getBoundingClientRect();
    mostrarTooltip(texto, r.right, r.top + r.height / 2);
  });
  nodoSvg.addEventListener('blur', ocultarTooltip);
  return nodoSvg;
}

/**
 * Dibuja el mapa en el contenedor y devuelve el elemento <svg>.
 * @param valores Map(cve_ent → celda {v, c})
 * @param conTitulo  false deja el mapa sin su encabezado (título y subtítulo) y sin la banda
 *   que ocupaban, para pegarlo en un documento o una lámina que ya lleva su propio título.
 *   La línea de la fuente se conserva siempre: es la cita del dato.
 */
export async function dibujarMapa(contenedor, { titulo, subtitulo, fuente, valores, conTitulo = true }) {
  const geo = await cargarGeometria();
  const { svg, margenSup, pie } = lienzo({
    titulo, subtitulo, fuente, conTitulo, ancho: geo.ancho, altoDibujo: geo.alto, descripcion: `Mapa de ${titulo}`,
  });

  const renglones = renglonesEntidad(valores);
  const { rangos, color } = escalaColor(renglones);
  const porClave = new Map(renglones.map((r) => [r.clave, r]));
  const mapa = nodo('g', { transform: `translate(0 ${margenSup})` });
  for (const [clave, d] of Object.entries(geo.estados)) {
    const { nombre, celda, texto } = porClave.get(clave) ?? { nombre: ENTIDADES[clave], texto: 'Sin dato' };
    mapa.append(conTooltip(nodo('path', {
      d, class: 'estado', fill: color(celda?.v),
      stroke: '#ffffff', 'stroke-width': 0.8, tabindex: 0, 'aria-label': `${nombre}: ${texto}`,
    }), `${nombre}: ${texto}`));
  }
  svg.append(mapa);

  // Leyenda en el océano Pacífico (esquina inferior izquierda), donde no hay territorio.
  const leyenda = nodo('g', { transform: `translate(24 ${margenSup + geo.alto - 30 - (rangos.length + 1) * 26})` });
  const filas = [...rangos.map(([a, b], i) => [colorDeClase(i, rangos.length), a === b ? numero(a) : `${numero(a)} – ${numero(b)}`]), [SIN_DATO, 'Sin dato']];
  filas.forEach(([tono, etiqueta], i) => {
    leyenda.append(nodo('rect', { x: 0, y: i * 26, width: 22, height: 18, rx: 3, fill: tono }));
    leyenda.append(nodo('text', { x: 32, y: i * 26 + 14, 'font-size': 14, fill: TINTA }, etiqueta));
  });
  svg.append(leyenda);
  pie();

  contenedor.replaceChildren(svg);
  return svg;
}

// Gráfica de barras: mismo ancho que el mapa, un renglón por entidad y la cifra al final de su
// barra. El renglón mide lo justo para que las 32 entidades ocupen aproximadamente lo mismo que
// el mapa y las dos vistas se sientan del mismo tamaño al cambiar de pestaña.
const ANCHO_BARRAS = 1000;
const RENGLON = 20; // alto de cada renglón
const BARRA = 13; // grosor de la barra dentro del renglón
const COL_NOMBRE = 214; // columna de los nombres de entidad, alineados a la derecha
const COL_CIFRA = 104; // aire a la derecha para la cifra

/**
 * Dibuja la gráfica de barras en el contenedor y devuelve el <svg>. Las entidades van de mayor
 * a menor y las que no tienen cifra se quedan al final, con su código del INEGI en lugar de
 * barra. Si hay valores negativos (una variación, por ejemplo), la escala incluye el cero y las
 * barras crecen a uno u otro lado de esa línea.
 * @param valores Map(cve_ent → celda {v, c})
 */
export function dibujarBarras(contenedor, { titulo, subtitulo, fuente, valores, conTitulo = true }) {
  const renglones = ordenarDescendente(renglonesEntidad(valores));
  const { numeros, color } = escalaColor(renglones);
  const { svg, margenSup, pie } = lienzo({
    titulo, subtitulo, fuente, conTitulo, ancho: ANCHO_BARRAS,
    altoDibujo: renglones.length * RENGLON + 12, descripcion: `Gráfica de barras de ${titulo}`,
  });

  // La escala siempre contiene el cero: una barra que no arranca de cero engaña al compararla.
  const min = Math.min(0, ...numeros);
  const max = Math.max(0, ...numeros);
  const rango = max - min || 1;
  // Con valores negativos su cifra se escribe a la izquierda de la barra: ese lado también
  // necesita aire, o se encimaría con el nombre de la entidad.
  const izquierda = min < 0 ? COL_CIFRA : 0;
  const util = ANCHO_BARRAS - COL_NOMBRE - COL_CIFRA - izquierda;
  const x = (v) => COL_NOMBRE + izquierda + ((v - min) / rango) * util;
  const cero = x(0);

  const grafica = nodo('g', { transform: `translate(0 ${margenSup + 6})` });
  if (min < 0) grafica.append(nodo('line', { x1: cero, y1: 0, x2: cero, y2: renglones.length * RENGLON, stroke: '#c9cbce', 'stroke-width': 1 }));
  renglones.forEach(({ nombre, celda, texto }, i) => {
    const y = i * RENGLON;
    const medio = y + RENGLON / 2;
    grafica.append(nodo('text', { x: COL_NOMBRE - 10, y: medio + 4, 'font-size': 12, fill: TINTA, 'text-anchor': 'end' }, recortar(nombre, 32)));
    const v = celda?.v;
    if (v == null) {
      grafica.append(nodo('text', { x: cero + 8, y: medio + 4, 'font-size': 12, fill: TENUE }, texto));
      return;
    }
    const extremo = x(v);
    const barra = conTooltip(nodo('rect', {
      x: Math.min(cero, extremo), y: y + (RENGLON - BARRA) / 2, width: Math.max(1, Math.abs(extremo - cero)), height: BARRA,
      rx: 2, fill: color(v), tabindex: 0, 'aria-label': `${nombre}: ${texto}`,
    }), `${nombre}: ${texto}`);
    grafica.append(barra);
    const derecha = v >= 0;
    grafica.append(nodo('text', {
      x: extremo + (derecha ? 8 : -8), y: medio + 4, 'font-size': 12, fill: TINTA, 'text-anchor': derecha ? 'start' : 'end',
    }, numero(v) + (celda.p ? ' *' : '')));
  });
  svg.append(grafica);
  pie();

  contenedor.replaceChildren(svg);
  return svg;
}

export const svgComoTexto = (svg) => new XMLSerializer().serializeToString(svg);

export function svgComoPng(svg, escala = 2) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(new Blob([svgComoTexto(svg)], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      const lienzo = document.createElement('canvas');
      lienzo.width = svg.viewBox.baseVal.width * escala;
      lienzo.height = svg.viewBox.baseVal.height * escala;
      lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
      URL.revokeObjectURL(url);
      lienzo.toBlob((b) => (b ? resolver(b) : rechazar(new Error('No se pudo generar la imagen.'))), 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error('No se pudo generar la imagen.')); };
    img.src = url;
  });
}
