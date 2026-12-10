# Arquitectura, decisiones y supuestos

## Objetivo y restricción principal

Portal público para que la ciudadanía procese paquetes de datos abiertos del INEGI **sin una
infraestructura costosa de almacenamiento**. Por eso el procesamiento ocurre en el navegador de
quien usa el portal y el servidor queda reducido a servir archivos estáticos y una API mínima.

```
Navegador (perfil usuario y administrador)                 Servidor Node.js (Express)
┌──────────────────────────────────────────────┐            ┌──────────────────────────────┐
│ app.js (interfaz)                            │  estáticos │ public/ (HTML, CSS, JS, mapa) │
│   ├─ core/fuentes.js (embudo: censo/encuesta,│◄───────────│ /vendor/fflate.js             │
│   │        estatal/federal; límites de cada  │            │                              │
│   │        instrumento)                      │            │                              │
│   ├─ procesador.js ──► Web Worker            │            │                              │
│   │     └─ core/: zip, csv, inegi, encig,    │            │                              │
│   │              agregación                  │            │                              │
│   ├─ core/indicadores.js, viabilidad.js,     │  JSON      │ /api/sesion  (Supabase Auth)  │
│   │         exportar.js                      │            │ /api/series  (tabla series)   │
│   ├─ mapa.js (SVG: coroplético y barras)     │───────────►│                              │
│   └─ caché temporal: sessionStorage          │            └──────────────┬───────────────┘
└──────────────────────────────────────────────┘                           │ HTTPS (service_role)
          El ZIP nunca sale del navegador                          ┌───────▼────────┐
                                                                   │    Supabase     │
                                                                   └────────────────┘
```

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Dónde se procesa | En el navegador, dentro de un Web Worker | Costo de servidor casi nulo, escala con el número de personas, privacidad (el archivo no se sube) y sin exposición del servidor a ZIP maliciosos. La página no se congela. |
| Núcleo | Módulos ES puros en `public/js/core/` | El mismo código corre en el navegador y en Node (pruebas). Sin paso de compilación. |
| Vocabulario de columnas | `public/js/core/columnas.js`, sin dependencias, lo importan los lectores, la agregación y `src/validacion.js` | Una clave de columna que el navegador sabe construir tiene que ser una que el servidor sepa guardar: con dos listas separadas, un desfase solo se nota como un 400 al guardar. La lista blanca del servidor sigue siendo suya; lo único compartido es el vocabulario. |
| Memoria | El worker conserva solo el ZIP comprimido (≈1–30 MB por paquete) y descomprime cada tabla bajo demanda; caché LRU de 4 tablas parseadas; límite de 250 MB por sesión | Un censo descomprimido pesa hasta ~60 MB y una encuesta ~565 MB; mantenerlos enteros no es necesario. |
| Columnas de una variable | Una serie declara su propio `desglose` ([{clave, etiqueta}]); sin él usa las clásicas (total, hombres, mujeres, no especificado) | Toda desagregación que la fuente trae en columnas se queda en columnas, no se parte en variables sueltas: las respuestas de una pregunta de encuesta (Sí, No…) y las categorías de una tabla de censo (tipo de sanción, rango de edad…), igual que hombres y mujeres. La clave de cada columna se puede escribir en una fórmula (`A.si`, `A.amonestacion_publica`). |
| Elegir la fuente antes de cargar | Embudo de dos preguntas en la portada (¿censo o encuesta?, ¿estatal o federal?) sobre el catálogo `public/js/core/fuentes.js`; la zona de carga está bloqueada hasta que hay fuente y cada ZIP se comprueba contra ella (`revisarPaquete`) | Los tres instrumentos no son intercambiables: cambia la unidad de análisis (entidad, institución federal), el formato (conteos ya agregados o microdatos con factor de expansión) y, con ello, qué se puede calcular y si hay mapa. Deducirlo del archivo funciona para el lector, pero deja a quien no es especialista sin saber qué límites tiene lo que acaba de cargar —y sin aviso cuando trae el paquete equivocado—. Preguntarlo primero fija esos límites, permite escribir la ayuda en los términos de cada instrumento y convierte un error silencioso (procesar un censo federal esperando entidades) en una pregunta («este ZIP es del CNGF, ¿cambio de fuente?»). El catálogo es un solo módulo sin dependencias, así que la interfaz, la validación y las pruebas describen las fuentes igual. |
| Tres espacios en vez de una sola pantalla | `estado.vista` (`inicio` \| `trabajo` \| `matriz`), con su sección en el encabezado y guardado en la caché de la pestaña | Procesar variables y evaluar la viabilidad de un indicador son tareas distintas que no se necesitan entre sí (la segunda ni siquiera requiere datos cargados). Mezclarlas en una pantalla obligaba a desplazarse entre dos tablas sin relación y llenaba la barra de botones de las dos. Cada acción lleva a su espacio (agregar variables → «Variables»; responder el cuestionario → «Matriz»), y las cuentas del encabezado dicen qué hay en el otro sin entrar. |
| Desagregación en columnas | La misma dimensión puede pedirse en filas (una por unidad y categoría) o en columnas (`desagregarEn: 'columnas'`), y si las categorías son los sexos toman las columnas clásicas | Un indicador se calcula fila por fila: con el sexo en filas no hay forma de escribir una brecha (`A.mujeres / A.hombres`), ni de pintar un mapa de una sola categoría. Reusar las claves clásicas evita una serie «casi igual» que el resto del portal trataría distinto. El `total` se acumula sobre todos los registros, no sumando categorías, para no inventar un total donde la fuente puso un código. |
| Preguntas de respuesta cerrada como variables | Una columna de catálogo que no trae cantidad (`rnspni1`, `sexo_j`…) genera una variable `medida: 'categoria'` con una columna por respuesta contestada y `total` = registros de la unidad; solo sigue siendo dimensión si la tabla trae cantidades que desglosar, y la desagregación por institución (`nombre1`, sin catálogo) se marca `soloFilas` | En las tablas de entes del censo estatal cada registro es una institución y esas columnas son la pregunta, no una forma de cortar otra cifra: lo que se quiere ver es cuántas instituciones contestaron Sí, No, No identificado… Ofrecerlas solo como desagregación obligaba a marcar «Número de registros» y a elegir una dimensión para ver un dato que es la variable misma, y dejaba el denominador (`A.si / A.total`) fuera de la misma fila. Como las respuestas son columnas, la desagregación que queda abre filas; en columnas, una por institución, la tabla rebasaría el tope de 60. |
| Microdatos | Los CSV de encuesta (hasta 222 MB) se recorren por trozos de 4 MB, acumulando por grupo, y las variables que comparten archivo se calculan en una sola pasada | Convertir 222 MB a un solo texto costaría el doble de memoria; recorrer dos veces el archivo, el doble de tiempo. |
| ZIP | fflate 0.8.3 (≈ 22 kB comprimido) con límites de entradas, tamaño y razón de compresión | 0.8.0–0.8.2 tienen un bucle infinito con ZIP64 malformados (GHSA-px8p-9vwx-vf98). |
| Caché del perfil usuario | `sessionStorage` (se borra al cerrar la pestaña) | "Procesar temporalmente sin persistir": nada se guarda en el servidor. |
| Nombre de la variable | Cada variable y cada serie llevan `pregunta` (el asunto de la tabla o el texto de la pregunta de encuesta) y `nombre` (solo lo que la distingue dentro de ella); se unen con `nombreCompleto()` donde la serie va sola | Concatenarlos daba nombres de hasta 200 caracteres que repetían la pregunta en todas las variables de la misma tabla: ilegibles en la matriz, en los encabezados de las tablas descargadas y en el mapa. Separados, la pregunta se escribe una vez (columna propia en la matriz y en la descarga larga, encabezado del grupo al seleccionar) y el nombre vuelve a caber en una línea. Los dos juntos siguen identificando a la serie, así que la llave de deduplicación y la de la base de datos los incluyen. |
| Persistencia del administrador | Tabla `series` en Supabase, valores en JSONB, `upsert` por pregunta+nombre+nivel+año+desagregación | Cada serie se guarda y lee completa, de forma atómica; volumen pequeño (agregados, no microdatos). |
| Acceso a Supabase | `supabase-js` por HTTPS con `service_role` solo en el servidor; RLS activado sin políticas | El host directo de la BD es solo IPv6 y muchas redes bloquean el 5432; HTTPS funciona en cualquier hosting. Las llaves públicas no pueden leer ni escribir la tabla. |
| Autenticación | Supabase Auth valida la contraseña; el servidor emite su propia cookie HttpOnly, SameSite=Strict, firmada (HMAC, 8 h) y vuelve a comprobar el rol en cada escritura | No se almacenan contraseñas; la revocación del rol es inmediata para escribir. |
| Rol de administración | `app_metadata.role = "admin"` (solo modificable con `service_role`) | `user_metadata` lo puede cambiar el propio usuario; `app_metadata` no. |
| Lectura de series guardadas | Pública (solo lectura) | La única diferencia entre perfiles es poder **guardar** (y eliminar). |
| Mapa | SVG pre-proyectado de Natural Earth (dominio público), 39 kB | Sin librerías de mapas ni teselas externas; descarga SVG/PNG idéntica a la pantalla. |
| Exportación | CSV (UTF-8 con BOM) y XLSX generado a mano (OOXML mínimo) | Sin dependencias pesadas; textos como cadenas en línea, nunca como fórmulas. |
| Fórmulas | Analizador descendente recursivo propio, sin `eval` | Seguridad (sin ejecución de código) y mensajes de error en español. |
| Evaluación de viabilidad | Los diez criterios, la escala y el puntaje viven en `core/viabilidad.js`, sin DOM; las evaluaciones se guardan en la caché de la pestaña y se descargan en CSV/Excel | El cálculo se puede probar en Node y la metodología queda en un solo lugar, citable y actualizable. No se guarda en la base de datos: la tabla `series` guarda series de datos, no evaluaciones. |

## Supuestos (revisar si no aplican)

1. **Año** = edición del censo (p. ej. 2025, como en la maqueta). El **periodo de referencia**
   (2024) se conserva aparte y se incluye en las descargas.
2. **Nivel**: tablas con una columna de entidad → Estatal (unidad: entidad, se suman
   instituciones); sin ella → Federal (unidad: institución del catálogo `instadmi_*` o "Total
   federal"). La columna de entidad es `cve_ent` o, en las ediciones anteriores a 2025, cualquiera
   cuyo catálogo sea el de las 32 entidades (`entidad_a` en el CNGE 2024): el INEGI la renombró y
   depender del nombre dejaba la edición anterior sin nivel estatal. Se validaron CNGE y CNGF 2024
   y 2025 (36 paquetes) y ENCIG 2023 y 2025; otros censos con la misma estructura deberían
   funcionar, pero el municipal (CNGMD) se agregaría por entidad.
3. **Total sin publicar**: si la fuente solo trae hombres y mujeres, el total se muestra "—"; no
   se calcula H+M porque puede haber registros "no identificado". Se puede obtener con un
   indicador (`A.hombres + A.mujeres`).
4. **Crear tabla** (botón de la maqueta) = tabla ancha (una fila por unidad, una columna por
   variable y componente) de las variables seleccionadas, descargable.
5. **Total agregado**: cada tarjeta muestra en Total/Hombres/Mujeres la suma de todas sus
   observaciones (entidades o instituciones), con la misma regla de códigos y sumas parciales.
   Se rotula "Estados Unidos Mexicanos" (estatal) o "Total federal", y encabeza las descargas
   (clave `TOTAL`).
6. **Indicadores**: se calculan sobre el **total agregado** de cada variable y, por separado, con
   cada una de sus columnas (no observación por observación). Con `A.mujeres`, `A.total`,
   `A.amonestacion_publica`… el resultado es un solo valor (columna Total). El diálogo lista las
   columnas de cada variable como fichas que se escriben solas en la fórmula donde está el cursor:
   una clave como `amonestacion_publica` no se adivina, se reconoce. Si todas las variables son
   estatales se puede marcar «Calcular también por entidad federativa»: se emparejan filas por
   entidad y categoría, lo que habilita el mapa; la tarjeta sigue mostrando el valor calculado
   sobre los totales (se guarda en `resumen`, porque sumar porcentajes o tasas por entidad no
   tendría sentido).
7. **Captura manual**: a nivel estatal se reconocen nombres (con o sin acentos, alias como CDMX)
   o claves 01–32; a nivel federal la unidad es el texto escrito.
8. Las **series guardadas** se pueden consultar públicamente; solo el administrador guarda y elimina.

## Revisión crítica de `ArieBrito/gestor_variables`

| Componente | Decisión |
|---|---|
| RLS activado sin políticas + `service_role` solo en el backend | **Reutilizado** (concepto). |
| Cookie de sesión firmada, límite de intentos de login, cabeceras de seguridad | **Reutilizado** (concepto), reescrito sin dependencias. |
| Extracción del ZIP a disco y búsqueda heurística de carpetas con múltiples respaldos | **Descartado**: la estructura del INEGI es uniforme; se lee en memoria (sin rutas largas en Windows ni archivos temporales). |
| Procesamiento en el servidor con tareas en memoria y sondeo de progreso | **Descartado**: el procesamiento pasa al navegador. |
| Clasificador ML (TF-IDF + Naive Bayes) para eje/tema | **Descartado**: fuera del alcance solicitado. |
| Tabla `variables` EAV con `valor` como texto y jerarquía `parent_id` | **Rediseñado**: series con valores numéricos tipados y códigos del INEGI separados. |
| Usuarios propios con hashes de Werkzeug y admin por defecto `admin/admin123` | **Descartado**: Supabase Auth, sin contraseñas por defecto. |
| Despliegue en Netlify Functions | **Reconsiderado y adoptado**: se había descartado por el límite de ~6 MB por petición (los ZIP de muestra llegan a 6,2 MB), pero los ZIP ya se procesan en el navegador y nunca se suben. El portal se publica en el CDN (`dist/`, con las cabeceras de seguridad en `_headers`) y la API corre como función moderna en `/api/*`, que reenvía cada petición a la misma app Express escuchando en `127.0.0.1` dentro de la función: una sola implementación para Netlify, Docker y `npm start`, sin dependencias extra. Costos: 6 MB por envío al guardar series y límite de intentos de inicio de sesión por instancia. No se usa el modo Lambda (`exports.handler`, p. ej. con `serverless-http`) porque Netlify deja de aceptarlo el 1 de julio de 2027. |
| Frontend de 5 300 líneas en un archivo | **Rediseñado** en módulos pequeños. |

## Seguridad

- Llaves: `.env` fuera del repositorio (`.gitignore`); `service_role` nunca llega al navegador.
- CSP estricta (`default-src 'self'`, sin scripts en línea), `nosniff`, `frame-ancestors 'none'`,
  `Referrer-Policy: no-referrer`, HSTS en producción.
- CSRF: cookie SameSite=Strict, verificación de `Origin` y `Content-Type: application/json`.
- Validación estricta (lista blanca) del cuerpo al guardar; límites de tamaño (10 MB, 50 series,
  100 000 filas); errores internos sin detalles.
- XSS: la interfaz nunca usa `innerHTML` con datos; todo texto se inserta como nodo de texto.
- Inyección en hojas de cálculo: el CSV antepone `'` a textos que inician con `= + - @`.

## Costos y despliegue

El servidor necesita ~60 MB de RAM y casi nada de CPU (no procesa archivos). Cabe en el nivel
gratuito o más bajo de Cloud Run, Fly.io, Railway, Render o una VM pequeña; Supabase en su plan
gratuito alcanza para las series agregadas (cada serie estatal ocupa pocos kB). Ver README.
