// Acceso a un ZIP en memoria con límites defensivos. La función de descompresión
// (unzipSync de fflate) se inyecta para que el módulo funcione igual en navegador y Node.

export const LIMITES = {
  entradas: 3000, // número máximo de archivos en el ZIP
  // Tamaño descomprimido máximo de un archivo. Los censos no pasan de unos MB por tabla, pero
  // los microdatos de las encuestas sí: en la ENCIG 2025 dos secciones rondan los 220 MB.
  bytesPorArchivo: 512 * 1024 * 1024,
  bytesTotales: 2 * 1024 * 1024 * 1024, // tamaño descomprimido máximo del paquete
  razonCompresion: 500, // descomprimido / comprimido (protección contra "zip bombs")
};

export class ErrorZip extends Error {}

const decodUtf8 = new TextDecoder('utf-8', { fatal: true });
const decodWin = new TextDecoder('windows-1252');

/** Decodifica UTF-8 y, si el archivo no lo es (paquetes antiguos del INEGI), usa Windows-1252. */
export function decodificar(bytes) {
  try {
    return decodUtf8.decode(bytes);
  } catch {
    return decodWin.decode(bytes);
  }
}

/**
 * Decodificador por trozos, para leer un CSV enorme sin convertirlo entero a texto. La
 * codificación se decide con el primer trozo (igual que decodificar) y después se usa un
 * decodificador tolerante: un byte suelto inválido a mitad del archivo no interrumpe la lectura.
 * @returns {(trozo: Uint8Array, ultimo?: boolean) => string}
 */
export function crearDecodificador() {
  let dec = null;
  return (trozo, ultimo = false) => {
    if (!dec) {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(trozo, { stream: true });
        dec = new TextDecoder('utf-8');
      } catch {
        dec = new TextDecoder('windows-1252');
      }
    }
    return dec.decode(trozo, { stream: !ultimo });
  };
}

/**
 * Separador de rutas uniforme. Los paquetes del INEGI no son consistentes: el CNGF 2023 y 2024
 * guardan las entradas con "\" (herramienta de compresión de Windows) y el resto con "/".
 * El formato ZIP exige "/", así que normalizar es seguro y no cambia los paquetes correctos.
 */
const normalizarRuta = (nombre) => nombre.replace(/\\/g, '/');

/**
 * Abre un ZIP sin descomprimir su contenido. Devuelve la lista de rutas (siempre con "/") y
 * funciones para leer bajo demanda el texto (leerVarias) o los bytes (leerBytes) de una ruta.
 */
export function abrirZip(bytes, unzipSync, limites = LIMITES) {
  const entradas = new Map();
  const nombreReal = new Map(); // ruta normalizada → nombre tal cual está en el ZIP
  let total = 0;
  try {
    unzipSync(bytes, {
      filter(e) {
        const ruta = normalizarRuta(e.name);
        if (ruta.endsWith('/')) return false;
        if (entradas.size >= limites.entradas) throw new ErrorZip(`El ZIP tiene más de ${limites.entradas} archivos.`);
        if (e.originalSize > limites.bytesPorArchivo) throw new ErrorZip(`El archivo ${ruta} excede el tamaño permitido.`);
        if (e.size > 0 && e.originalSize / e.size > limites.razonCompresion && e.originalSize > 1024 * 1024) {
          throw new ErrorZip(`El archivo ${ruta} tiene una compresión anómala; se rechazó por seguridad.`);
        }
        total += e.originalSize;
        if (total > limites.bytesTotales) throw new ErrorZip('El contenido descomprimido del ZIP excede el tamaño permitido.');
        entradas.set(ruta, e.originalSize);
        nombreReal.set(ruta, e.name);
        return false; // solo se listan; nada se descomprime aún
      },
    });
  } catch (e) {
    if (e instanceof ErrorZip) throw e;
    throw new ErrorZip('El archivo no es un ZIP válido o está dañado.');
  }

  return {
    rutas: [...entradas.keys()],
    /** Lee varias rutas en una sola pasada. Las rutas se dan normalizadas (con "/"). */
    leerVarias(rutas) {
      const buscadas = new Set(rutas.map((r) => nombreReal.get(r) ?? r));
      const r = unzipSync(bytes, { filter: (e) => buscadas.has(e.name) });
      const textos = {};
      for (const ruta of rutas) {
        const real = nombreReal.get(ruta) ?? ruta;
        if (!r[real]) throw new ErrorZip(`No se encontró ${ruta} en el ZIP.`);
        if (r[real].length > limites.bytesPorArchivo) throw new ErrorZip(`El archivo ${ruta} excede el tamaño permitido.`);
        textos[ruta] = decodificar(r[real]);
      }
      return textos;
    },
    /** Descomprime una sola ruta y devuelve sus bytes, sin convertirlos a texto. */
    leerBytes(ruta) {
      const real = nombreReal.get(ruta) ?? ruta;
      const r = unzipSync(bytes, { filter: (e) => e.name === real });
      const datos = r[real];
      if (!datos) throw new ErrorZip(`No se encontró ${ruta} en el ZIP.`);
      if (datos.length > limites.bytesPorArchivo) throw new ErrorZip(`El archivo ${ruta} excede el tamaño permitido.`);
      return datos;
    },
  };
}
