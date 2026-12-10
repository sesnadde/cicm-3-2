import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { parseCsv } from '../public/js/core/csv.js';
import { abrirZip, ErrorZip } from '../public/js/core/zip.js';
import { ErrorPaquete, construirVariables, tituloCorto } from '../public/js/core/inegi.js';
import { Paquete } from '../public/js/core/paquete.js';
import { claveEntidad } from '../public/js/core/entidades.js';
import { ordenarDescendente } from '../public/js/core/agregacion.js';
import { interpretarManual } from '../public/js/core/manual.js';
import { calcularIndicador } from '../public/js/core/indicadores.js';
import { celda, paqueteEstatal, paqueteEstatal2024, paqueteFederal } from './fixtures.js';

test('parseCsv: comillas, comillas escapadas, CRLF, BOM y líneas vacías', () => {
  const t = '﻿a,b,c\r\n1,"x, y","di ""hola"""\r\n\r\n2,,\n3,"multi\nlínea",z';
  assert.deepEqual(parseCsv(t), [['a', 'b', 'c'], ['1', 'x, y', 'di "hola"'], ['2', '', ''], ['3', 'multi\nlínea', 'z']]);
});

test('tituloCorto quita el periodo y conserva «según» (distingue tablas)', () => {
  assert.equal(tituloCorto('Personal adscrito a las instituciones, según sexo, al cierre del año 2024.'), 'Personal adscrito a las instituciones, según sexo');
  assert.equal(tituloCorto('Solicitudes, según tipo, durante el año 2024.'), 'Solicitudes, según tipo');
  assert.equal(tituloCorto('Existencia de algún área.'), 'Existencia de algún área');
  // El momento de referencia de las preguntas de existencia también sobra en el nombre.
  assert.equal(
    tituloCorto('Existencia de algún código de ética propio, al momento de la aplicación del cuestionario.'),
    'Existencia de algún código de ética propio',
  );
});

test('estructura CNGE: metadatos, tablas, nivel, periodo y advertencia por tabla faltante', () => {
  const { estructura: e } = new Paquete(paqueteEstatal(), unzipSync);
  assert.equal(e.censo, 'CNGE');
  assert.equal(e.anio, 2025);
  assert.equal(e.titulo, 'Censo Nacional de Gobiernos Estatales 2025');
  assert.deepEqual(e.tablas.map((t) => t.clave), ['m1s1p9', 'm1s2p1', 'm1s5p5cp2', 'm1s12p1']);
  assert.equal(e.advertencias.length, 1);
  const t = e.tablas[0];
  assert.equal(t.nivel, 'Estatal');
  assert.equal(t.periodo, '2024');
  assert.deepEqual(t.unidad, { tipo: 'estado', columna: 'cve_ent' });
  assert.deepEqual(t.dimensiones.map((d) => d.columna), ['nombre1']);
});

test('la clave de entidad se reconoce aunque no se llame cve_ent (CNGE hasta 2024)', () => {
  const p = new Paquete(paqueteEstatal2024(), unzipSync);
  const e = p.estructura;
  assert.equal(e.censo, 'CNGE');
  assert.equal(e.anio, 2024);
  assert.equal(e.tipo, 'censo');
  const t = e.tablas[0];
  // La edición anterior se leía como federal: sin unidad estatal no había mapa ni agregación
  // por entidad en ninguna de sus 215 tablas.
  assert.equal(t.nivel, 'Estatal');
  assert.deepEqual(t.unidad, { tipo: 'estado', columna: 'entidad_a' });
  // `entidad_a` es la unidad, así que no se ofrece además como desagregación.
  assert.ok(!t.dimensiones.some((d) => d.columna === 'entidad_a'));

  const [s] = p.calcular('m1s1p8', [t.variables.find((v) => v.columnas.total).id]);
  // Las claves se normalizan a dos dígitos (01, 14) como en las ediciones nuevas, y el nombre
  // de la entidad sale del catálogo `entidad_a`, no de `cve_ent`.
  assert.deepEqual(s.filas.map((f) => f.clave), ['01', '14']);
  assert.equal(s.filas[0].unidad, 'Aguascalientes');
  assert.deepEqual([s.filas[0].total.v, s.filas[0].hombres.v, s.filas[0].mujeres.v], [135, 78, 57]);
  // La fila "TOTAL" de Jalisco no se suma dos veces.
  assert.deepEqual([s.filas[1].unidad, s.filas[1].total.v], ['Jalisco', 500]);
});

test('las categorías de una tabla son columnas de una variable, una por sexo', () => {
  const { estructura: e } = new Paquete(paqueteEstatal(), unzipSync);
  const vars = e.tablas[0].variables;
  // Antes había una variable por categoría (Total, Confianza, Ocupadas); ahora una por sexo.
  assert.deepEqual(vars.map((v) => v.id), ['m1s1p9:regtt', 'm1s1p9:reg1', 'm1s1p9:reg2', 'm1s1p9:regnt', 'm1s1p9:#registros']);
  const [total, hombres, , noEspecificado] = vars;
  assert.deepEqual(hombres.desglose, [{ clave: 'confianza', etiqueta: 'Confianza' }, { clave: 'ocupadas', etiqueta: 'Ocupadas' }]);
  assert.deepEqual(hombres.columnas, { total: 'reg1', confianza: 'reg3', ocupadas: 'reg5' });
  // La fuente no publica el total de "Ocupadas": no se inventa sumando sus sexos, no tiene columna.
  assert.deepEqual(total.columnas, { total: 'regtt', confianza: 'regs1' });
  assert.equal(total.etiqueta, 'Total (columnas: Confianza)');
  // El nombre es solo lo que distingue a la variable dentro de su tabla; el asunto de la tabla
  // va en `pregunta`, igual para todas sus variables.
  assert.equal(hombres.nombre, 'Hombres');
  assert.equal(hombres.pregunta, 'Personal adscrito a las instituciones de la Administración Pública, según régimen de contratación y sexo');
  // "Total - No especificado" es el tercer sexo, no una categoría más
  assert.deepEqual(noEspecificado.columnas, { total: 'regnt', confianza: 'reg7', ocupadas: 'reg8' });
  const marcas = e.tablas[1].variables.find((v) => v.columnas.total === 'medpre1');
  assert.match(marcas.etiqueta, /registros marcados/);
});

test('en columnas de marca, «Mujeres» es una categoría y no un sexo', () => {
  const marca = '1, NA, NSS, ND, NP, NULL';
  const [v] = construirVariables('m1s3p7', 'Programas', [
    { columna: 'gpovul1', descripcion: 'Grupo vulnerable - Mujeres', codigo: marca },
    { columna: 'gpovul2', descripcion: 'Grupo vulnerable - Juventudes', codigo: marca },
  ]);
  assert.equal(v.etiqueta, 'Grupo vulnerable (registros marcados) (columnas: Mujeres · Juventudes)');
  // La columna no se puede llamar «mujeres»: ese nombre es el del sexo en las demás variables.
  assert.deepEqual(v.desglose, [{ clave: 'mujeres_2', etiqueta: 'Mujeres' }, { clave: 'juventudes', etiqueta: 'Juventudes' }]);
  // El rubro no tiene total publicado: solo sus columnas (la columna Total queda en "—").
  assert.deepEqual(v.columnas, { mujeres_2: 'gpovul1', juventudes: 'gpovul2' });
});

test('una pregunta de respuesta cerrada es una variable, no una desagregación', () => {
  const { estructura: e } = new Paquete(paqueteEstatal(), unzipSync);
  const t = e.tablas.find((x) => x.clave === 'm1s12p1');
  // Las preguntas se marcan como variables; la única desagregación que queda es la institución,
  // y esa no puede ir en columnas (serían cientos).
  assert.deepEqual(t.variables.map((v) => v.id), ['m1s12p1:@rnspni1', 'm1s12p1:@rnspni2', 'm1s12p1:#registros']);
  assert.deepEqual(t.dimensiones, [{ columna: 'nombre1', etiqueta: 'Nombre de las instituciones', soloFilas: true }]);
  const [v] = t.variables;
  assert.equal(v.pregunta, 'Existencia de mecanismos de control archivístico en las instituciones');
  assert.equal(v.nombre, 'Cuadro general de clasificación archivística');
  assert.equal(v.etiqueta, 'Cuadro general de clasificación archivística (respuestas: No aplica · Sí · No · No identificado)');
  // En una tabla con cantidades la misma columna sigue sirviendo para desglosarlas.
  const conCantidades = e.tablas.find((x) => x.clave === 'm1s2p1');
  assert.ok(conCantidades.variables.some((x) => x.id === 'm1s2p1:@tramitse_r'));
  assert.deepEqual(conCantidades.dimensiones.map((d) => d.columna), ['tramitse_r']);
});

test('cuenta los registros de cada respuesta: una columna por respuesta contestada', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [cuadro, catalogo] = p.calcular('m1s12p1', ['m1s12p1:@rnspni1', 'm1s12p1:@rnspni2']);
  // «No aplica» no lo contestó nadie: una columna en cero no se muestra. Lo que no viene en el
  // catálogo (aquí, sin respuesta) sí, al final: la suma de las columnas es el total.
  assert.deepEqual(cuadro.desglose, [
    { clave: 'si', etiqueta: 'Sí' },
    { clave: 'no', etiqueta: 'No' },
    { clave: 'no_identificado', etiqueta: 'No identificado' },
    { clave: 'sin_respuesta', etiqueta: 'Sin respuesta' },
  ]);
  assert.deepEqual(cuadro.filas.map((f) => [f.unidad, f.total.v, f.si.v, f.no.v, f.no_identificado.v, f.sin_respuesta.v]), [
    ['Aguascalientes', 3, 1, 1, 0, 1],
    ['Baja California', 1, 0, 0, 1, 0],
  ]);
  // «01» y «1» son la misma respuesta: la institución con «01» cuenta en «Sí».
  assert.deepEqual(catalogo.filas.map((f) => [f.unidad, f.si.v, f.no.v, f.no_identificado.v]), [
    ['Aguascalientes', 2, 0, 1],
    ['Baja California', 0, 1, 0],
  ]);
  // El total son los registros de la entidad: el denominador de «cuántas instituciones sí».
  const porcentaje = calcularIndicador('A.si / A.total * 100', { A: cuadro });
  assert.deepEqual(porcentaje.map((f) => [f.unidad, f.total.v]), [['Aguascalientes', (1 / 3) * 100], ['Baja California', 0]]);
});

test('una pregunta desagregada por institución abre una fila por institución', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [s] = p.calcular('m1s12p1', ['m1s12p1:@rnspni1'], 'nombre1');
  assert.deepEqual(s.filas.map((f) => [f.unidad, f.categoria, f.total.v, f.si.v]), [
    ['Aguascalientes', 'DESPACHO', 1, 1],
    ['Aguascalientes', 'INSTITUTO', 1, 0],
    ['Aguascalientes', 'SECRETARIA', 1, 0],
    ['Baja California', 'DESPACHO', 1, 0],
  ]);
});

test('agrega por entidad: orden de columnas distinto, fila TOTAL excluida, códigos y sumas parciales', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [total, hombres, registros] = p.calcular('m1s1p9', ['m1s1p9:regtt', 'm1s1p9:reg1', 'm1s1p9:#registros']);
  assert.deepEqual(total.filas.map((f) => [f.clave, f.unidad]), [['01', 'Aguascalientes'], ['02', 'Baja California'], ['09', 'Ciudad de México']]);
  assert.deepEqual(total.filas[0].total, celda(138));
  assert.deepEqual(total.filas[1].total, celda(null, 'NA')); // solo NA
  assert.deepEqual(total.filas[2].total, celda(10)); // la fila TOTAL no se duplica
  assert.deepEqual(total.filas[0].confianza, celda(51, null, true)); // 51 + NSS → parcial
  assert.equal(total.filas[0].ocupadas, undefined); // la fuente no publica su total
  assert.deepEqual(hombres.filas[0].total, celda(76));
  assert.deepEqual(hombres.filas[0].ocupadas, celda(4));
  assert.deepEqual(hombres.filas[2].ocupadas, celda(null)); // vacío
  assert.deepEqual(registros.filas.map((f) => f.total.v), [2, 1, 1]);
});

test('desagrega por categoría de catálogo y suma marcas', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [sol] = p.calcular('m1s2p1', ['m1s2p1:esturett'], 'tramitse_r');
  assert.deepEqual(sol.filas.map((f) => [f.unidad, f.categoria, f.total.v ?? f.total.c]), [
    ['Aguascalientes', 'Pago de impuestos', 100],
    ['Aguascalientes', 'Licencia de construcción, obra', 50],
    ['Baja California', 'Pago de impuestos', 'NSS'],
    ['Baja California', 'Licencia de construcción, obra', 'NA'],
  ]);
  const [marcas] = p.calcular('m1s2p1', ['m1s2p1:medpre1']);
  assert.deepEqual(marcas.filas.map((f) => f.total.v), [1, 1]);
  assert.throws(() => p.calcular('m1s2p1', ['m1s2p1:esturett'], 'no_existe'), /no se puede desagregar/);
});

test('desagrega en columnas: el sexo deja de abrir filas y pasa a las columnas clásicas', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [filas] = p.calcular('m1s5p5cp2', ['m1s5p5cp2:ingbrut'], 'sexo');
  assert.deepEqual(filas.filas.map((f) => [f.unidad, f.categoria]), [
    ['Aguascalientes', 'Hombre'], ['Aguascalientes', 'Mujer'],
    ['Baja California', 'Hombre'], ['Baja California', 'Mujer'],
    ['Ciudad de México', 'Hombre'],
  ]);

  const [cols] = p.calcular('m1s5p5cp2', ['m1s5p5cp2:ingbrut'], 'sexo', 'columnas');
  // Hombre y Mujer son los sexos clásicos: la serie queda como las que el censo ya desglosa por
  // sexo (sin desglose propio), así que el mapa, los rótulos y A.mujeres funcionan igual.
  assert.equal(cols.desglose, null);
  assert.deepEqual(cols.filas.map((f) => [f.clave, f.unidad, f.categoria]), [
    ['01', 'Aguascalientes', ''], ['02', 'Baja California', ''], ['09', 'Ciudad de México', ''],
  ]);
  assert.deepEqual(cols.filas[0].hombres, celda(1218883));
  assert.deepEqual(cols.filas[0].mujeres, celda(632817));
  assert.deepEqual(cols.filas[0].total, celda(1851700)); // todos los registros de la entidad
  assert.equal(cols.filas[0].no_especificado, null); // la fuente no trae ese sexo
  // El total se calcula sobre los registros, no sumando columnas: NSS sigue marcando parcial.
  assert.deepEqual(cols.filas[1].hombres, celda(null, 'NSS'));
  assert.deepEqual(cols.filas[1].total, celda(500, null, true));
  // Una entidad sin registros de un sexo deja esa columna vacía, no en cero.
  assert.equal(cols.filas[2].mujeres, null);
});

test('desagrega en columnas: con columnas propias se cruzan categoría y columna', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [hombres] = p.calcular('m1s1p9', ['m1s1p9:reg1'], 'nombre1', 'columnas');
  assert.deepEqual(hombres.desglose.map((d) => d.etiqueta), [
    'DESPACHO – Total', 'DESPACHO – Confianza', 'DESPACHO – Ocupadas',
    'SECRETARIA – Total', 'SECRETARIA – Confianza', 'SECRETARIA – Ocupadas',
    'SECRETARIA DE FINANZAS, ADMINISTRACION – Total',
    'SECRETARIA DE FINANZAS, ADMINISTRACION – Confianza',
    'SECRETARIA DE FINANZAS, ADMINISTRACION – Ocupadas',
  ]);
  const ags = hombres.filas.find((f) => f.clave === '01');
  assert.deepEqual(ags.despacho_total, celda(66));
  assert.deepEqual(ags.secretaria_de_fina_total, celda(10));
  assert.deepEqual(ags.total, celda(76)); // las dos instituciones de Aguascalientes
  assert.equal(ags.secretaria_total, null); // esa institución no está en Aguascalientes

  // Número de registros: la columna de cada categoría cuenta sus filas y «total» todas.
  const [registros] = p.calcular('m1s1p9', ['m1s1p9:#registros'], 'nombre1', 'columnas');
  assert.deepEqual(registros.filas.find((f) => f.clave === '01').total, celda(2));
  assert.deepEqual(registros.filas.find((f) => f.clave === '01').despacho, celda(1));
});

test('desagregar en columnas exige una dimensión y respeta el tope de columnas', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  assert.throws(() => p.calcular('m1s2p1', ['m1s2p1:esturett'], null, 'columnas'), /elegir por qué columna/);
  assert.throws(() => p.calcular('m1s2p1', ['m1s2p1:esturett'], 'tramitse_r', 'filas y columnas'), /Desagregación desconocida/);
});

test('un indicador compara las columnas de sexo que creó la desagregación', () => {
  const p = new Paquete(paqueteEstatal(), unzipSync);
  const [cols] = p.calcular('m1s5p5cp2', ['m1s5p5cp2:ingbrut'], 'sexo', 'columnas');
  const brecha = calcularIndicador('A.mujeres / A.hombres * 100', { A: cols });
  assert.deepEqual(brecha.map((f) => [f.unidad, f.total?.v ?? null]), [
    ['Aguascalientes', (632817 / 1218883) * 100],
    ['Baja California', null], // hombres = NSS
    ['Ciudad de México', null], // la fuente no trae mujeres
  ]);
});

test('CNGF: unidad por institución (catálogo) o total federal', () => {
  const p = new Paquete(paqueteFederal(), unzipSync);
  const [t3, t20] = p.estructura.tablas;
  assert.equal(t3.nivel, 'Federal');
  assert.deepEqual(t3.unidad, { tipo: 'institucion', columna: 'instadmi_j' });
  const [inst] = p.calcular('m1s2p3', ['m1s2p3:sexostt']);
  assert.deepEqual(inst.filas.map((f) => [f.unidad, f.total.v, f.hombres.v, f.mujeres.v]), [
    ['OFICINA DE LA PRESIDENCIA', 510, 275, 235],
    ['SECRETARIA DE GOBERNACION', 3327, 1627, 1700],
  ]);
  assert.equal(t20.unidad.tipo, 'nacional');
  const [nac] = p.calcular('m1s2p20', ['m1s2p20:acfoic1']);
  assert.deepEqual(nac.filas.map((f) => [f.unidad, f.total.v]), [['Total federal', 1660]]);
});

test('acepta ZIP con carpeta contenedora y archivos en Windows-1252', () => {
  const latin1 = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
  const p = new Paquete(paqueteEstatal({ prefijo: 'descarga/', codificar: latin1 }), unzipSync);
  assert.equal(p.estructura.tablas[0].unidad.tipo, 'estado');
  assert.equal(p.estructura.catalogos.cve_ent['9'], 'Ciudad de México');
});

// El CNGF 2023 y 2024 publican el ZIP con rutas "conjunto_de_datos\0_indice_cngf2024.csv".
test('acepta ZIP con rutas separadas por backslash (CNGF 2023 y 2024)', () => {
  const p = new Paquete(paqueteEstatal({ separador: '\\' }), unzipSync);
  // Mismo resultado que con "/": solo advierte de la tabla que el propio índice deja sin archivos.
  assert.deepEqual(p.estructura.advertencias, new Paquete(paqueteEstatal(), unzipSync).estructura.advertencias);
  assert.equal(p.estructura.tablas.length, 4);
  const [s] = p.calcular('m1s1p9', ['m1s1p9:regtt']);
  assert.equal(s.filas.find((f) => f.clave === '01').total.v, 138);
});

test('rechaza ZIP ajenos, dañados o con compresión anómala', () => {
  assert.throws(() => new Paquete(zipSync({ 'a.csv': strToU8('x') }), unzipSync), ErrorPaquete);
  assert.throws(() => new Paquete(strToU8('no soy un zip'), unzipSync), ErrorZip);
  const bomba = zipSync({ 'x.csv': new Uint8Array(3 * 1024 * 1024) }, { level: 9 });
  assert.throws(() => abrirZip(bomba, unzipSync), /compresión anómala/);
  assert.throws(() => abrirZip(paqueteEstatal(), unzipSync, { entradas: 3, bytesPorArchivo: 1e9, bytesTotales: 1e9, razonCompresion: 1e9 }), /más de 3 archivos/);
});

test('captura manual: coma o tabulador, nombres con comas, códigos, plantilla vacía y errores', () => {
  const { filas, errores } = interpretarManual('Jalisco, 100, 40, 60\n14 Jalisco, 1\nCDMX, NSS\nColima, \n\tx\nAtlantis, 5', 'Estatal');
  assert.deepEqual(filas.map((f) => [f.clave, f.unidad, f.total.v ?? f.total.c, f.hombres?.v]), [['14', 'Jalisco', 100, 40], ['09', 'Ciudad de México', 'NSS', null]]);
  assert.equal(errores.length, 3); // repetido, sin valores, entidad desconocida
  const fed = interpretarManual('SECRETARIA DE FINANZAS, ADMINISTRACION, 7\nOTRA\t1,234.5', 'Federal');
  assert.deepEqual(fed.filas.map((f) => [f.unidad, f.total.v, f.hombres]), [['SECRETARIA DE FINANZAS, ADMINISTRACION', 7, null], ['OTRA', 1234.5, null]]);
});

test('claveEntidad reconoce claves, nombres y alias', () => {
  assert.equal(claveEntidad('14'), '14');
  assert.equal(claveEntidad('9 Ciudad de México'), '09');
  assert.equal(claveEntidad('michoacán'), '16');
  assert.equal(claveEntidad('CDMX'), '09');
  assert.equal(claveEntidad('Estado de México'), '15');
  assert.equal(claveEntidad('Atlantis'), null);
});

test('ordenarDescendente: de mayor a menor y los que no traen cifra al final, por nombre', () => {
  const renglones = [
    { nombre: 'Zacatecas', celda: celda(10) },
    { nombre: 'Yucatán', celda: celda(null, 'ND') },
    { nombre: 'Colima', celda: celda(-4) },
    { nombre: 'Aguascalientes', celda: undefined },
    { nombre: 'Jalisco', celda: celda(97.5) },
    { nombre: 'Durango', celda: celda(0) },
  ];
  assert.deepEqual(ordenarDescendente(renglones).map((r) => r.nombre),
    ['Jalisco', 'Zacatecas', 'Durango', 'Colima', 'Aguascalientes', 'Yucatán']);
  // No altera el arreglo que recibe: la tabla y la gráfica lo reutilizan.
  assert.equal(renglones[0].nombre, 'Zacatecas');
});
