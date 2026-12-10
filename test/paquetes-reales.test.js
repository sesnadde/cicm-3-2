// Prueba de integración con paquetes reales del INEGI. Los ZIP no se versionan: se buscan en
// INEGI_DIR, en la carpeta Datos_Inegi del repositorio o en ../INEGI, en cualquier subcarpeta
// (Datos_Inegi los organiza por fuente y año). Si no existen, la prueba se omite. Los valores
// esperados se calcularon de forma independiente (Python, módulo csv) sobre los mismos archivos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { Paquete } from '../public/js/core/paquete.js';
import { claveSexo } from '../public/js/core/columnas.js';
import { reconocerFuente } from '../public/js/core/fuentes.js';

const raizRepo = path.resolve(import.meta.dirname, '..');
/** ZIP de cualquier subcarpeta, con su ruta completa. */
function buscarZips(dir, encontrados = []) {
  if (!fs.existsSync(dir)) return encontrados;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) buscarZips(ruta, encontrados);
    else if (e.name.toLowerCase().endsWith('.zip')) encontrados.push(ruta);
  }
  return encontrados;
}

const dir = process.env.INEGI_DIR ?? path.join(raizRepo, 'Datos_Inegi');
const alternativo = path.resolve(raizRepo, '../INEGI');
// Los paquetes de encuesta pesan cientos de MB: se separan para no recorrerlos en las pruebas
// de los censos, que son rápidas.
const todos = [...buscarZips(dir), ...buscarZips(alternativo)];
const zips = todos.filter((z) => !/encig/i.test(path.basename(z)));
/**
 * Abre el paquete cuyo nombre contiene este fragmento, o null si no está. El fragmento lleva la
 * edición (`rec_huma_cnge2025`) porque los valores esperados son de un año concreto y en la
 * carpeta pueden convivir varios.
 */
function abrir(fragmento) {
  const ruta = zips.find((z) => path.basename(z).includes(fragmento));
  return ruta ? new Paquete(fs.readFileSync(ruta), unzipSync) : null;
}
const opciones = { skip: zips.length ? false : `sin paquetes de censo en ${dir} ni en ${alternativo}` };

test('todas las tablas de todos los paquetes se leen y calculan', opciones, () => {
  for (const ruta of zips) {
    const z = path.basename(ruta);
    const p = new Paquete(fs.readFileSync(ruta), unzipSync);
    assert.deepEqual(p.estructura.advertencias, [], z);
    // Un paquete de microdatos que se haya colado aquí tiene su propia prueba: recorrer sus
    // CSV de cientos de MB tabla por tabla alargaría esta prueba muchos minutos.
    if (p.estructura.tipo !== 'censo') continue;
    // El censo estatal es estatal en todas sus ediciones y el federal, federal: la unidad de
    // análisis es lo que distingue a los dos instrumentos, y el INEGI renombró la columna que
    // la lleva (entidad_a → cve_ent en 2025) sin que eso cambie lo que el censo mide.
    const fuente = reconocerFuente(p.estructura);
    if (fuente) {
      const niveles = new Set(p.estructura.tablas.map((t) => t.nivel));
      assert.deepEqual([...niveles], [fuente.nivel], `${z}: nivel distinto del de ${fuente.siglas}`);
    }
    // Pregunta y nombre, juntos, identifican a una variable dentro del paquete: es la llave con
    // la que se deduplica el espacio de trabajo y con la que la base de datos reemplaza una serie.
    // El nombre solo ya no es único (dos tablas tienen cada una su «Total»), y no tiene por qué serlo.
    const nombres = p.estructura.tablas.flatMap((t) => t.variables.map((v) => `${v.pregunta}\u0000${v.nombre}`));
    assert.equal(new Set(nombres).size, nombres.length, `${z}: variables repetidas (misma pregunta y nombre)`);
    for (const t of p.estructura.tablas) {
      // Las tablas solo categóricas (p. ej. existencia Sí/No) se analizan con "Número de registros" desagregado.
      assert.ok(t.variables.length > 1 || t.dimensiones.length > 0, `${z} ${t.clave} sin variables ni dimensiones`);
      const series = p.calcular(t.clave, t.variables.map((v) => v.id));
      assert.ok(series.every((s) => s.filas.length > 0), `${z} ${t.clave} sin filas`);
      if (t.nivel === 'Estatal') assert.ok(series[0].filas.every((f) => /^\d{2}$/.test(f.clave)), `${z} ${t.clave} claves`);
      // Donde el sexo es una dimensión (m1s5p5cp2, m1s1p6…), desagregarlo en columnas deja una
      // sola fila por unidad y no cambia el total: es el mismo cálculo sobre los mismos registros.
      // Las columnas clásicas solo salen si la dimensión son únicamente sexos; el catálogo real
      // `sexo_i` incluye además "Vacante" y los códigos del INEGI, y entonces cada categoría
      // estrena su columna.
      const sexo = t.dimensiones.find((d) => /^sexo/i.test(d.columna));
      if (!sexo) continue;
      const v = t.variables.find((x) => x.columnas?.total) ?? t.variables[0];
      const [plano] = p.calcular(t.clave, [v.id]);
      const [s] = p.calcular(t.clave, [v.id], sexo.columna, 'columnas');
      assert.deepEqual(s.filas.map((f) => [f.clave, f.total]), plano.filas.map((f) => [f.clave, f.total]),
        `${z} ${t.clave}: el total cambió al desagregar el sexo en columnas`);
      // Y cada valor que tenía su propia fila aparece intacto en su columna.
      if (Object.keys(v.columnas ?? {}).length !== 1) continue;
      const [enFilas] = p.calcular(t.clave, [v.id], sexo.columna);
      const clave = (categoria) => s.desglose?.find((d) => d.etiqueta === categoria)?.clave ?? claveSexo(categoria);
      for (const f of enFilas.filas) {
        const fila = s.filas.find((x) => x.clave === f.clave);
        assert.deepEqual(fila[clave(f.categoria)], f.total, `${z} ${t.clave}: ${f.unidad} · ${f.categoria}`);
      }
    }
  }
});

test('valores coinciden con el cálculo independiente (edición 2025)', opciones, () => {
  const rh = abrir('rec_huma_cnge2025');
  if (rh) {
    const [m8] = rh.calcular('m1s1p8', ['m1s1p8:sexostt']);
    const jal = m8.filas.find((f) => f.clave === '14');
    assert.equal(jal.unidad, 'Jalisco');
    assert.deepEqual([jal.total.v, jal.hombres.v, jal.mujeres.v], [149806, 60289, 89517]);
  }

  const rhf = abrir('rec_huma_cngf2025');
  if (rhf) {
    const [m3] = rhf.calcular('m1s2p3', ['m1s2p3:sexostt']);
    const gob = m3.filas.find((f) => f.clave === '2');
    assert.deepEqual([gob.unidad, gob.total.v, gob.hombres.v, gob.mujeres.v], ['SECRETARIA DE GOBERNACION', 3327, 1627, 1700]);
  }

  const ci = abrir('ctrl_interno_anticorr_cnge2025');
  if (ci) {
    const [sanc] = ci.calcular('m1s5p28a', ['m1s5p28a:pasngtt']);
    assert.equal(sanc.filas.find((f) => f.clave === '09').total.v, 397); // sin duplicar la fila TOTAL

    // Las categorías de la tabla son columnas de una variable por sexo (antes, 16 variables sueltas)
    const [tot, hom, muj, ne] = ci.calcular('m1s5p24', ['m1s5p24:saisextt', 'm1s5p24:saisex1', 'm1s5p24:saisex2', 'm1s5p24:saisexnt']);
    const suma = (s, comp) => s.filas.reduce((a, f) => a + (f[comp]?.v ?? 0), 0);
    assert.deepEqual([tot, hom, muj, ne].map((s) => suma(s, 'total')), [7024, 3965, 2688, 371]);
    assert.deepEqual([tot, hom, muj, ne].map((s) => suma(s, 'amonestacion_publica')), [1993, 1199, 630, 164]);
    assert.equal(tot.desglose.length, 8);
    assert.equal(tot.desglose[0].etiqueta, 'Amonestación pública');
  }

  const ts = abrir('tramite_servicio_cnge2025');
  if (ts) {
    const [tram] = ts.calcular('m1s2p1', ['m1s2p1:esturett']);
    assert.equal(tram.filas.length, 32);
    assert.equal(tram.filas.reduce((s, f) => s + (f.total.v ?? 0), 0), 288739825);
  }
});

// La edición 2024 del CNGE nombra la clave de entidad `entidad_a` (1–32) en vez de `cve_ent`.
// Antes se leía como si el censo fuera federal: sin entidades, sin mapa y con la etiqueta de
// nivel equivocada. Estos valores se calcularon aparte sobre los mismos CSV.
test('valores coinciden con el cálculo independiente (edición 2024, clave entidad_a)', opciones, () => {
  const rh = abrir('rec_huma_cnge2024');
  if (!rh) return;
  const t = rh.estructura.tablas.find((x) => x.clave === 'm1s1p8');
  assert.deepEqual(t.unidad, { tipo: 'estado', columna: 'entidad_a' });
  assert.equal(t.nivel, 'Estatal');
  const [total, hombres, mujeres] = rh.calcular('m1s1p8', ['m1s1p8:edanitt', 'm1s1p8:edani1', 'm1s1p8:edani2']);
  assert.equal(total.filas.length, 32);
  const jal = (s) => s.filas.find((f) => f.clave === '14');
  assert.equal(jal(total).unidad, 'Jalisco');
  assert.deepEqual([jal(total).total.v, jal(hombres).total.v, jal(mujeres).total.v], [157304, 64227, 93077]);
});

// ---------------------------------------------------------------------------
// Microdatos de encuesta (ENCIG). Se buscan en las mismas carpetas que los censos y, además,
// en la raíz del repositorio, que es donde suele quedar el ZIP al descargarlo (no se versiona).
// ---------------------------------------------------------------------------
const esEncig = (ruta) => /encig.*\.zip$/i.test(path.basename(ruta));
const enRaiz = fs.readdirSync(raizRepo).map((f) => path.join(raizRepo, f)).filter(esEncig);
const encuestas = [...new Set([...todos.filter(esEncig), ...enRaiz])];
const opcionesEncuesta = { skip: encuestas.length ? false : `sin paquetes de encuesta en ${dir} ni en ${raizRepo}` };

test('los paquetes de microdatos se leen enteros y sus tablas se calculan', opcionesEncuesta, () => {
  for (const ruta of encuestas) {
    const p = new Paquete(fs.readFileSync(ruta), unzipSync);
    const e = p.estructura;
    assert.equal(e.tipo, 'microdatos', ruta);
    assert.deepEqual(e.advertencias, [], ruta);
    const nombres = e.tablas.flatMap((t) => t.variables.map((v) => `${v.pregunta}\u0000${v.nombre}`));
    assert.equal(new Set(nombres).size, nombres.length, `${ruta}: variables repetidas (misma pregunta y nombre)`);
    for (const t of e.tablas) {
      assert.ok(t.factor, `${t.clave} sin factor de expansión`);
      // Cada pregunta trae al menos una medida y su número de registros; si tiene desglose,
      // son varias columnas de la misma variable (una sola no desglosa nada).
      assert.ok(t.variables.length >= 2, `${t.clave} sin variables suficientes`);
      assert.ok(t.variables.some((v) => v.medida === 'registros'), `${t.clave} sin número de registros`);
      for (const v of t.variables.filter((x) => x.medida === 'desglose')) {
        assert.ok(v.desglose.length >= 2, `${t.clave} con un desglose de una sola columna`);
      }
    }
    // Se calcula la sección más pequeña entera: recorrer las de 200 MB alargaría mucho la prueba.
    const seccion = [...new Map(e.tablas.map((t) => [t.micro.seccion, t])).keys()]
      .map((s) => e.tablas.filter((t) => t.micro.seccion === s))
      .sort((a, b) => a.length - b.length)[0];
    const series = p.calcularVarias(seccion.map((t) => ({ tabla: t.clave, variables: t.variables.map((v) => v.id) })));
    for (const s of series) {
      assert.equal(s.filas.length, 32, `${s.tabla} no trae las 32 entidades`);
      assert.ok(s.filas.every((f) => /^\d{2}$/.test(f.clave)), `${s.tabla} claves de entidad`);
    }
  }
});

test('ENCIG 2025: las estimaciones coinciden con el cálculo independiente', opcionesEncuesta, () => {
  for (const ruta of encuestas) {
    const p = new Paquete(fs.readFileSync(ruta), unzipSync);
    if (p.estructura.censo !== 'ENCIG' || p.estructura.anio !== 2025) continue;
    const t = p.estructura.tablas.find((x) => x.clave === '01_sec_11.P11_1_01');
    assert.equal(t.titulo, 'Confianza en universidades públicas');
    const variable = t.variables.find((v) => v.medida === 'desglose');
    assert.deepEqual(variable.desglose.map((d) => d.etiqueta), [
      'Mucha confianza', 'Algo de confianza', 'Algo de desconfianza', 'Mucha desconfianza', 'No aplica', 'No sabe / No responde',
    ]);
    const [respuestas, registros] = p.calcular(t.clave, [variable.id, t.variables.find((v) => v.medida === 'registros').id]);
    // Las respuestas son columnas de la misma variable; «total» son todas las respuestas.
    assert.equal(respuestas.resumen.mucha_confianza.v, 12612895);
    assert.equal(respuestas.filas.find((f) => f.clave === '01').mucha_confianza.v, 213392);
    assert.equal(respuestas.resumen.total.v, 60167510);
    assert.equal(registros.resumen.total.v, 40136);
  }
});
