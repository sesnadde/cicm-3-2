// Utilidades de texto compartidas por el núcleo y la interfaz. Sin dependencias.

/** Recorta con elipsis sin dejar un espacio suelto antes de los puntos. */
export const recortar = (texto, max) => (texto.length > max ? `${texto.slice(0, max - 1).trimEnd()}…` : texto);

/** Texto comparable para buscar: sin acentos ni mayúsculas. */
export const normalizar = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Lista corta de etiquetas para una casilla o una ficha: "Sí · No · No sabe". */
export const resumirEtiquetas = (etiquetas, max) => recortar(etiquetas.join(' · '), max);
