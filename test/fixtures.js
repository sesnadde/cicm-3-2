// Paquetes INEGI sintéticos que reproducen los patrones (y trampas) de los paquetes reales.
import { zipSync, strToU8 } from 'fflate';

const DIC = 'COLUMNA,DESCRIPCION,ORIGEN,TIPO_DATO,LONGITUD,CODIGO_VALIDO\n';
const CONTEO = 'SECC I. 1,Carácter,20,"0-999999999999999, NA, NSS, ND, NP, NULL"';

/** CNGE (estatal) con dos tablas. */
export function paqueteEstatal({ prefijo = '', codificar = strToU8, separador = '/' } = {}) {
  const a = {
    'readme.txt': 'readme',
    'metadatos/metadatos_cnge_2025.txt': 'Identifier: MEX-INEGI.40.1200.03-CNGE-2025\r\n\r\nTitle: Censo Nacional de Gobiernos Estatales 2025\r\n',
    'catalogos/cve_ent_cnge2025.csv': 'cvegeo,cve_ent,nom_ent\n01,01,Aguascalientes\n02,02,Baja California\n09,09,Ciudad de México\n',
    'catalogos/tramitse_r_cnge2025.csv': 'tramitse_r,descrip\n1,Pago de impuestos\n2,"Licencia de construcción, obra"\n',
    'catalogos/sexo_cnge2025.csv': 'sexo,descrip\n1,Hombre\n2,Mujer\n',
    // Preguntas de respuesta cerrada (como rnspni1 en el censo estatal): el catálogo trae
    // opciones que nadie contestó y la clave viene unas veces con cero a la izquierda.
    'catalogos/rnspni1_cnge2025.csv': 'rnspni1,descrip\n0,No aplica\n1,Sí\n3,No\n9,No identificado\n',
    'catalogos/rnspni2_cnge2025.csv': 'rnspni2,descrip\n0,No aplica\n1,Sí\n3,No\n9,No identificado\n',
    'conjunto_de_datos/0_indice_cnge2025.csv':
      'ARCHIVO,CONTENIDO\n' +
      'm1s1p9,"Personal adscrito a las instituciones de la Administración Pública, según régimen de contratación y sexo, al cierre del año 2024."\n' +
      'm1s2p1,"Solicitudes recibidas de trámites, según tipo de trámite, durante el año 2024."\n' +
      'm1s5p5cp2,"Personas titulares de los órganos internos de control, según características, al cierre del año 2024."\n' +
      'm1s12p1,"Existencia de mecanismos de control archivístico en las instituciones, al cierre del año 2024."\n' +
      'm9s9p9,"Tabla del índice sin archivos"\n',
    'diccionario_de_datos/diccionario_de_datos_m1s1p9_cnge2025.csv':
      DIC +
      'cvegeo,Clave geoestadística concatenada,SECC I. 9,Carácter,2,01 al 99\n' +
      'cve_ent,Clave del AGEE,SECC I. 9,Carácter,2,01 al 99\n' +
      'numeral,Identificador,SECC I. 9,Carácter,4,0-5000\n' +
      'nombre1,Nombre de las instituciones,SECC I. 9,Carácter,2500,\n' +
      `regtt,Total,${CONTEO}\n` +
      `reg1,Total - Hombres,${CONTEO}\n` +
      `reg2,Total - Mujeres,${CONTEO}\n` +
      `regs1,Confianza - Subtotal,${CONTEO}\n` +
      `reg3,Confianza - Hombres,${CONTEO}\n` +
      `reg4,Confianza - Mujeres,${CONTEO}\n` +
      `reg5,Ocupadas - Hombres,${CONTEO}\n` +
      `reg6,Ocupadas - Mujeres,${CONTEO}\n` +
      // "X - No especificado" es el tercer sexo de X, no otra categoría (como saisexnt en m1s5p24)
      `regnt,Total - No especificado,${CONTEO}\n` +
      `reg7,Confianza - No especificado,${CONTEO}\n` +
      `reg8,Ocupadas - No especificado,${CONTEO}\n`,
    // Columnas en distinto orden que el diccionario (como m1s1p6 real) y fila TOTAL (como CDMX en m1s5p28a)
    'conjunto_de_datos/m1s1p9_cnge2025.csv':
      'cvegeo,cve_ent,numeral,nombre1,reg1,reg2,regtt,regs1,reg3,reg4,reg5,reg6,regnt,reg7,reg8\n' +
      '01,01,1,DESPACHO,66,57,123,51,28,23,1,2,7,5,2\n' +
      '01,01,2,"SECRETARIA DE FINANZAS, ADMINISTRACION",10,5,15,NSS,NSS,NSS,3,4,2,NSS,1\n' +
      '02,02,1,DESPACHO,NA,NA,NA,NA,NA,NA,NA,NA,NA,NA,NA\n' +
      '09,09,1,SECRETARIA,4,6,10,2,1,1,,,3,0,\n' +
      '09,09,2,TOTAL,4,6,10,2,1,1,,,3,0,\n',
    'diccionario_de_datos/diccionario_de_datos_m1s2p1_cnge2025.csv':
      DIC +
      'cvegeo,Clave geoestadística concatenada,SECC II 1,Carácter,2,01 al 99\n' +
      'cve_ent,Clave del AGEE,SECC II 1,Carácter,2,01 al 99\n' +
      'tramitse_r,Tipo de trámite o servicio,SECC II. 1,Numérico,2,1 al 99\n' +
      'medpre1,Medio de presentación - Presencial,SECC II. 1,Carácter,3,"1, NA, NSS, ND, NP, NULL"\n' +
      `esturett,Solicitudes recibidas - Total,${CONTEO}\n`,
    'conjunto_de_datos/m1s2p1_cnge2025.csv':
      'cvegeo,cve_ent,tramitse_r,medpre1,esturett\n01,01,1,1,100\n01,01,2,,50\n02,02,1,1,NSS\n02,02,2,NA,NA\n',
    // Como m1s5p5cp2 real: el sexo no son columnas de la tabla, sino una dimensión en filas.
    'diccionario_de_datos/diccionario_de_datos_m1s5p5cp2_cnge2025.csv':
      DIC +
      'cvegeo,Clave geoestadística concatenada,SECC V. 5,Carácter,2,01 al 99\n' +
      'cve_ent,Clave del AGEE,SECC V. 5,Carácter,2,01 al 99\n' +
      'sexo,Sexo,SECC V. 5,Numérico,1,1 al 2\n' +
      `ingbrut,Ingresos brutos mensuales (pesos) - Total,${CONTEO}\n`,
    'conjunto_de_datos/m1s5p5cp2_cnge2025.csv':
      'cvegeo,cve_ent,sexo,ingbrut\n01,01,1,1218883\n01,01,2,632817\n02,02,1,NSS\n02,02,2,500\n09,09,1,700\n',
    // Tabla de puras preguntas (como las de entes del censo estatal): cada registro es una
    // institución y cada columna dice qué contestó. No hay nada que sumar.
    'diccionario_de_datos/diccionario_de_datos_m1s12p1_cnge2025.csv':
      DIC +
      'cvegeo,Clave geoestadística concatenada,SECC XII. 1,Carácter,2,01 al 99\n' +
      'cve_ent,Clave del AGEE,SECC XII. 1,Carácter,2,01 al 99\n' +
      'numeral,Identificador,SECC XII. 1,Carácter,4,0-5000\n' +
      'nombre1,Nombre de las instituciones,SECC XII. 1,Carácter,2500,\n' +
      'rnspni1,Cuadro general de clasificación archivística,SECC XII. 1,Numérico,2,0 al 98\n' +
      'rnspni2,Catálogo de disposición documental,SECC XII. 1,Numérico,2,0 al 98\n',
    'conjunto_de_datos/m1s12p1_cnge2025.csv':
      'cvegeo,cve_ent,numeral,nombre1,rnspni1,rnspni2\n' +
      '01,01,1,DESPACHO,1,1\n' +
      '01,01,2,SECRETARIA,3,01\n' + // «01» y «1» son la misma respuesta
      '01,01,3,INSTITUTO,,9\n' + // sin respuesta: tampoco se pierde de vista
      '02,02,1,DESPACHO,9,3\n',
  };
  return zipSync(Object.fromEntries(Object.entries(a).map(([k, v]) => [(prefijo + k).replaceAll('/', separador), codificar(v)])));
}

/**
 * CNGE de una edición anterior a 2025: la clave de entidad se llamaba `entidad_a` (numérica,
 * 1–32, con su propio catálogo) y venía acompañada de `enticve1` (la misma clave como texto).
 * Hay que reconocerla igual que `cve_ent` o la edición entera se lee como si fuera federal.
 */
export function paqueteEstatal2024() {
  const entidades = [
    'Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Coahuila de Zaragoza',
    'Colima', 'Chiapas', 'Chihuahua', 'Ciudad de México', 'Durango', 'Guanajuato', 'Guerrero',
    'Hidalgo', 'Jalisco', 'México', 'Michoacán de Ocampo', 'Morelos', 'Nayarit', 'Nuevo León',
    'Oaxaca', 'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí', 'Sinaloa', 'Sonora',
    'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz de Ignacio de la Llave', 'Yucatán', 'Zacatecas',
  ];
  const a = {
    'metadatos/metadatos_cnge_2024.txt': 'Identifier: MEX-INEGI.40.1200.03-CNGE-2024\n\nTitle: Censo Nacional de Gobiernos Estatales 2024\n',
    'catalogos/entidad_a_cnge2024.csv':
      'entidad_a,descrip\n' + entidades.map((n, i) => `${i + 1},${n}`).join('\n') + '\n99,No especificado\n',
    'catalogos/sexo_i_cnge2024.csv': 'sexo_i,descrip\n1,Hombre\n2,Mujer\n',
    'conjunto_de_datos/0_indice_cnge2024.csv':
      'ARCHIVO,CONTENIDO\nm1s1p8,"Personal adscrito a las instituciones, según sexo, al cierre del año 2023."\n',
    'diccionario_de_datos/diccionario_de_datos_m1s1p8_cnge2024.csv':
      DIC +
      'entidad_a,Entidad federativa,SECC I. 8,Numérico,2,1 al 99\n' +
      'enticve1,Entidad,SECC I. 8,Carácter,2500,\n' +
      'numeral,Identificador,SECC I. 8,Carácter,4,0-5000\n' +
      'nombre1,Nombre de las instituciones,SECC I. 8,Carácter,2500,\n' +
      `edanitt,Total,${CONTEO}\nedani1,Total - Hombres,${CONTEO}\nedani2,Total - Mujeres,${CONTEO}\n`,
    'conjunto_de_datos/m1s1p8_cnge2024.csv':
      'entidad_a,enticve1,numeral,nombre1,edanitt,edani1,edani2\n' +
      '1,01,1,DESPACHO,113,65,48\n' +
      '1,01,2,SECRETARIA,22,13,9\n' +
      '14,14,1,DESPACHO,500,240,260\n' +
      '14,14,2,TOTAL,500,240,260\n', // fila TOTAL: no debe duplicar la suma
  };
  return zipSync(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, strToU8(v)])));
}

/** CNGF (federal): una tabla por institución y otra sin clave de unidad. */
export function paqueteFederal() {
  const a = {
    'metadatos/metadatos_cngf_2025.txt': 'Identifier: X\nTitle: Censo Nacional de Gobierno Federal 2025\n',
    'catalogos/instadmi_j_cngf2025.csv': 'instadmi_j,descrip\n1,OFICINA DE LA PRESIDENCIA\n2,SECRETARIA DE GOBERNACION\n',
    'conjunto_de_datos/0_indice_cngf2025.csv': 'ARCHIVO,CONTENIDO\nm1s2p3,"Personal adscrito, según sexo, al cierre del año 2024."\nm1s2p20,"Acciones formativas, durante el año 2024."\n',
    'diccionario_de_datos/diccionario_de_datos_m1s2p3_cngf2025.csv':
      DIC + 'instadmi_j,Nombre de las instituciones,SECC II. 3,Numérico,3,1 al 999\n' +
      `sexostt,Total,${CONTEO}\nsexos1,Hombres,${CONTEO}\nsexos2,Mujeres,${CONTEO}\n`,
    'conjunto_de_datos/m1s2p3_cngf2025.csv': 'instadmi_j,sexostt,sexos1,sexos2\n1,510,275,235\n2,3327,1627,1700\n',
    'diccionario_de_datos/diccionario_de_datos_m1s2p20_cngf2025.csv': DIC + `acfoic1,Acciones formativas impartidas - Total,${CONTEO}\n`,
    'conjunto_de_datos/m1s2p20_cngf2025.csv': 'acfoic1\n1660\n',
  };
  return zipSync(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, strToU8(v)])));
}

// ---------------------------------------------------------------------------
// Microdatos de encuesta (ENCIG): varias carpetas de sección dentro de un mismo ZIP
// ---------------------------------------------------------------------------
const DIC_MICRO = '"NOMBRE_CAMPO","NEMONICO","TIPO","LONGITUD","RANGO_CLAVES"';
const fila = (...campos) => campos.map((c) => `"${c}"`).join(',');

/**
 * Encuesta sintética con dos secciones, factores de expansión distintos y las trampas de la
 * ENCIG: fin de línea CR, catálogos con bloques repetidos de otras columnas, claves disfrazadas
 * de cantidad y columnas de texto.
 * @param {string} [fin] separador de registros ('\r' como la ENCIG, o '\r\n', '\n')
 */
export function paqueteEncuesta({ fin = '\r' } = {}) {
  const csv = (filas) => filas.join(fin);
  const A = 'conjunto_de_datos_enctest2025_01_sec_1';
  const B = 'conjunto_de_datos_enctest2025_02_sec_2';
  const meta = 'Identifier: PRUEBA-ENCTEST-2025\n\nTitle: Encuesta de prueba 2025.\n';
  const a = {
    '0_indice_tablas_enctest_2025.csv': csv([
      '"Encuesta de prueba 2025",',
      fila('Nombre de archivo', 'Título de Tablas'),
      fila(A, 'Confianza y calificación del gobierno.'),
      fila(B, 'Residentes del hogar.'),
    ]),

    [`${A}/metadatos/metadatos_enctest_2025.txt`]: meta,
    [`${A}/diccionario_de_datos/diccionario_de_datos_enctest2025_01_sec_1.csv`]: csv([
      DIC_MICRO,
      fila('Identificador de persona', 'ID_PER', 'Alfanumérico', '13', '0100001.01.01, …, 3299999.05.30'),
      fila('Clave de Entidad Federativa', 'CVE_ENT', 'Alfanumérico', '2', '01'),
      fila('Clave de Entidad Federativa', 'CVE_ENT', 'Alfanumérico', '2', '09'),
      fila('Nombre de la Entidad Federativa', 'NOM_ENT', 'Texto', '255', 'Mínimo 6 caracteres'),
      fila('Clave de Área metropolitana', 'CVE_AREAM', 'Alfanumérico', '2', '00'),
      fila('Clave de Área metropolitana', 'CVE_AREAM', 'Alfanumérico', '2', '01'),
      fila('Clave de Área metropolitana', 'CVE_AREAM', 'Alfanumérico', '2', '14'),
      fila('¿Confía en el gobierno?', 'P1_1', 'Numérico', '1', '1'),
      fila('¿Confía en el gobierno?', 'P1_1', 'Numérico', '1', '2'),
      fila('¿Confía en el gobierno?', 'P1_1', 'Numérico', '1', '9'),
      fila('Calificación al gobierno', 'P1_2', 'Alfanumérico', '2', '01…10'),
      fila('Calificación al gobierno', 'P1_2', 'Alfanumérico', '2', '99'),
      fila('Entidad donde hizo el trámite', 'P1_3', 'Alfanumérico', '2', '01...32'),
      fila('Otro motivo (especifique)', 'P1_4_ESP', 'Texto', '255', 'Mínimo 6 caracteres'),
      fila('Estrato', 'EST', 'Numérico', '1', '1-4'),
      fila('Factor de expansión para la población de 18 años y más', 'FAC_P18', 'Alfanumérico', '5', '1 - 99999'),
    ]),
    [`${A}/catalogos/cve_ent.csv`]: csv([fila('CVEGEO', 'CVE_ENT', 'NOM_ENT'), fila('01', '01', 'Aguascalientes'), fila('09', '09', 'Ciudad de México')]),
    [`${A}/catalogos/cve_aream.csv`]: csv([fila('CVE_AREAM', 'descrip'), fila('00', 'Resto de ciudades'), fila('01', 'Ciudad de México'), fila('14', 'Aguascalientes')]),
    // Como en la ENCIG, el catálogo repite después los valores de otras columnas de la sección.
    [`${A}/catalogos/p1_1.csv`]: csv([
      fila('P1_1', 'descrip'), fila('1', 'Sí'), fila('2', 'No'), fila('9', 'No sabe'),
      fila('1', 'Bloque de otra columna'), fila('2', 'Bloque de otra columna'),
    ]),
    [`${A}/catalogos/p1_2.csv`]: csv([fila('P1_2', 'descrip'), fila('01…10', 'Calificación'), fila('99', 'No sabe / no responde')]),
    [`${A}/catalogos/p1_3.csv`]: csv([fila('P1_3', 'descrip'), fila('01...32', 'Clave de la Entidad')]),
    [`${A}/catalogos/est.csv`]: csv([fila('EST', 'descrip'), fila('1-4', 'Estrato')]),
    [`${A}/conjunto_de_datos/${A}.csv`]: csv([
      fila('ID_PER', 'CVE_ENT', 'NOM_ENT', 'CVE_AREAM', 'P1_1', 'P1_2', 'P1_3', 'P1_4_ESP', 'EST', 'FAC_P18'),
      // Texto libre con coma y con un salto de línea dentro: en la ENCIG 2025 hay dos filas así.
      fila('a', '01', 'AGUASCALIENTES', '14', '1', '08', '01', 'texto, con coma\ry con salto', '1', '100'),
      fila('b', '01', 'AGUASCALIENTES', '14', '2', '04', '01', '', '2', '200'),
      fila('c', '01', 'AGUASCALIENTES', '00', '9', '99', '09', '', '1', '50'),
      fila('d', '09', 'CIUDAD DE MEXICO', '01', '1', '10', '09', '', '3', '300'),
      fila('e', '09', 'CIUDAD DE MEXICO', '01', '', '', '', '', '4', '400'),
    ]),

    [`${B}/metadatos/metadatos_enctest_2025.txt`]: meta,
    [`${B}/diccionario_de_datos/diccionario_de_datos_enctest2025_02_sec_2.csv`]: csv([
      DIC_MICRO,
      fila('Clave de Entidad Federativa', 'CVE_ENT', 'Alfanumérico', '2', '01'),
      fila('Clave de Entidad Federativa', 'CVE_ENT', 'Alfanumérico', '2', '09'),
      fila('Sexo', 'SEXO', 'Numérico', '1', '1'),
      fila('Sexo', 'SEXO', 'Numérico', '1', '2'),
      fila('Edad', 'EDAD', 'Numérico', '2', '00'),
      fila('Edad', 'EDAD', 'Numérico', '2', '01…96'),
      fila('Edad', 'EDAD', 'Numérico', '2', '99'),
      fila('Factor de expansión de vivienda', 'FAC_VIV', 'Alfanumérico', '4', '1 - 9999'),
    ]),
    [`${B}/catalogos/sexo.csv`]: csv([fila('SEXO', 'descrip'), fila('1', 'Hombre'), fila('2', 'Mujer')]),
    [`${B}/conjunto_de_datos/${B}.csv`]: csv([
      fila('CVE_ENT', 'SEXO', 'EDAD', 'FAC_VIV'),
      fila('01', '1', '30', '10'),
      fila('01', '2', '40', '20'),
      fila('09', '2', '99', '30'),
    ]),
  };
  return zipSync(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, strToU8(v)])));
}

/** Celda de resultado, como la devuelve la agregación. */
export const celda = (v, codigo = null, p = false) => ({ v, c: codigo, p });

/** Dos decimales, para comparar porcentajes sin arrastrar el error de coma flotante. */
export const redondear = (x) => Math.round(x * 100) / 100;
