// El embudo de la portada depende de que el catálogo de fuentes describa bien cada instrumento
// y de que un paquete se reconozca por sus propios archivos, no por el nombre del ZIP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import {
  CLASES, FUENTES, fuentePorId, fuentesDeClase, OTRA_FUENTE, reconocerFuente, revisarPaquete, urlInegi,
} from '../public/js/core/fuentes.js';
import { Paquete } from '../public/js/core/paquete.js';
import { paqueteEncuesta, paqueteEstatal, paqueteEstatal2024, paqueteFederal } from './fixtures.js';

test('el catálogo describe las tres fuentes y cada una cae en su rama del embudo', () => {
  assert.deepEqual(FUENTES.map((f) => f.id), ['CNGE', 'CNGF', 'ENCIG']);
  assert.deepEqual(fuentesDeClase('censo').map((f) => f.id), ['CNGE', 'CNGF']);
  assert.deepEqual(fuentesDeClase('encuesta').map((f) => f.id), ['ENCIG']);
  // La segunda pregunta solo existe donde hay más de una fuente que distinguir.
  for (const c of CLASES) {
    assert.equal(Boolean(c.pregunta), fuentesDeClase(c.id).length > 1, c.id);
  }
  // Cada fuente tiene que traer lo que la ficha y la zona de carga pintan.
  for (const f of [...FUENTES, OTRA_FUENTE]) {
    assert.ok(f.nombre && f.unidad && f.queMide, f.id);
    assert.ok(f.limites.length >= 2, f.id);
    assert.ok(f.ruta.length >= 3, f.id);
    assert.ok(['censo', 'microdatos', null].includes(f.formato), f.id);
  }
  // Las ediciones se listan de la más reciente a la más antigua: así se ofrecen.
  for (const f of FUENTES) {
    assert.deepEqual(f.ediciones, [...f.ediciones].sort((a, b) => b - a), f.id);
  }
  assert.equal(urlInegi(fuentePorId('CNGE'), 2024), 'https://www.inegi.org.mx/programas/cnge/2024/');
  assert.equal(urlInegi(OTRA_FUENTE), 'https://www.inegi.org.mx/datosabiertos/');
});

test('una fuente se reconoce por los archivos del paquete, en cualquier edición', () => {
  const dos024 = new Paquete(paqueteEstatal2024(), unzipSync).estructura;
  const dos025 = new Paquete(paqueteEstatal(), unzipSync).estructura;
  for (const e of [dos024, dos025]) assert.equal(reconocerFuente(e)?.id, 'CNGE', e.anio);
  assert.equal(reconocerFuente(new Paquete(paqueteFederal(), unzipSync).estructura)?.id, 'CNGF');
  // La encuesta sintética no es la ENCIG: no es ninguna de las tres fuentes.
  assert.equal(reconocerFuente(new Paquete(paqueteEncuesta(), unzipSync).estructura), null);
  assert.equal(reconocerFuente(null), null);
});

test('revisarPaquete avisa cuando el ZIP no es de la fuente elegida', () => {
  const cnge = fuentePorId('CNGE');
  const estatal = new Paquete(paqueteEstatal(), unzipSync).estructura;
  const federal = new Paquete(paqueteFederal(), unzipSync).estructura;
  const otra = new Paquete(paqueteEncuesta(), unzipSync).estructura;

  assert.equal(revisarPaquete(cnge, estatal, 'x.zip'), null);

  // Un paquete de otra de las tres fuentes se procesaría con otra unidad de análisis: se
  // señala cuál es y se sugiere a dónde pertenece.
  const cruzado = revisarPaquete(cnge, federal, 'rec_huma_cngf2025_csv.zip');
  assert.equal(cruzado.tipo, 'otra-fuente');
  assert.equal(cruzado.sugerida.id, 'CNGF');
  assert.match(cruzado.mensaje, /rec_huma_cngf2025_csv\.zip/);
  assert.match(cruzado.mensaje, /CNGF 2025/);

  // Un paquete que no es de las tres no tiene fuente a la que mandarlo.
  const ajeno = revisarPaquete(cnge, otra);
  assert.equal(ajeno.tipo, 'desconocida');
  assert.equal(ajeno.sugerida, null);

  // La fuente abierta acepta cualquier cosa; solo avisa de lo que no puede comprobar.
  assert.equal(revisarPaquete(OTRA_FUENTE, estatal), null);
  assert.equal(revisarPaquete(OTRA_FUENTE, otra).tipo, 'desconocida');
  assert.equal(revisarPaquete(null, federal), null);
});
