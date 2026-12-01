// Un paquete INEGI abierto: conserva el ZIP comprimido y descomprime cada tabla de datos
// solo cuando se necesita, con una caché LRU pequeña de tablas ya parseadas.
// Admite dos formatos: censos de gobierno (inegi.js) y microdatos de encuesta (encig.js).
import { abrirZip, crearDecodificador } from './zip.js';
import { leerEstructura, tieneIndiceClasico } from './inegi.js';
import { agregarMicrodatos, leerEstructuraMicrodatos, subpaquetes } from './encig.js';
import { crearLectorCsv, parseCsv } from './csv.js';
import { agregarTabla } from './agregacion.js';

const TABLAS_EN_CACHE = 4;
const TROZO = 4 * 1024 * 1024; // texto que se decodifica de una vez al recorrer microdatos

export class Paquete {
  #zip;
  #cache = new Map();
  #porClave;

  constructor(bytes, unzipSync) {
    this.#zip = abrirZip(bytes, unzipSync);
    const leerVarias = (rutas) => this.#zip.leerVarias(rutas);
    // Los microdatos no tienen índice de tablas; si tampoco hay carpetas de sección, el lector
    // de censos es el que explica qué estructura se esperaba.
    // Las secciones se buscan una sola vez: sirven para reconocer el formato y para leerlo.
    const secciones = tieneIndiceClasico(this.#zip.rutas) ? [] : subpaquetes(this.#zip.rutas);
    this.estructura = secciones.length
      ? leerEstructuraMicrodatos(this.#zip.rutas, leerVarias, secciones)
      : leerEstructura(this.#zip.rutas, leerVarias);
  }

  #filas(tabla) {
    let filas = this.#cache.get(tabla.clave);
    if (filas) {
      this.#cache.delete(tabla.clave); // se reinserta al final: más reciente
    } else {
      filas = parseCsv(this.#zip.leerVarias([tabla.rutaDatos])[tabla.rutaDatos]);
    }
    this.#cache.set(tabla.clave, filas);
    if (this.#cache.size > TABLAS_EN_CACHE) this.#cache.delete(this.#cache.keys().next().value);
    return filas;
  }

  /**
   * Recorre un CSV de microdatos fila por fila sin convertirlo entero a texto: los archivos de
   * las encuestas pesan cientos de MB y un solo string no cabría cómodo en memoria.
   */
  #recorrer(ruta, alFila, avance) {
    const bytes = this.#zip.leerBytes(ruta);
    const decodificar = crearDecodificador();
    const lector = crearLectorCsv(alFila);
    for (let i = 0; i < bytes.length; i += TROZO) {
      const fin = Math.min(i + TROZO, bytes.length);
      lector.escribir(decodificar(bytes.subarray(i, fin), fin === bytes.length));
      avance?.(fin / bytes.length);
    }
    lector.fin();
  }

  #resolver({ tabla: claveTabla, variables: idsVariables, desagregarPor = null, desagregarEn = 'filas' }) {
    this.#porClave ??= new Map(this.estructura.tablas.map((t) => [t.clave, t]));
    const tabla = this.#porClave.get(claveTabla);
    if (!tabla) throw new Error(`No existe la tabla ${claveTabla}.`);
    const variables = idsVariables.map((id) => {
      const v = tabla.variables.find((x) => x.id === id);
      if (!v) throw new Error(`No existe la variable ${id}.`);
      return v;
    });
    if (desagregarPor && !tabla.dimensiones.some((d) => d.columna === desagregarPor)) {
      throw new Error(`La tabla ${claveTabla} no se puede desagregar por ${desagregarPor}.`);
    }
    if (!['filas', 'columnas'].includes(desagregarEn)) throw new Error(`Desagregación desconocida: ${desagregarEn}.`);
    if (desagregarEn === 'columnas' && !desagregarPor) throw new Error('Para desagregar en columnas hay que elegir por qué columna.');
    return { tabla, variables, desagregarPor, desagregarEn };
  }

  /**
   * Calcula varias peticiones a la vez. Las de microdatos que comparten archivo se resuelven
   * en una sola pasada: recorrer dos veces un CSV de 200 MB costaría el doble sin motivo.
   * @param peticiones [{ tabla, variables: [ids], desagregarPor, desagregarEn }]
   * @param progreso   (fraccion, ruta) => void
   */
  calcularVarias(peticiones, progreso = null) {
    const resueltas = peticiones.map((p) => this.#resolver(p));
    const series = new Map();

    for (const r of resueltas.filter((x) => !x.tabla.micro)) {
      series.set(r, agregarTabla(r.tabla, this.#filas(r.tabla), r.variables, this.estructura.catalogos, r.desagregarPor, r.desagregarEn));
    }

    const porArchivo = new Map();
    for (const r of resueltas.filter((x) => x.tabla.micro)) {
      const ruta = r.tabla.rutaDatos;
      if (!porArchivo.has(ruta)) porArchivo.set(ruta, []);
      porArchivo.get(ruta).push(r);
    }
    let hechos = 0;
    for (const [ruta, grupo] of porArchivo) {
      const calculadas = agregarMicrodatos(grupo, (alFila) => {
        this.#recorrer(ruta, alFila, (frac) => progreso?.((hechos + frac) / porArchivo.size, ruta));
      });
      grupo.forEach((r, i) => series.set(r, calculadas[i]));
      hechos++;
    }

    return resueltas.flatMap((r) => series.get(r).map((s) => ({ ...s, tabla: r.tabla.clave, desagregarPor: r.desagregarPor, desagregarEn: r.desagregarEn })));
  }

  /** Calcula las variables pedidas de una tabla. */
  calcular(claveTabla, idsVariables, desagregarPor = null, desagregarEn = 'filas') {
    return this.calcularVarias([{ tabla: claveTabla, variables: idsVariables, desagregarPor, desagregarEn }])
      .map(({ tabla, desagregarPor: _, desagregarEn: __, ...serie }) => serie);
  }
}
