# Análisis de los paquetes de datos abiertos del INEGI

Base empírica: **36 paquetes CSV** de los censos de gobierno, las dos últimas ediciones de cada
uno (CNGE 2024 y 2025, estatal; CNGF 2024 y 2025, federal), más las dos últimas de la encuesta
(ENCIG 2023 y 2025). La prueba `test/paquetes-reales.test.js` vuelve a leer y calcular todas sus
tablas cuando los ZIP están en `Datos_Inegi/` (organizados por fuente y año), en `INEGI_DIR` o en
`../INEGI`.

| Fuente | Ediciones | Paquetes (módulos) |
|---|---|---|
| CNGE (estatal) | 2024, 2025 | 18 + 18 |
| CNGF (federal) | 2024, 2025 | 8 + 11 |
| ENCIG (encuesta) | 2023, 2025 | 1 + 1 (la encuesta completa) |

## 0. Lo que cambia entre ediciones (y por qué el portal pregunta la fuente)

Las ediciones de un mismo censo no son idénticas, así que el lector no puede depender de nombres
de columna fijos:

- **La clave de entidad se renombró.** Hasta el CNGE 2024 la columna es `entidad_a` (clave
  numérica 1–32 con catálogo propio `catalogos/entidad_a_cnge2024.csv`), acompañada de `enticve1`
  (la misma clave como texto, sin catálogo). Desde 2025 son `cve_ent` y `cvegeo`. Buscar solo
  `cve_ent` dejaba **las 215 tablas del CNGE 2024 sin unidad de análisis**: se leían como si el
  censo fuera federal, sin agregación por entidad, sin mapa y con la etiqueta de nivel
  equivocada. Ahora, si no está `cve_ent`, se acepta cualquier columna **cuyo catálogo sea el de
  las 32 entidades** (se comprueba contra `entidades.js`), sea cual sea su nombre; `cvegeo` queda
  fuera porque duplicaría a `cve_ent`. La regla no produce falsos positivos: se revisaron los
  catálogos de los 36 paquetes y ninguno del CNGF (ni 2024 ni 2025) es el de las 32 entidades,
  así que el censo federal sigue leyéndose por institución. En el CNGF `enticve1` aparece en
  cuatro tablas (ubicación de un archivo o un inmueble), pero es texto sin catálogo: no es la
  unidad de la tabla.
- **La numeración de tablas cambia.** El mismo módulo pasa de `m2s3p2` (CNGF 2024) a `m1s6p2`
  (2025): las claves de tabla no sirven para comparar años, solo el contenido del índice.
- **Un catálogo puede sustituir a un bloque de columnas.** En `evalua_prog_presup_polit_pub` el
  CNGF 2024 publica **289 columnas de marca**, una por institución (`inadp1`…`inadp289`), donde el
  de 2025 usa una columna de catálogo (`instadmi_j`) más `siaplica`. Como el tope de columnas de
  una variable es 60, en 2024 esas marcas quedan como variables sueltas: de ahí que el mismo
  módulo pase de 8 variables en 2025 a 297 en 2024. No es un error de lectura, es la fuente.
- **El separador de rutas del ZIP cambia.** Los paquetes de 2024 guardan las entradas con `\`
  (herramienta de compresión de Windows) y los de 2025 con `/`. `zip.js` normaliza las dos.

Estas diferencias son la razón de que el portal pregunte **la fuente antes de cargar** (censo o
encuesta; estatal o federal) y de que compruebe que el ZIP corresponda: el catálogo de fuentes
vive en [`public/js/core/fuentes.js`](../public/js/core/fuentes.js) con la unidad de análisis, el
formato y los límites de cada instrumento.

## 1. Estructura (idéntica en los 36 ZIP de censo)

```
readme.txt                                   descripción de las carpetas
catalogos/<columna>_<censo><año>.csv         un catálogo por columna codificada
conjunto_de_datos/0_indice_<censo><año>.csv  ARCHIVO, CONTENIDO (tabla → descripción)
conjunto_de_datos/<tabla>_<censo><año>.csv   datos (p. ej. m1s1p8_cnge2025.csv)
diccionario_de_datos/diccionario_de_datos_<tabla>_<censo><año>.csv
diccionario_de_datos/readme.txt              significado de NA, NSS, ND, NP
metadatos/metadatos_<censo>_<año>.txt        "Identifier:", "Title:", descripción
modelo_entidad_relacion/*.png                diagrama E-R (no se usa)
```

- **Nombre de tabla**: `m<módulo>s<sección>p<pregunta>` con variantes `cp<n>` (complementos) y
  sufijos de letra (`m1s5p28a`). El sufijo `_<censo><año>` es común a todo el paquete y se deduce
  del archivo índice.
- **Codificación**: UTF-8 (con y sin BOM) y fin de línea CRLF o LF. Los paquetes de años anteriores
  del INEGI usaban Windows-1252; el lector intenta UTF-8 estricto y, si falla, Windows-1252.
- **Rutas largas**: al extraer en Windows las rutas superan 260 caracteres. El portal nunca
  extrae a disco: lee el ZIP en memoria.

## 2. Diccionario de datos

Columnas: `COLUMNA, DESCRIPCION, ORIGEN, TIPO_DATO, LONGITUD, CODIGO_VALIDO`. El campo decisivo es
`CODIGO_VALIDO` (el `TIPO_DATO` de los conteos es "Carácter" porque admiten códigos de texto):

| CODIGO_VALIDO | Columnas | Tratamiento |
|---|---|---|
| `0-999999999999999, NA, NSS, ND, NP, NULL` | 1 353 | **conteo**: se suma |
| `1, NA, NSS, ND, NP, NULL` | 187 | **marca** (1 = sí): se suma = registros marcados |
| `0 al 98`, `1 al 999`… (Numérico) | 182 | **código de catálogo**: pregunta de respuesta cerrada (y dimensión) |
| `01 al 99` | 166 | claves geográficas `cvegeo`, `cve_ent` |
| `0-5000`, `0-100`, `18-99`… | 91 | identificadores, años, edades: no se suman |
| vacío | 127 | texto libre (`nombre1`…) |

Todas las columnas numéricas tienen catálogo con el mismo nombre (`catalogos/<columna>_…csv`).

## 3. Unidad de análisis

| Patrón de columnas clave | Tablas | Unidad en el portal |
|---|---|---|
| `cvegeo, cve_ent[, numeral, nombre1]` (2025) | CNGE | entidad federativa (suma de instituciones) → **mapa** |
| `entidad_a, enticve1[, numeral, nombre1]` (hasta 2024) | CNGE | lo mismo: la columna se reconoce por su catálogo |
| `instadmi_j` / `instadmi_k` / `instadmi_n` (catálogo de instituciones) | CNGF | institución federal |
| sin clave de unidad (una fila o una fila por categoría) | CNGF | "Total federal" |

La clave de entidad se normaliza a dos dígitos, venga como `01` (texto, 2025) o como `1`
(numérico, `entidad_a`), y el nombre de la entidad sale del catálogo de esa misma columna.
`cve_ent` usa claves 01–32 más 34 (No identificado) y 99 (No especificado); `entidad_a` añade 99;
el mapa solo dibuja 01–32.

**Las preguntas de respuesta cerrada son variables, no desagregaciones.** Otras columnas de
catálogo (`rnspni1`, `sexo_j`, `regicont_f`, `tramitse_r`…) no traen una cantidad: traen lo que
contestó cada registro. En las tablas de entes del censo estatal cada registro es una institución
y esas columnas **son la pregunta**: `m1s12p1` tiene `rnspni1` (cuadro general de clasificación
archivística), `rnspni2` (catálogo de disposición documental) y `rnspni3` (sistema automatizado de
gestión documental), y lo que se quiere ver de cada una es cuántas instituciones contestaron Sí,
No, No identificado… Por eso cada una es **una variable** que se marca en la lista, con una
columna por respuesta y `total` = registros de la unidad, que es el denominador natural de un
indicador (`A.si / A.total * 100`). Solo salen las respuestas que alguien contestó (un catálogo
trae opciones que nadie eligió) más, al final, lo que aparece en los datos sin estar en el
catálogo o sin respuesta: la suma de las columnas es siempre el total.

Esas mismas columnas siguen ofreciéndose como **dimensión** cuando la tabla trae además
cantidades que desglosar por ellas (`m1s12p2`: existencia del área operativa × cantidad de áreas;
`m1s5p5cp2`: ingresos por sexo). En una tabla de puras preguntas la única desagregación que queda
es `nombre1`, la institución, y esa solo puede ir **en filas**: sin catálogo son cientos de
categorías y en columnas la tabla rebasaría el tope.

**Desagregar en filas o en columnas.** No todas las tablas publican el sexo en columnas: en
`m1s5p5cp2` (titulares de los OIC) o en cualquier tabla con una columna `sexo` de catálogo, el
sexo es una **dimensión**, una fila por entidad y sexo. Desagregada así, cada fila se calcula por
separado y un indicador no puede comparar los sexos entre sí. Por eso la desagregación admite
también **columnas**: las categorías de la dimensión se vuelven columnas de la misma fila y,
cuando son los sexos (Hombre, Mujer, No especificado), toman las claves clásicas `hombres`,
`mujeres` y `no_especificado` — la serie resultante es indistinguible de la de una tabla que ya
trae el sexo en columnas, así que el mapa, los rótulos y las fórmulas (`A.mujeres / A.total`) la
tratan igual. Si la variable ya tenía columnas propias, se cruzan ambas (`Hombre – Confianza`),
con el mismo tope de 60 columnas. La columna `total` se acumula sobre **todos** los registros de
la unidad, no sumando las categorías: así los códigos del INEGI (NA, NSS, ND, NP) y las sumas
parciales salen exactamente igual que sin desagregar.

## 4. De columnas del diccionario a variables con columnas

Una tabla de censo trae ya agregadas dos cosas distintas en sus columnas: **los sexos** de una
misma cantidad y **las categorías** de un rubro (tipo de sanción, rango de edad, grupo atendido…).
Las dos son desagregaciones de lo mismo, así que las dos se vuelven **columnas de una sola
variable**, no variables sueltas. Todo se deduce de la DESCRIPCION, no del nombre de la columna
(los prefijos varían: `sexostt/sexos1/sexos2`, `regcpftt/regcpf1…`, `edanis1/edani3…`).

**Paso 1 · agrupar por sexo.** Se divide la descripción por `" - "`; el último segmento define el
rol: `Total`/`Subtotal` → total, `Hombres` → hombres, `Mujeres` → mujeres; cualquier otro → total.
El resto es la etiqueta del grupo, y un segmento final `Total` se elimina (`"Total - Hombres"` y
`"Confianza - Total - Hombres"` pertenecen al grupo sin "Total"). Si dos columnas compiten por el
mismo rol del mismo grupo, la segunda se vuelve variable propia. En las columnas de **marca**
(0/1) no se buscan sexos: en `programa_social m1s3p7`, "Grupo vulnerable - Mujeres" es una
categoría de población, no una desagregación por sexo.

**Paso 2 · el tercer sexo.** `"X - No especificado"` es el sexo no especificado de X —no otra
categoría— cuando no trae columnas propias y X sí distingue hombres y mujeres. Es el caso de
`saisexnt` en `m1s5p24`: antes aparecía como una variable suelta ("Total - No especificado", 371
personas) sin relación visible con su total. En `m1s3p5`, en cambio, "Personal adscrito - No
identificado" sí trae sus propios hombres y mujeres: ahí es una categoría.

**Paso 3 · familias de categorías.** Cada grupo cuelga del grupo más específico cuya etiqueta lo
prefija ("Auditorías aplicadas" es el padre de "Auditorías aplicadas - Desempeño"). Las categorías
sin prefijo ("Total || Amonestación pública || Amonestación privada…") cuelgan del total de la
tabla. Los rubros que no tienen ningún total que los encabece se reúnen por su primer segmento
("Grupo vulnerable - …", "Medio de presentación - …") o, si tampoco lo comparten, porque todas son
marcas de la misma tabla; su columna "Total" queda en "—", porque ningún total se publica.

**Paso 4 · una variable por sexo.** Un grupo con hijos da una variable por cada sexo que él mismo
distingue, con las categorías en columnas: `m1s5p24` pasa de 16 variables a **Total, Hombres,
Mujeres y No especificado**, cada una con las ocho sanciones en columnas. Si la fuente no publica
el total de una categoría, esa columna queda vacía ("—"): sumar sus sexos inventaría un dato que
el INEGI no da, por la misma razón que el total de una variable tampoco se calcula como H+M. Y lo
que no cabe en ninguna columna —el sexo que la tabla solo desglosa dentro de la categoría, como
en `m1s2pcp1_2` (grupo jerárquico × plaza × sexo)— sigue siendo una variable propia: **ninguna
columna sumable del diccionario queda sin salida**, y la prueba de paquetes reales lo comprueba.

Cada columna recibe una clave escribible en una fórmula (`A.amonestacion_publica`), derivada de su
etiqueta; si choca con una reservada se numera (`A.mujeres_2` para la categoría "Mujeres" de una
marca).

**Paso 5 · cómo se nombra.** Cada variable lleva dos campos distintos: `pregunta`, el asunto de la
tabla (el CONTENIDO del índice, sin el periodo), y `nombre`, solo lo que la distingue dentro de
ella ("Hombres", "Existencia de algún código de ética propio", "Número de registros"). Antes los
dos iban concatenados: las tres variables de `m1s5p1` se llamaban con 216, 219 y 193 caracteres,
de los que 171 eran la misma pregunta repetida, en cada fila de la matriz y en cada encabezado de
las tablas descargadas. Separadas, la pregunta ocupa 125 caracteres (una vez) y los nombres, 42,
45 y 19. La pregunta aparece una sola vez: en su propia columna
de la matriz y de la descarga en formato largo, y encabezando el grupo en la ventana de selección. Donde la serie va suelta y no hay dónde ponerla (el encabezado de una
columna de la tabla ancha, la definición de una letra de la fórmula, el título del mapa) se
vuelven a unir con `nombreCompleto()`.

El periodo que se quita del título incluye "al momento de la aplicación del cuestionario", no solo
"al cierre del año X" y "durante el año X": es el momento de referencia de toda la familia de
preguntas de existencia, y dejaba cuarenta caracteres idénticos en el nombre de cada una.

Pregunta y nombre, juntos, identifican a la variable: es la llave con la que el espacio de trabajo
evita duplicados y con la que la base de datos reemplaza una serie guardada (`series_unica`). El
nombre por sí solo ya no es único —dos tablas tienen cada una su "Total"— y no tiene por qué serlo.

Resultado en los 8 paquetes: **445 variables** en vez de 1 079. De ellas, 189 traen columnas
propias (6,6 en promedio) y cubren 86 de las 157 tablas; 33 de esas familias no tienen total
publicado (los rubros marcados, sobre todo) y dejan esa columna en "—"; 99 son variables simples
(33 con sexo, 15 solo con sexos porque la fuente no publica el total); y 157 son **Número de registros**
(una por tabla).

A esas se suman las **preguntas de respuesta cerrada** (§3), que antes solo se podían ver
desagregando el número de registros: 281 variables en las 247 tablas del CNGE 2025 y 139 en las
114 del CNGF 2025. Son las únicas variables de 43 y 15 tablas respectivamente —las que no
publican ninguna cantidad, como "Existencia de código de ética: Sí/No" por entidad—, que así
dejan de depender de una desagregación para analizarse.

## 5. Valores especiales y trampas detectadas

- **Códigos**: `NA` (no aplica), `NSS` (no cuenta con elementos), `ND` (no disponible),
  `NP` (no publicable) y celda vacía/`NULL`. Al sumar: si hay números, se suman y la celda se
  marca como **suma parcial** cuando algún registro era NSS/ND/NP; si no hay números, se conserva
  el código (prioridad NP > ND > NSS > NA).
- **Orden de columnas distinto al diccionario** (`rec_huma_cnge m1s1p6`: `partpoli_b` y
  `modalspc_a` intercambiadas) → siempre se indexa por nombre de columna, nunca por posición.
- **Fila "TOTAL" dentro de los datos** (`ctrl_interno_cnge m1s5p28a`, CDMX, numeral 84): su
  valor (397) es la suma de las demás filas → se excluyen las filas con `nombre1 = "TOTAL"`.
- **`numeral = 0`** significa "OTRA INSTITUCION" o la persona titular del Ejecutivo; no es total.
- **Comas dentro de campos** entre comillas (nombres de institución, catálogos).
- **Periodo de referencia**: el censo 2025 informa sobre 2024 ("al cierre del año 2024",
  "durante el año 2024"); se toma del texto del índice.

## 6. Verificación

Valores calculados por el portal y comparados con un cálculo independiente (Python, módulo `csv`):

| Caso | Esperado |
|---|---|
| CNGE m1s1p8, Jalisco: total / hombres / mujeres | 149 806 / 60 289 / 89 517 |
| CNGF m1s2p3, Secretaría de Gobernación | 3 327 / 1 627 / 1 700 |
| CNGE m1s5p28a, CDMX (sin duplicar fila TOTAL) | 397 |
| CNGE m1s2p1, solicitudes recibidas (32 entidades) | 288 739 825 |
| CNGE m1s5p24, sancionadas: Total / Hombres / Mujeres / No especificado | 7 024 / 3 965 / 2 688 / 371 |
| CNGE m1s5p24, columna "Amonestación pública" de esas cuatro variables | 1 993 / 1 199 / 630 / 164 |

Y en la edición 2024, la que dependía de reconocer `entidad_a` (81 filas de instituciones de
Jalisco, sin contar la fila "TOTAL"):

| Caso | Esperado |
|---|---|
| CNGE 2024 m1s1p8, Jalisco: total / hombres / mujeres | 157 304 / 64 227 / 93 077 |
| CNGE 2024 m1s1p8: filas de la serie (las 32 entidades) | 32 |

---

# Microdatos de encuesta (ENCIG)

Base empírica: las dos últimas ediciones, `conjunto_de_datos_encig2025_csv.zip` (28 MB
comprimidos, 565 MB en CSV) → **351 tablas** y **850 variables**, y `encig2023_csv.zip` (25 MB) →
**347 tablas** y **840 variables**. Las dos se leen con el mismo lector y sin advertencias: la
ENCIG no cambió de estructura entre 2023 y 2025 (los nombres de carpeta sí: `01_sec1_a_3_4_5_8_9_10`
en 2023 y `01_sec1_A_3_4_5_8_9_10` en 2025, y la detección no distingue mayúsculas).
La prueba `test/paquetes-reales.test.js` las vuelve a leer y calcular cuando los ZIP están en
`Datos_Inegi/`, en `INEGI_DIR`, en `../INEGI` o en la raíz del repositorio. El lector vive en
[`public/js/core/encig.js`](../public/js/core/encig.js) y sirve para cualquier encuesta del INEGI
con esta estructura, no solo para la ENCIG.

## 1. Estructura: un ZIP con varias carpetas

A diferencia de los censos, el ZIP de la encuesta no es un módulo sino **la encuesta completa**,
con una carpeta por sección del cuestionario y sin índice de tablas:

```
0_indice_tablas_encig_2025.csv                 1.ª línea: título; luego archivo → descripción
conjunto_de_datos_encig2025_01_sec_11/
├── conjunto_de_datos/conjunto_de_datos_encig2025_01_sec_11.csv   MICRODATOS
├── diccionario_de_datos/diccionario_de_datos_encig2025_01_sec_11.csv
├── catalogos/<columna>.csv                    sin sufijo de censo y año
└── metadatos/metadatos_encig_2025.txt
```

El nombre del archivo de datos repite el de la carpeta y el del diccionario cambia el prefijo:
`conjunto_de_datos_<X>.csv` → `diccionario_de_datos_<X>.csv`. La detección busca carpetas con
ese par; si el ZIP trae `conjunto_de_datos/0_indice_*.csv` se lee como censo, no como encuesta.

| Sección (ENCIG 2025) | Filas | CSV | Unidad de la fila | Factor |
|---|---|---|---|---|
| `01_sec1_A_3_4_5_8_9_10` | 40 136 | 46 MB | persona seleccionada | `FAC_P18` |
| `01_sec_11` | 40 136 | 16 MB | persona seleccionada | `FAC_P18` |
| `02_residentes_sec_2` | 123 181 | 23 MB | residente del hogar | `FAC_VIV` |
| `03_sec_6` | 1 083 672 | 218 MB | persona × trámite | `FAC_P18` |
| `04_sec_7` | 124 314 | 40 MB | trámite | `FAC_TRA` |
| `05_sec_8` | 1 083 672 | 222 MB | trámite | `FAC_P18` |

## 2. Diccionario: una fila por valor válido

Las columnas no son `COLUMNA, DESCRIPCION, …` sino `NOMBRE_CAMPO, NEMONICO, TIPO, LONGITUD,
RANGO_CLAVES`, y cada columna aparece **tantas veces como valores válidos tiene**. De ahí sale
la clasificación (`interpretarRangos`):

| `RANGO_CLAVES` | Clase | Tratamiento |
|---|---|---|
| `1`, `2`, `9` (códigos sueltos) | categoría | una variable por respuesta |
| `01…10` + `99` | cantidad | `99` (todo nueves y fuera del rango) es no respuesta |
| `00`, `97`, `98`, `99`, `01…96` | cantidad | 0, 97 y 98 amplían el rango; solo `99` es no respuesta |
| `0100001.01, …, 3299999.05`, `Mínimo 6 caracteres`, `DDMMAAAA` | texto | se omite |

## 3. De preguntas a variables, y de respuestas a columnas

Cada **columna de pregunta** se ofrece como una tabla, porque los microdatos no traen conteos ya
sumados. Dentro de ella, **la pregunta es una sola variable y sus respuestas son sus columnas**,
igual que Hombres y Mujeres lo son de una variable de censo: «¿Experimentó algún acto de
corrupción?» da una variable con las columnas Total, Sí y No, no una variable por respuesta.

| Clase de pregunta | Variables | Columnas de la variable de respuestas |
|---|---|---|
| Categórica (`1`, `2`, `9`) | Respuestas · Número de registros | Total (todas las respuestas) y una por categoría |
| Cantidad o calificación (`01…10`, `99`) | Suma · Promedio · Respuestas · Número de registros | Total, Con valor válido y una por código de no respuesta |
| Cantidad sin códigos de no respuesta | Suma · Promedio · Casos con respuesta válida · Número de registros | — (no hay nada que desglosar) |

Suma y promedio no se desglosan: no comparten unidad con un conteo de personas. En la ENCIG 2025
esto da **351 tablas y 850 variables**; con una variable por respuesta eran 1 979.

Cada columna lleva una **clave escribible en una fórmula**, derivada de su etiqueta
(`si`, `no`, `mucha_confianza`), de modo que un indicador puede nombrarla:
`A.si / A.total * 100` es el porcentaje que responde «Sí», lo mismo que
`A.mujeres / A.total * 100` en un censo. Las claves que chocarían con un campo de la fila
(`clave`, `unidad`, `categoria`) o con las clásicas se numeran para distinguirlas.

Las cifras son **estimaciones de población**: cada registro pesa su factor de expansión
(`FAC_P18` > `FAC_TRA` > `FAC_VIV`, el que publique la sección). «Número de registros» es el
único dato sin ponderar. El total agregado de cada variable se calcula sobre todos los registros
y viaja con la serie (`resumen`): un promedio no se obtiene sumando los promedios por entidad.

Quedan fuera de las tablas, pero sirven para **desagregar** (en renglones o en columnas, como en
los censos: `SEXO` desagregado en columnas da `hombres` y `mujeres`, y los promedios se vuelven a
pesar con el factor de expansión en vez de promediarse entre sí), las
columnas de control del diseño muestral y de contexto (`CVE_AREAM`, `EST`, `N_TRA`, `NT_TIPO`,
`TT_TIPO`) y cualquier otra pregunta de la misma sección con pocas categorías; no se cruzan
columnas de secciones distintas. Los identificadores y los factores (`ID_*`, `CVEGEO`,
`CVE_ENT`, `NOM_*`, `UPM*`, `EST_DIS`, `FAC_*`, `FECHA_CAPT`, `NOMBRE`…) no son ni variables
ni desagregaciones.

## 4. Trampas detectadas

- **Fin de línea CR solo** (estilo Mac clásico), no CRLF ni LF: el parser acepta los tres.
- **Comas y saltos de línea dentro de campos entrecomillados** (dos filas de `04_sec_7` traen
  respuestas de texto con un CR dentro). Separar por comas o por CR «a mano» descuadra esas
  filas: se usa un parser RFC 4180 completo, también al leer por trozos.
- **Catálogos contaminados**: `catalogos/p11_1_01.csv` trae 25 veces la misma lista de valores,
  una por cada columna `P11_1_*` de la sección, y `fecha_capt.csv` mezcla descripciones de otras
  columnas. Se lee hasta el primer código repetido: ahí termina el bloque de esa columna.
- **Catálogos sin etiquetas por valor** en las columnas de cantidad: `p11_1a_01.csv` describe el
  rango entero («Calificación»), no cada calificación.
- **Claves disfrazadas de cantidad**: `P7_1` (`01...32`) y `P7_2` (`000...570`) son la entidad y
  el municipio donde se hizo el trámite. Su catálogo las describe como «Clave de la Entidad»; por
  eso no se ofrecen como cantidad (promediar claves no significa nada), solo para desagregar.
- **Archivos de 200 MB**: no caben cómodos como un solo texto en el navegador. El CSV se
  descomprime una vez y se recorre por trozos de 4 MB (`crearLectorCsv`), acumulando por grupo;
  las variables que comparten archivo se calculan en **una sola pasada**. Medido en Node: 2,1 s y
  430 MB de memoria para tres preguntas del archivo de 222 MB; 10 s para las 351 tablas enteras.
- **Tamaño del paquete**: el límite por archivo descomprimido sube a 512 MB (en los censos ninguna
  tabla pasaba de unos MB).

## 5. Verificación

Valores calculados por el portal y comparados con un cálculo independiente sobre los mismos CSV
(las tres primeras, de la sección `01_sec_11`, pregunta `P11_1_01`, con el factor `FAC_P18`):

| Caso | Esperado |
|---|---|
| Mucha confianza en universidades públicas (columna `mucha_confianza`), nacional | 12 612 895 |
| Mucha confianza en universidades públicas, Aguascalientes | 213 392 |
| Total de respuestas (población de 18 años y más representada) | 60 167 510 |
| Número de registros (personas entrevistadas) | 40 136 |
| `04_sec_7` `P7_12A`: calificación promedio del trámite, nacional / Aguascalientes | 8.2861 / 8.4909 |
| `03_sec_6` `P6_1` «Sí» en Aguascalientes, por trámite 01 a 04 | 660 049 / 643 495 / 479 320 / 331 500 |
