// Microdatos de encuesta (ENCIG): estructura, estimación con factor de expansión, respuestas
// como columnas de una misma variable y lectura por trozos de los CSV grandes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { crearLectorCsv, parseCsv } from '../public/js/core/csv.js';
import { interpretarRangos, leerCatalogoMicro, subpaquetes } from '../public/js/core/encig.js';
import { Paquete } from '../public/js/core/paquete.js';
import { componentesDe, componentesPresentes, etiquetasComponentes, resumenDe } from '../public/js/core/agregacion.js';
import { calcularIndicador, calcularIndicadorTotal } from '../public/js/core/indicadores.js';
import { filasLargas } from '../public/js/core/exportar.js';
import { celda, paqueteEncuesta, paqueteEstatal, redondear } from './fixtures.js';

const abrir = (opciones) => new Paquete(paqueteEncuesta(opciones), unzipSync);
/** Valores de una fila (o de un resumen) por columna, sin el envoltorio de celda. */
const valores = (fila) => Object.fromEntries(Object.entries(fila)
  .filter(([k, v]) => !['clave', 'unidad', 'categoria'].includes(k) && v != null)
  .map(([k, c]) => [k, c.v ?? c.c]));
const porEtiqueta = (tabla, series) => Object.fromEntries(series.map((s) => [tabla.variables.find((v) => v.id === s.variableId).etiqueta, s]));

test('lector CSV por trozos: el corte puede caer en cualquier posición', () => {
  const texto = '﻿a,b,c\r\n1,"x, y","di ""hola"""\r\n\r\n2,,\n3,"multi\nlínea",z\r4,fin,';
  const esperado = parseCsv(texto);
  assert.equal(esperado.length, 5);
  for (let corte = 1; corte < texto.length; corte++) {
    const filas = [];
    const lector = crearLectorCsv((f) => filas.push(f));
    lector.escribir(texto.slice(0, corte));
    lector.escribir(texto.slice(corte));
    lector.fin();
    assert.deepEqual(filas, esperado, `corte en ${corte}`);
  }
});

test('interpretarRangos distingue categorías, cantidades y texto', () => {
  assert.deepEqual(interpretarRangos(['1', '2', '9']), { clase: 'categoria', codigos: ['1', '2', '9'] });
  assert.deepEqual(interpretarRangos(['01…10', '99']), { clase: 'numero', min: 1, max: 10, centinelas: ['99'] });
  // Los códigos que no son "todo nueves" amplían el rango en vez de ser no respuesta.
  assert.deepEqual(interpretarRangos(['00', '97', '98', '99', '01…96']), { clase: 'numero', min: 0, max: 98, centinelas: ['99'] });
  assert.deepEqual(interpretarRangos(['00', '01, …, 09', '10', '99']), { clase: 'numero', min: 0, max: 10, centinelas: ['99'] });
  assert.equal(interpretarRangos(['Mínimo 6 caracteres']).clase, 'texto');
  assert.equal(interpretarRangos(['DDMMAAAA']).clase, 'texto');
  assert.equal(interpretarRangos(['0100001.01, …, 3299999.05']).clase, 'texto'); // identificadores
});

test('el catálogo se corta en el primer código repetido (bloques de otras columnas)', () => {
  const filas = parseCsv('P1_1,descrip\n1,Sí\n2,No\n9,No sabe\n1,Bloque de otra columna\n');
  assert.deepEqual(leerCatalogoMicro(filas), { 1: 'Sí', 2: 'No', 9: 'No sabe' });
});

test('detecta las carpetas de sección y no confunde un censo con una encuesta', () => {
  const rutas = ['a/conjunto_de_datos/a.csv', 'a/diccionario_de_datos/diccionario_de_datos_a.csv'];
  assert.deepEqual(subpaquetes(rutas).map((s) => s.carpeta), ['a']);
  assert.deepEqual(subpaquetes(['conjunto_de_datos/0_indice_cnge2025.csv']), []);
  // Un paquete de censo se sigue leyendo como censo aunque venga dentro de una carpeta.
  const censo = new Paquete(paqueteEstatal({ prefijo: 'descarga/' }), unzipSync);
  assert.equal(censo.estructura.censo, 'CNGE');
  assert.equal(censo.estructura.tipo, 'censo');
});

test('estructura de microdatos: secciones, metadatos, factores y columnas de control', () => {
  const { estructura: e } = abrir();
  assert.equal(e.censo, 'ENCTEST');
  assert.equal(e.anio, 2025);
  assert.equal(e.tipo, 'microdatos');
  assert.equal(e.titulo, 'Encuesta de prueba 2025');
  assert.equal(e.identificador, 'PRUEBA-ENCTEST-2025');
  assert.deepEqual(e.advertencias, []);
  // ID_PER, CVE_ENT, NOM_ENT, FAC_* y el texto libre no son preguntas; CVE_AREAM y EST solo
  // sirven para desagregar; P1_3 es una clave disfrazada de cantidad.
  assert.deepEqual(e.tablas.map((t) => t.clave), ['01_sec_1.P1_1', '01_sec_1.P1_2', '02_sec_2.SEXO', '02_sec_2.EDAD']);
  const [p1, p2, sexo, edad] = e.tablas;
  assert.equal(p1.titulo, '¿Confía en el gobierno?');
  assert.equal(p1.nivel, 'Estatal');
  assert.deepEqual(p1.unidad, { tipo: 'estado', columna: 'CVE_ENT' });
  assert.equal(p1.factor, 'FAC_P18');
  assert.equal(sexo.factor, 'FAC_VIV'); // cada sección usa el factor que publica
  assert.match(p1.contenido, /Confianza y calificación del gobierno/); // descripción del índice
  assert.deepEqual(p1.dimensiones.map((d) => d.columna), ['CVE_AREAM', 'P1_2', 'P1_3', 'EST']);
  // La pregunta es UNA variable y sus respuestas son sus columnas, no variables sueltas.
  // El texto de la pregunta va aparte del nombre: dentro de él se repetiría en cada variable.
  assert.deepEqual(p1.variables.map((v) => v.nombre), ['Respuestas', 'Número de registros (muestra)']);
  assert.deepEqual(new Set(p1.variables.map((v) => v.pregunta)), new Set(['¿Confía en el gobierno?']));
  assert.equal(p1.variables[0].etiqueta, 'Respuestas: Sí · No · No sabe');
  assert.deepEqual(p1.variables[0].desglose.map((d) => [d.clave, d.etiqueta, d.codigo]), [['si', 'Sí', '1'], ['no', 'No', '2'], ['no_sabe', 'No sabe', '9']]);
  // Suma y promedio no miden lo mismo ni comparten unidad: siguen siendo variables distintas.
  assert.deepEqual(p2.variables.map((v) => v.etiqueta), [
    'Suma', 'Promedio', 'Respuestas: Con valor válido · No sabe / no responde', 'Número de registros (muestra)',
  ]);
  assert.deepEqual(p2.variables[2].desglose.map((d) => d.clave), ['con_valor_valido', 'no_sabe_no_responde']);
  assert.equal(edad.variables[2].desglose.at(-1).etiqueta, 'No sabe / no responde (99)'); // sin catálogo
  // La edad toma demasiados valores para ser una desagregación, y las columnas de la otra
  // sección no se cruzan: cada tabla solo desagrega por lo que hay en su propio archivo.
  assert.deepEqual(sexo.dimensiones, []);
});

test('las respuestas se estiman con el factor de expansión y van en columnas', () => {
  const p = abrir();
  const [tabla] = p.estructura.tablas;
  const s = porEtiqueta(tabla, p.calcular(tabla.clave, tabla.variables.map((v) => v.id)));
  const pregunta = s['Respuestas: Sí · No · No sabe'];
  assert.deepEqual(pregunta.desglose, [{ clave: 'si', etiqueta: 'Sí' }, { clave: 'no', etiqueta: 'No' }, { clave: 'no_sabe', etiqueta: 'No sabe' }]);
  assert.deepEqual(pregunta.filas.map((f) => [f.clave, f.unidad, valores(f)]), [
    ['01', 'Aguascalientes', { total: 350, si: 100, no: 200, no_sabe: 50 }],
    ['09', 'Ciudad de México', { total: 300, si: 300, no: 0, no_sabe: 0 }],
  ]);
  // La columna «total» son todas las respuestas: la fila sin responder cuenta como registro,
  // no como respuesta.
  assert.deepEqual(valores(pregunta.resumen), { total: 650, si: 400, no: 200, no_sabe: 50 });
  const registros = s['Número de registros (muestra)'];
  assert.deepEqual(registros.filas.map((f) => f.total.v), [3, 2]);
  assert.deepEqual(registros.resumen.total, celda(5));
  assert.equal(registros.desglose, null); // una sola columna: no tiene desglose
  assert.equal(pregunta.filas[0].hombres, undefined); // una encuesta no trae columnas de sexo
});

test('las columnas de la pregunta funcionan como componentes en todo el portal', () => {
  const p = abrir();
  const [tabla] = p.estructura.tablas;
  const [calculo] = p.calcular(tabla.clave, [tabla.variables[0].id]);
  const serie = { nombre: '¿Confía en el gobierno?', tipo: 'variable', nivel: 'Estatal', ...calculo };
  assert.deepEqual(componentesDe(serie), ['total', 'si', 'no', 'no_sabe']);
  assert.deepEqual(componentesPresentes([serie]), ['total', 'si', 'no', 'no_sabe']);
  assert.deepEqual(etiquetasComponentes([serie]), {
    total: 'Total', hombres: 'Hombres', mujeres: 'Mujeres', no_especificado: 'No especificado', si: 'Sí', no: 'No', no_sabe: 'No sabe',
  });
  // El total agregado se suma columna por columna, igual que el de una variable de censo.
  assert.deepEqual(valores(resumenDe(serie)), { total: 650, si: 400, no: 200, no_sabe: 50 });
  // Un indicador puede nombrar cada respuesta: porcentaje de «Sí» sobre el total de respuestas.
  assert.equal(calcularIndicadorTotal('A.si / A.total * 100', { A: serie }).total.v, 400 / 650 * 100);
  assert.deepEqual(calcularIndicador('A.si / A.total * 100', { A: serie }).map((f) => redondear(f.total.v)), [28.57, 100]);
  // Sin componente explícito, el indicador se calcula columna por columna.
  assert.deepEqual(valores(calcularIndicador('A * 2', { A: serie })[0]), { total: 700, si: 200, no: 400, no_sabe: 100 });
  assert.throws(() => calcularIndicador('A.mujeres', { A: serie }), /escribe total, si, no o no_sabe/);
  // La exportación usa los nombres de las respuestas como encabezados de columna.
  assert.deepEqual(filasLargas([serie])[0].slice(12, 16), ['Total', 'Sí', 'No', 'No sabe']);
});

test('promedia excluyendo los códigos de no respuesta y no suma promedios por entidad', () => {
  const p = abrir();
  const tabla = p.estructura.tablas[1];
  const s = porEtiqueta(tabla, p.calcular(tabla.clave, tabla.variables.map((v) => v.id)));
  assert.deepEqual(s['Suma'].filas.map((f) => f.total.v), [100 * 8 + 200 * 4, 300 * 10]);
  assert.deepEqual(s['Promedio'].filas.map((f) => f.total.v), [5.3333, 10]);
  // El total agregado se calcula sobre todos los registros: 4600 / 600, no (5.3333 + 10) / 2.
  assert.deepEqual(s['Promedio'].resumen.total, celda(7.6667));
  assert.deepEqual(s['Suma'].resumen.total, celda(4600));
  // Los casos con valor válido y la no respuesta sí son columnas de una misma variable.
  assert.deepEqual(s['Respuestas: Con valor válido · No sabe / no responde'].filas.map(valores), [
    { total: 350, con_valor_valido: 300, no_sabe_no_responde: 50 },
    { total: 300, con_valor_valido: 300, no_sabe_no_responde: 0 },
  ]);
  // Sin ningún valor válido no hay promedio (la edad 99 es "no especificado").
  const edad = p.estructura.tablas[3];
  const se = porEtiqueta(edad, p.calcular(edad.clave, edad.variables.map((v) => v.id)));
  assert.deepEqual(se['Promedio'].filas.map((f) => [f.clave, f.total.v ?? f.total.c]), [['01', 36.6667], ['09', 'NA']]);
});

test('desagrega por otra pregunta de la misma sección', () => {
  const p = abrir();
  const [tabla] = p.estructura.tablas;
  const [pregunta] = p.calcular(tabla.clave, [tabla.variables[0].id], 'CVE_AREAM');
  // Las categorías van en el orden de su clave (00 antes que 14), como en los censos, y cada
  // una conserva las columnas de la pregunta.
  assert.deepEqual(pregunta.filas.map((f) => [f.unidad, f.categoria, valores(f)]), [
    ['Aguascalientes', 'Resto de ciudades', { total: 50, si: 0, no: 0, no_sabe: 50 }],
    ['Aguascalientes', 'Aguascalientes', { total: 300, si: 100, no: 200, no_sabe: 0 }],
    ['Ciudad de México', 'Ciudad de México', { total: 300, si: 300, no: 0, no_sabe: 0 }],
  ]);
  assert.throws(() => p.calcular(tabla.clave, [tabla.variables[0].id], 'SEXO'), /no se puede desagregar/);
});

test('desagrega en columnas: el sexo pasa a las columnas clásicas y el promedio sigue siendo exacto', () => {
  const p = abrir();
  const edad = p.estructura.tablas[3];
  const se = porEtiqueta(edad, p.calcular(edad.clave, edad.variables.map((v) => v.id), 'SEXO', 'columnas'));
  const promedio = se['Promedio'];
  assert.equal(promedio.desglose, null); // Hombre y Mujer son las columnas clásicas de sexo
  // Una fila por entidad: el promedio de cada sexo y el de la entidad entera, que NO es el
  // promedio de los promedios (se vuelve a pesar con el factor de expansión).
  assert.deepEqual(promedio.filas.map((f) => [f.clave, valores(f)]), [
    ['01', { total: 36.6667, hombres: 30, mujeres: 40 }],
    ['09', { total: 'NA', mujeres: 'NA' }], // la edad 99 es "no especificado"; no hay hombres
  ]);
  assert.equal(promedio.filas[1].hombres, null);
  // El total agregado se pivota igual, sobre todos los registros.
  assert.deepEqual(valores(promedio.resumen), { total: 36.6667, hombres: 30, mujeres: 40 });
  // Y así un indicador puede comparar los sexos de la misma entidad.
  assert.deepEqual(calcularIndicador('A.mujeres - A.hombres', { A: promedio })[0].total, celda(10));

  // Una pregunta con respuestas propias cruza sus columnas con las de la desagregación.
  const [tabla] = p.estructura.tablas;
  const [cruce] = p.calcular(tabla.clave, [tabla.variables[0].id], 'CVE_AREAM', 'columnas');
  assert.deepEqual(cruce.desglose.map((d) => d.etiqueta).slice(0, 4), [
    'Resto de ciudades – Total', 'Resto de ciudades – Sí', 'Resto de ciudades – No', 'Resto de ciudades – No sabe',
  ]);
  const ags = cruce.filas.find((f) => f.clave === '01');
  assert.deepEqual([ags.total, ags.aguascalientes_si, ags.resto_de_ciudades_no_sabe], [celda(350), celda(100), celda(50)]);
});

test('las peticiones del mismo archivo se resuelven en una sola pasada', () => {
  const p = abrir();
  const [p1, p2] = p.estructura.tablas;
  let pasadas = 0;
  const series = p.calcularVarias(
    [{ tabla: p1.clave, variables: [p1.variables[0].id] }, { tabla: p2.clave, variables: [p2.variables[0].id] }],
    (fraccion) => { if (fraccion === 1) pasadas++; },
  );
  assert.equal(pasadas, 1);
  assert.deepEqual(series.map((s) => [s.tabla, s.filas[0].total.v]), [[p1.clave, 350], [p2.clave, 1600]]);
});

test('acepta los finales de línea de la ENCIG (CR solo) y también CRLF o LF', () => {
  for (const fin of ['\r', '\r\n', '\n']) {
    const p = abrir({ fin });
    const [tabla] = p.estructura.tablas;
    const [pregunta] = p.calcular(tabla.clave, [tabla.variables[0].id]);
    assert.deepEqual(pregunta.filas.map((f) => f.si.v), [100, 300], `fin de línea ${JSON.stringify(fin)}`);
  }
});
