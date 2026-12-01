// Parser CSV (RFC 4180): comillas, comillas escapadas (""), saltos CRLF/LF/CR y BOM.
// Se usa tanto en el navegador como en Node (pruebas), sin dependencias.
// Hay dos formas de leer: parseCsv (todo el texto a la vez) y crearLectorCsv (por trozos,
// para los microdatos de las encuestas, cuyos CSV pesan cientos de MB y no caben holgados
// en memoria como un solo texto).

/**
 * Analiza los registros completos que haya en `buf` y devuelve la posición donde empieza el
 * registro incompleto (lo que el llamador debe conservar para el siguiente trozo).
 * Con `ultimo = true` no queda nada pendiente: el final del texto cierra el último registro.
 */
function analizar(buf, ultimo, alFila) {
  const n = buf.length;
  let i = 0;
  let inicio = 0;
  let fila = [];
  while (i < n) {
    let campo;
    if (buf[i] === '"') {
      // Campo entre comillas: termina en la comilla no duplicada.
      let fin = i + 1;
      campo = '';
      for (;;) {
        const q = buf.indexOf('"', fin);
        if (q === -1) { campo += buf.slice(fin); i = n; break; } // falta la comilla de cierre
        campo += buf.slice(fin, q);
        if (buf[q + 1] === '"') { campo += '"'; fin = q + 2; continue; }
        // Una comilla al final del trozo puede ser el cierre o la primera de una «""» partida.
        if (q + 1 === n && !ultimo) { i = n; break; }
        i = q + 1;
        break;
      }
      // Los dos caminos sin comilla de cierre dejan i = n; con ella, i = n solo si es el final.
      if (i === n && !ultimo) break; // esperar más texto
    } else {
      let fin = i;
      while (fin < n) {
        const c = buf.charCodeAt(fin);
        if (c === 44 || c === 10 || c === 13) break; // , \n \r
        fin++;
      }
      if (fin === n && !ultimo) break; // el campo podría continuar en el siguiente trozo
      campo = buf.slice(i, fin);
      i = fin;
    }
    fila.push(campo);
    const c = buf[i];
    if (c === ',') {
      i++;
      if (i === n) {
        if (!ultimo) break;
        fila.push(''); // coma final: queda un campo vacío
      }
      continue;
    }
    if (c === '\r' && i + 1 === n && !ultimo) break; // ¿CRLF partido entre dos trozos?
    // Fin de registro (salto de línea o fin del texto)
    if (c === '\r' && buf[i + 1] === '\n') i += 2;
    else if (c === '\r' || c === '\n') i++;
    if (!(fila.length === 1 && fila[0] === '')) alFila(fila); // ignora líneas vacías
    fila = [];
    inicio = i;
  }
  if (ultimo && fila.length) { alFila(fila); inicio = n; }
  return inicio;
}

/**
 * Lector incremental: se le va dando texto con escribir() y llama a alFila por cada registro
 * completo; fin() cierra el último registro aunque no termine en salto de línea.
 */
export function crearLectorCsv(alFila) {
  let buf = '';
  let primero = true;
  return {
    escribir(texto) {
      if (primero) {
        primero = false;
        if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1); // BOM
      }
      buf = buf ? buf + texto : texto;
      const consumido = analizar(buf, false, alFila);
      if (consumido) buf = buf.slice(consumido);
    },
    fin() {
      primero = false;
      if (buf) analizar(buf, true, alFila);
      buf = '';
    },
  };
}

/** Texto completo (índices, diccionarios y catálogos): se analiza de una vez, sin trozos. */
export function parseCsv(texto) {
  const filas = [];
  analizar(texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto, true, (f) => filas.push(f));
  return filas;
}
