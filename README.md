# Procesador de datos del INEGI

Portal público para procesar los **paquetes de datos abiertos (CSV/ZIP) del INEGI**, crear
indicadores, generar mapas coropléticos por entidad y descargar los resultados. Los ZIP se
procesan **en el navegador**: no se suben al servidor.

## Las tres fuentes y el embudo

El portal está pensado para tres instrumentos del INEGI y **pregunta cuál se va a usar antes de
cargar nada**, porque no se procesan igual: cambia la unidad de análisis, el formato del paquete
y, por tanto, lo que se puede calcular. El embudo de la portada hace dos preguntas —
**¿censo o encuesta?** y, si es censo, **¿estatal o federal?** — y después muestra la ficha de la
fuente (qué mide, unidad de análisis, ediciones verificadas, si hay mapa y qué permite y qué no)
junto a la zona de carga, que sigue bloqueada mientras no haya fuente elegida.

| Fuente | Rama del embudo | Unidad de análisis | Formato | Mapa |
|---|---|---|---|---|
| **CNGE** · Censo Nacional de Gobiernos Estatales | Censo → Estatal | Entidad federativa | Conteos ya agregados, un ZIP por módulo | Sí |
| **CNGF** · Censo Nacional de Gobierno Federal | Censo → Federal | Institución de la APF | Conteos ya agregados, un ZIP por módulo | No |
| **ENCIG** · Encuesta Nacional de Calidad e Impacto Gubernamental | Encuesta | Entidad federativa (18 años y más, ciudades de 100 mil habitantes o más) | Microdatos, un solo ZIP con la encuesta completa | Sí |

Ediciones verificadas con paquetes reales: **CNGE y CNGF 2024 y 2025** (los 36 módulos) y
**ENCIG 2023 y 2025**. Otros años del mismo programa funcionan igual mientras el INEGI no cambie
la estructura. Quien necesite otro programa (CNGM, CNPJE, ENVIPE…) tiene en el primer paso la
opción **«Tengo otro paquete de datos abiertos del INEGI»**, que acepta cualquier ZIP con la misma
estructura sin las comprobaciones propias de las tres fuentes.

Al cargar, el portal **comprueba que el ZIP sea de la fuente elegida** (lo reconoce por los
archivos del paquete, no por el nombre del archivo). Si es de otra de las tres, no lo procesa con
las reglas equivocadas: ofrece cambiar de fuente, conservando lo que ya está en el espacio de
trabajo. Los dos formatos que sabe leer son:

- **Censos de gobierno** (CNGE, CNGF…): tablas de conteos ya agregados por entidad o institución.
  Las **categorías de cada tabla son columnas** de una sola variable (tipo de sanción, rango de
  edad, grupo atendido…), con una variable por cada sexo que la tabla distingue.
- **Encuestas** (ENCIG…): un ZIP con una carpeta por sección y **microdatos** (una fila por
  persona, vivienda o trámite). Cada pregunta es una variable y sus **respuestas son sus
  columnas** (Sí, No, Mucha confianza…), estimadas con el factor de expansión que publica el
  INEGI, igual que Hombres y Mujeres lo son de una variable de censo.

En los dos formatos la **pregunta** (el asunto de la tabla del censo o el texto de la pregunta de
la encuesta) va **aparte del nombre de la variable**, en su propia columna de la tabla de trabajo
y de las descargas: todas las variables de una tabla la comparten, así que repetirla dentro del
nombre lo volvía ilegible. En la ventana de selección la pregunta encabeza su grupo de variables.

## Los espacios del portal

El portal tiene **tres espacios**, cada uno con su sección en el encabezado (la sección activa se
marca y lleva la cuenta de lo que contiene; al recargar se vuelve a la última que se usó):

- **Inicio**: qué es el portal, el embudo de fuente con su ficha y la zona de carga del ZIP.
- **Variables** (el espacio de trabajo): carga ZIP, selecciona variables (con desagregación
  opcional en filas o en columnas), crea tablas e indicadores, ve mapas y descarga
  CSV/Excel/SVG/PNG. Todo queda en una caché temporal de la pestaña.
- **Matriz de evaluación**: cuestionario de los diez criterios de la metodología de viabilidad
  (Sí / Parcialmente / No) que llena sola la matriz y calcula el porcentaje de viabilidad. No
  necesita cargar ningún archivo; si hay un indicador seleccionado en «Variables», el
  cuestionario llega con su nombre, año y fórmula.
- **Perfil administrador**: lo mismo y, además, guarda y elimina series en la base de datos
  (Supabase). Las series guardadas se pueden consultar y reutilizar desde el portal.

Documentación técnica:
- [docs/analisis-inegi.md](docs/analisis-inegi.md): estructura de los ZIP, patrones, trampas y verificación.
- [docs/metodologia-viabilidad.md](docs/metodologia-viabilidad.md): los diez criterios, la escala,
  el puntaje y cómo se aplican en la sección «Matriz de evaluación».
- [docs/arquitectura.md](docs/arquitectura.md): arquitectura, decisiones, supuestos, seguridad y
  revisión crítica del prototipo anterior.

## Requisitos

- Node.js 22 o superior.
- Opcional, para el perfil administrador: un proyecto de [Supabase](https://supabase.com).

## Instalación y ejecución local

```bash
npm ci
cp .env.example .env      # y completa los valores (ver abajo)
npm run dev               # http://localhost:3000, con recarga automática
```

Sin variables de Supabase el portal funciona completo para el perfil usuario; el acceso de
administración y las series guardadas aparecen deshabilitados.

Con Docker no hace falta instalar Node: `docker compose --profile dev up --build`
(ver [Docker Compose](#docker-compose)).

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo con recarga automática (lee `.env`) |
| `npm start` | Servidor de producción |
| `npm test` | Pruebas (núcleo, servidor y, si existen, paquetes reales en `../INEGI` o `INEGI_DIR`; los ZIP de encuesta también se buscan en la raíz del repositorio) |
| `npm run build` | Arma `dist/` para Netlify (portal, `fflate` y cabeceras de seguridad en `_headers`) |
| `npm run db:setup` | Aplica `db/schema.sql` por Postgres (requiere salida al puerto 5432) |
| `npm run admin:crear -- correo@dominio.mx` | Crea o promueve una cuenta de administración |

## Variables de entorno

| Variable | Uso |
|---|---|
| `NODE_ENV` | `production` en el servidor público (cookies `Secure`, HSTS) |
| `PORT`, `HOST` | Puerto (3000) e interfaz (`0.0.0.0`) |
| `TRUST_PROXY` | Número de proxies inversos confiables (normalmente `1` en hosting administrado) |
| `SUPABASE_URL` | URL del proyecto |
| `SUPABASE_PUBLISHABLE_KEY` | Llave publicable; el servidor la usa para verificar contraseñas |
| `SUPABASE_SERVICE_ROLE_KEY` | Llave `service_role`. **Solo servidor**; nunca en el navegador ni en git |
| `DATABASE_URL` | Solo para `npm run db:setup` |
| `SESSION_SECRET` | Obligatoria con Supabase (≥ 32 caracteres); firma la cookie de sesión |

## Base de datos y administradores (una sola vez)

1. **Esquema**: en Supabase → *SQL Editor*, pega y ejecuta [`db/schema.sql`](db/schema.sql)
   (es idempotente). Desde redes que permiten el puerto 5432 también sirve `npm run db:setup`.
2. **Cuenta de administración**: `npm run admin:crear -- correo@dominio.mx`. Si la cuenta no
   existe, se crea con una contraseña temporal aleatoria que se muestra una sola vez; si existe,
   solo se le asigna el rol. El rol vive en `app_metadata.role = "admin"`.
3. **Cambiar contraseña**: Supabase → *Authentication → Users* → enviar recuperación.
4. **Revocar el rol** (efecto inmediato para guardar o eliminar):
   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data - 'role' where email = 'correo@dominio.mx';
   ```

## Despliegue público de bajo costo

### Netlify (recomendado)

`netlify.toml` ya trae todo: Netlify ejecuta `npm run build`, publica `dist/` en su CDN y despliega
la API (`/api/*`) como función (`netlify/functions/api.mjs`), que ejecuta la misma app Express de
`src/app.js`. HTTPS, HSTS y cookies `Secure` quedan activos sin configurar nada más.

1. En Netlify: **Add new project → Import an existing project → GitHub** y elige este repositorio.
   Netlify lee la configuración de `netlify.toml`; no cambies el comando ni la carpeta de publicación.
2. En **Project configuration → Environment variables** agrega, con alcance **Functions**:
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y `SESSION_SECRET`.
   No hacen falta `NODE_ENV`, `PORT`, `HOST`, `TRUST_PROXY` ni `DATABASE_URL` (no la subas: AWS
   limita a 4 KB el total de variables de las funciones). Sin las de Supabase el portal funciona
   igual, pero sin administración.
3. **Deploy**. Cada `git push` a `main` vuelve a desplegar. Para probar antes en local:
   `npx netlify-cli serve` (lee `.env`).

Diferencias frente a un servidor propio, propias de las funciones de Netlify:
- **6 MB por envío** al guardar series (en vez de 10 MB). Si una selección muy grande se rechaza,
  el portal pide guardar menos series a la vez.
- El **límite de intentos de inicio de sesión** vive en la memoria de cada instancia de la función,
  así que es menos estricto que en un servidor único; Supabase Auth aplica además sus propios límites.

### Contenedor o servidor Node

El servidor no procesa archivos (≈ 60 MB de RAM, CPU mínima), así que basta la instancia más
pequeña de cualquier hosting de Node o contenedores:

- **Contenedor** (Google Cloud Run, Fly.io, Railway, Render): usa el `Dockerfile` incluido y define
  las variables de entorno en el panel del proveedor. Cloud Run escala a cero (paga por uso).
- **VM o servidor propio**: `npm ci --omit=dev && NODE_ENV=production npm start` detrás de nginx o
  Caddy con HTTPS, bajo un supervisor (systemd o pm2).

En todos los casos: sirve el portal por **HTTPS**, define `NODE_ENV=production`, un
`SESSION_SECRET` largo y `TRUST_PROXY=1` si hay un proxy delante. Comprobación de salud: `GET /healthz`.
En plataformas *serverless* el límite por envío lo fija la plataforma (en Netlify, 6 MB).

### Docker Compose

`docker-compose.yml` construye el `Dockerfile` de la raíz y lee `.env` si existe (es opcional: sin
Supabase el portal levanta igual, sin administración). En marcha solo queda el portal: el servidor
no procesa los ZIP —eso ocurre en el navegador— y la base de datos es Supabase, un servicio
administrado, así que no hay nada más que levantar en local. Los demás perfiles son tareas
puntuales que terminan y se eliminan.

| Comando | Qué hace |
|---|---|
| `docker compose up --build` | Portal como en producción en `http://localhost:3000` (`PORT` del `.env` cambia el puerto publicado) |
| `docker compose --profile dev up --build` | Desarrollo: `src/` y `public/` montados desde el repositorio con recarga automática |
| `docker compose --profile test run --rm pruebas` | Ejecuta `npm test` dentro del contenedor |
| `docker compose --profile admin run --rm admin correo@dominio.mx` | Crea o promueve una cuenta de administración (requiere Supabase en `.env`) |
| `docker compose down` | Detiene y elimina los contenedores |

Detalles que conviene saber:

- El servicio `portal` fuerza `NODE_ENV=production` y el puerto 3000 **dentro** del contenedor, así
  que un `.env` de desarrollo no lo cambia; el resto de las variables (`SUPABASE_*`,
  `SESSION_SECRET`, `TRUST_PROXY`…) sí salen del `.env`. El contenedor corre como usuario `node`,
  en **solo lectura** y sin capacidades extra, y la comprobación de salud es `GET /healthz`.
- En `dev` las dependencias son las de la imagen: si cambias `package.json`, reconstruye
  (`--build`). La recarga no se dispara con editores que reemplazan el archivo en lugar de
  escribirlo (`sed -i`, por ejemplo); en ese caso reinicia el servicio.
- La prueba de paquetes reales del INEGI se omite si no hay ZIP. Para incluirla, descomenta en
  `docker-compose.yml` el montaje `../INEGI:/datos:ro` del servicio `pruebas` (`INEGI_DIR=/datos`).
- `npm run db:setup` no tiene servicio porque necesita salida al puerto 5432 y la dependencia de
  desarrollo `pg`, que no va en la imagen: usa Supabase → *SQL Editor* con `db/schema.sql`.

## Uso

1. **Elige la fuente**: ¿censo o encuesta? Y, si es censo, ¿estatal o federal? La ficha que
   aparece dice qué mide ese instrumento, cuál es su unidad de análisis y qué permite y qué no.
2. Descarga el ZIP **en CSV** del programa y año que indique la ficha (el enlace lleva a la página
   del programa en el sitio del INEGI) y arrástralo al recuadro. En los censos puedes cargar varios
   módulos o años; la encuesta viene en un solo ZIP completo.
3. Selecciona variables. En las tablas de entes del censo estatal, cada **pregunta de respuesta
   cerrada** es una variable que se marca (p. ej. en `m1s12p1`: cuadro general de clasificación
   archivística, catálogo de disposición documental, sistema automatizado de gestión documental):
   la serie trae una columna por respuesta (Sí, En proceso, No, No identificado…) con **cuántas
   instituciones** la contestaron, y la columna **Total** son todas las instituciones de la
   entidad, el denominador de `A.si / A.total * 100`. No hace falta desagregar nada para verlas.

   Además, cada tabla puede **desagregarse** por una columna de catálogo (sexo, tipo
   de trámite, pueblo indígena, institución…), **en filas** o **en columnas**:
   - **En filas** (como hasta ahora): una fila por unidad y categoría (Aguascalientes · Hombre,
     Aguascalientes · Mujer…). Cada fila se calcula por separado, así que un indicador no puede
     comparar dos categorías entre sí.
   - **En columnas**: una sola fila por unidad y una columna por categoría. Es lo que permite
     indicadores *por* categoría (`A.mujeres / A.total * 100`), mapas de una categoría y
     comparaciones dentro de la misma entidad. Si las categorías son los sexos (Hombre, Mujer,
     No especificado), quedan en las columnas clásicas `hombres`, `mujeres` y `no_especificado`,
     igual que en las tablas donde el censo ya publica el sexo en columnas; si no, cada categoría
     estrena su propia columna. Cuando la variable ya traía columnas propias (categorías de la
     tabla o respuestas de la encuesta) se cruzan ambas (`Hombre – Confianza`), hasta 60 columnas.
     La columna **Total** sigue siendo la de todos los registros de la unidad, no una suma de
     categorías: los códigos del INEGI y las sumas parciales se resuelven igual que sin desagregar.

   Las preguntas de respuesta cerrada solo siguen ofreciéndose como desagregación cuando la tabla
   trae además cantidades que desglosar por ellas; la desagregación **por institución** solo puede
   ir en filas (en columnas serían cientos). "Número de registros" cuenta las instituciones.
4. En el espacio de trabajo cada tarjeta muestra el **total agregado** (suma de todas sus
   observaciones) y sus columnas (hombres y mujeres, o las categorías de la tabla); «Ver valores»
   despliega el detalle.
   La barra separa lo que siempre se puede hacer —**Agregar datos** (menú: cargar otro ZIP, traer
   más variables de los paquetes abiertos o capturar cifras a mano, p. ej. población para tasas)
   y **Descargar**— de lo que opera sobre las variables marcadas con sus casillas, que queda
   apagado hasta que seleccionas alguna. El «?» del título y los globos de cada botón explican
   qué hace cada cosa y qué falta para poder usarla.
   Acciones sobre la selección: **Crear tabla** (formato ancho), **Crear indicador** (se calcula sobre los totales;
   fórmulas con `+ - * / ^`, `redondear`, `raiz`, `ln`, `log`, `abs` y las columnas de cada
   variable (`A.total`, `A.mujeres`, `A.si`, `A.amonestacion_publica`…, según la variable);
   con variables estatales puede calcularse también por entidad, donde
   además funcionan `suma`, `promedio`, `min` y `max`), **Mapa** (variables estatales; la misma
   ventana ofrece tres pestañas sobre los mismos valores —**Tabla**, **Mapa** y **Barras**, estas
   dos últimas de mayor a menor y con el mismo color por clase—; el dibujo se baja en SVG o PNG,
   **con o sin título**: sin él se quitan título, subtítulo y la banda que ocupan, para pegarlo en
   un documento que ya los lleva, y la línea de la fuente se conserva; la tabla se baja en CSV o
   Excel) y, con sesión de administración, **Guardar en base de datos**.
5. Códigos del INEGI que se conservan: NA (no aplica), NSS (no cuenta con elementos para
   responder), ND (no disponible), NP (no publicable). `*` = suma parcial (se omitieron registros
   NSS/ND/NP); `—` = la fuente no trae ese dato.

## Estructura

```
src/            servidor: app.js (Express, seguridad, API), sesion.js, supabase.js, validacion.js, config.js
public/         portal estático
  js/core/      núcleo isomorfo: columnas, texto y fuentes (compartidos, sin dependencias), csv,
                zip, inegi, encig, agregacion, paquete, indicadores, exportar, manual, viabilidad,
                entidades. fuentes.js describe las tres fuentes y es de donde sale el embudo
  js/           interfaz: app.js, procesador(.worker).js, mapa.js, ui.js, api.js
  data/         mexico-estados.json (generado con scripts/construir-mapa.js desde Natural Earth)
db/schema.sql   esquema de Supabase
scripts/        db-setup, crear-admin, construir-mapa, construir-sitio (build para Netlify)
netlify/        functions/api.mjs: la API como función de Netlify (configuración en netlify.toml)
Dockerfile      imagen de producción; docker-compose.yml añade los perfiles dev, test y admin
test/           pruebas (node:test)
docs/           análisis y arquitectura
```

Mapa: Natural Earth 1:10m Admin 1 (dominio público).
