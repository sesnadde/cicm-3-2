// Metodología de viabilidad: criterios, escala, puntaje y matriz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CASOS_EJEMPLO, CRITERIOS, ESCALA, PUNTAJE_MAXIMO,
  criteriosRespondidos, esCalificacion, estaCompleta, filasDetalle, filasMatriz, nuevaEvaluacion, porcentajeViabilidad, puntajeTotal,
} from '../public/js/core/viabilidad.js';

const todas = (valor) => Object.fromEntries(CRITERIOS.map((c) => [c.clave, valor]));

test('los diez criterios tienen clave única, pregunta guía y definición', () => {
  assert.equal(CRITERIOS.length, 10);
  assert.deepEqual(CRITERIOS.map((c) => c.clave), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10']);
  for (const c of CRITERIOS) {
    assert.ok(c.nombre, `${c.clave} sin nombre`);
    assert.match(c.pregunta, /^¿.+\?$/, `${c.clave}: la operacionalización es una pregunta guía`);
    assert.ok(c.definicion.length > 80, `${c.clave} sin definición`);
  }
  // La evidencia estadística solo se pide en los criterios que la metodología señala.
  assert.deepEqual(CRITERIOS.filter((c) => c.apoyo).map((c) => c.clave), ['C8', 'C9']);
});

test('la escala es ordinal de tres valores: 2 sí, 1 parcialmente, 0 no', () => {
  assert.deepEqual(ESCALA.map((e) => e.valor), [2, 1, 0]);
  assert.deepEqual(ESCALA.map((e) => e.etiqueta), ['Sí', 'Parcialmente', 'No']);
  assert.equal(PUNTAJE_MAXIMO, 20);
  assert.ok([0, 1, 2].every(esCalificacion));
  // Nada más cuenta como calificación: ni 3, ni texto, ni vacío.
  assert.ok(![3, -1, '2', null, undefined, true].some(esCalificacion));
});

test('puntaje y porcentaje: (total ÷ 20) × 100, sin redondeos', () => {
  assert.equal(puntajeTotal(todas(2)), 20);
  assert.equal(porcentajeViabilidad(todas(2)), 100);
  assert.equal(puntajeTotal(todas(0)), 0);
  assert.equal(porcentajeViabilidad(todas(0)), 0);
  // El ejemplo del documento: 2 puntos en tres criterios, 1 en dos y 0 en cinco → 8 puntos, 40%.
  const ejemplo = { C1: 2, C2: 1, C3: 2, C4: 0, C5: 1, C6: 2, C7: 0, C8: 0, C9: 0, C10: 0 };
  assert.equal(puntajeTotal(ejemplo), 8);
  assert.equal(porcentajeViabilidad(ejemplo), 40);
  // Sin decimales sobrantes en ningún puntaje posible.
  for (let p = 0; p <= PUNTAJE_MAXIMO; p++) {
    const respuestas = Object.fromEntries(CRITERIOS.map((c, i) => [c.clave, Math.max(0, Math.min(2, p - i * 2))]));
    assert.equal(porcentajeViabilidad(respuestas), puntajeTotal(respuestas) * 5);
    assert.equal(String(porcentajeViabilidad(respuestas)), String(Math.round(porcentajeViabilidad(respuestas))));
  }
});

test('una evaluación solo está completa con los diez criterios respondidos', () => {
  const vacia = nuevaEvaluacion();
  assert.equal(criteriosRespondidos(vacia.respuestas), 0);
  assert.equal(estaCompleta(vacia.respuestas), false);
  const casi = { ...todas(2), C7: null };
  assert.equal(criteriosRespondidos(casi), 9);
  assert.equal(estaCompleta(casi), false);
  assert.equal(puntajeTotal(casi), 18); // lo no respondido no suma
  assert.equal(estaCompleta(todas(0)), true); // responder «No» es responder
});

// Las calificaciones y los porcentajes publicados en el documento de la metodología.
test('los casos del documento reproducen su viabilidad publicada', () => {
  const [tasa, costo] = CASOS_EJEMPLO;
  assert.match(tasa.nombre, /Tasa de incidencia/);
  assert.equal(puntajeTotal(tasa.respuestas), 18);
  assert.equal(porcentajeViabilidad(tasa.respuestas), 90);
  assert.match(costo.nombre, /Costo promedio/);
  assert.equal(puntajeTotal(costo.respuestas), 15);
  assert.equal(porcentajeViabilidad(costo.respuestas), 75);
  // Coinciden en ocho de los diez criterios; difieren en C6 y C8.
  const distintos = CRITERIOS.filter((c) => tasa.respuestas[c.clave] !== costo.respuestas[c.clave]).map((c) => c.clave);
  assert.deepEqual(distintos, ['C6', 'C8']);
  for (const caso of CASOS_EJEMPLO) {
    assert.ok(estaCompleta(caso.respuestas), `${caso.nombre} incompleto`);
    // Cada calificación distinta de «Sí» va argumentada, como pide la metodología.
    for (const c of CRITERIOS) {
      if (caso.respuestas[c.clave] !== 2) assert.ok(caso.evidencias[c.clave], `${caso.nombre} ${c.clave} sin evidencia`);
    }
  }
});

test('la matriz lleva un renglón por indicador con sus diez criterios y su viabilidad', () => {
  const [encabezado, ...filas] = filasMatriz(CASOS_EJEMPLO);
  assert.deepEqual(encabezado, ['Indicador', 'Año', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Puntaje', 'Viabilidad']);
  assert.equal(filas.length, 2);
  assert.deepEqual(filas[0].slice(2), [1, 2, 2, 2, 2, 2, 2, 2, 1, 2, 18, '90%']);
  assert.deepEqual(filas[1].slice(2), [1, 2, 2, 2, 2, 0, 2, 1, 1, 2, 15, '75%']);
  // Un criterio sin responder queda en blanco, no en cero.
  const parcial = [{ nombre: 'X', anio: null, respuestas: { C1: 0 }, evidencias: {} }];
  assert.deepEqual(filasMatriz(parcial)[1], ['X', '', 0, '', '', '', '', '', '', '', '', '', 0, '0%']);
});

test('el detalle conserva la trazabilidad: pregunta, respuesta y argumentación de cada criterio', () => {
  const [encabezado, ...filas] = filasDetalle(CASOS_EJEMPLO);
  assert.deepEqual(encabezado.slice(2), ['Fuente', 'Fórmula', 'Criterio', 'Nombre del criterio', 'Pregunta guía', 'Respuesta', 'Puntos', 'Evidencia y argumentación']);
  assert.equal(filas.length, CRITERIOS.length * CASOS_EJEMPLO.length);
  const c6 = filas.find((f) => f[0].startsWith('Costo promedio') && f[4] === 'C6');
  assert.deepEqual([c6[7], c6[8]], ['No', 0]);
  assert.match(c6[9], /fórmula de cálculo/);
  // La fórmula del indicador viaja con su evaluación: la hoja del taller la pide junto a la calificación.
  assert.equal(filas[0][3], 'A / B * 100000');
  assert.equal(nuevaEvaluacion().formula, '');
  const sinResponder = filasDetalle([{ nombre: 'X', respuestas: {}, evidencias: {} }]);
  assert.deepEqual([sinResponder[1][7], sinResponder[1][8]], ['Sin responder', '']);
});
