// Prueba de integración con paquetes reales del INEGI. Los ZIP no se versionan: se buscan en
// INEGI_DIR o en ../INEGI; si no existen, la prueba se omite. Los valores esperados se
// calcularon de forma independiente (Python, módulo csv) sobre los mismos archivos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { Paquete } from '../public/js/core/paquete.js';
import { claveSexo } from '../public/js/core/columnas.js';

const dir = process.env.INEGI_DIR ?? path.resolve(import.meta.dirname, '../../INEGI');
const zips = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.zip')) : [];
const abrir = (fragmento) => new Paquete(fs.readFileSync(path.join(dir, zips.find((z) => z.includes(fragmento)))), unzipSync);
const opciones = { skip: zips.length ? false : `sin paquetes en ${dir}` };

test('todas las tablas de todos los paquetes se leen y calculan', opciones, () => {
  for (const z of zips) {
    const p = new Paquete(fs.readFileSync(path.join(dir, z)), unzipSync);
    assert.deepEqual(p.estructura.advertencias, [], z);
    // Los nombres de variable deben ser únicos dentro del paquete (la deduplicación depende de ello)
    const nombres = p.estructura.tablas.flatMap((t) => t.variables.map((v) => v.nombre));
    assert.equal(new Set(nombres).size, nombres.length, `${z}: nombres de variable repetidos`);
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

test('valores coinciden con el cálculo independiente', opciones, () => {
  const rh = abrir('rec_huma_cnge');
  const [m8] = rh.calcular('m1s1p8', ['m1s1p8:sexostt']);
  const jal = m8.filas.find((f) => f.clave === '14');
  assert.equal(jal.unidad, 'Jalisco');
  assert.deepEqual([jal.total.v, jal.hombres.v, jal.mujeres.v], [149806, 60289, 89517]);

  const [m3] = abrir('rec_huma_cngf').calcular('m1s2p3', ['m1s2p3:sexostt']);
  const gob = m3.filas.find((f) => f.clave === '2');
  assert.deepEqual([gob.unidad, gob.total.v, gob.hombres.v, gob.mujeres.v], ['SECRETARIA DE GOBERNACION', 3327, 1627, 1700]);

  const [sanc] = abrir('ctrl_interno_anticorr_cnge').calcular('m1s5p28a', ['m1s5p28a:pasngtt']);
  assert.equal(sanc.filas.find((f) => f.clave === '09').total.v, 397); // sin duplicar la fila TOTAL

  // Las categorías de la tabla son columnas de una variable por sexo (antes, 16 variables sueltas)
  const sanciones = abrir('ctrl_interno_anticorr_cnge');
  const [tot, hom, muj, ne] = sanciones.calcular('m1s5p24', ['m1s5p24:saisextt', 'm1s5p24:saisex1', 'm1s5p24:saisex2', 'm1s5p24:saisexnt']);
  const suma = (s, comp) => s.filas.reduce((a, f) => a + (f[comp]?.v ?? 0), 0);
  assert.deepEqual([tot, hom, muj, ne].map((s) => suma(s, 'total')), [7024, 3965, 2688, 371]);
  assert.deepEqual([tot, hom, muj, ne].map((s) => suma(s, 'amonestacion_publica')), [1993, 1199, 630, 164]);
  assert.equal(tot.desglose.length, 8);
  assert.equal(tot.desglose[0].etiqueta, 'Amonestación pública');

  const [tram] = abrir('tramite_servicio_cnge').calcular('m1s2p1', ['m1s2p1:esturett']);
  assert.equal(tram.filas.length, 32);
  assert.equal(tram.filas.reduce((s, f) => s + (f.total.v ?? 0), 0), 288739825);
});

// ---------------------------------------------------------------------------
// Microdatos de encuesta (ENCIG). Además de INEGI_DIR y ../INEGI, se busca el ZIP en la raíz
// del repositorio, que es donde suele quedar al descargarlo (tampoco se versiona).
// ---------------------------------------------------------------------------
const raiz = path.resolve(import.meta.dirname, '..');
const encuestas = [dir, raiz]
  .filter((d) => fs.existsSync(d))
  .flatMap((d) => fs.readdirSync(d).filter((f) => /encig.*\.zip$/i.test(f)).map((f) => path.join(d, f)));
const opcionesEncuesta = { skip: encuestas.length ? false : `sin paquetes de encuesta en ${dir} ni en ${raiz}` };

test('los paquetes de microdatos se leen enteros y sus tablas se calculan', opcionesEncuesta, () => {
  for (const ruta of encuestas) {
    const p = new Paquete(fs.readFileSync(ruta), unzipSync);
    const e = p.estructura;
    assert.equal(e.tipo, 'microdatos', ruta);
    assert.deepEqual(e.advertencias, [], ruta);
    const nombres = e.tablas.flatMap((t) => t.variables.map((v) => v.nombre));
    assert.equal(new Set(nombres).size, nombres.length, `${ruta}: nombres de variable repetidos`);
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
