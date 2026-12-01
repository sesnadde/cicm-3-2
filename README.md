# Procesador de datos del INEGI

Portal público para procesar los **paquetes de datos abiertos (CSV/ZIP) del INEGI**, crear
indicadores, generar mapas coropléticos por entidad y descargar los resultados. Los ZIP se
procesan **en el navegador**: no se suben al servidor. Se admiten dos formatos:

- **Censos de gobierno** (CNGE, CNGF…): tablas de conteos ya agregados por entidad o institución.
  Las **categorías de cada tabla son columnas** de una sola variable (tipo de sanción, rango de
  edad, grupo atendido…), con una variable por cada sexo que la tabla distingue.
- **Encuestas** (ENCIG…): un ZIP con una carpeta por sección y **microdatos** (una fila por
  persona, vivienda o trámite). Cada pregunta es una variable y sus **respuestas son sus
  columnas** (Sí, No, Mucha confianza…), estimadas con el factor de expansión que publica el
  INEGI, igual que Hombres y Mujeres lo son de una variable de censo.

- **Perfil usuario** (público): carga ZIP, selecciona variables (con desagregación opcional),
  crea tablas e indicadores, ve mapas y descarga CSV/Excel/SVG/PNG. Todo queda en una caché
  temporal de la pestaña.
- **Evaluar indicador**: cuestionario de los diez criterios de la metodología de viabilidad
  (Sí / Parcialmente / No) que llena sola la matriz de evaluación y calcula el porcentaje de
  viabilidad. No necesita cargar ningún archivo.
- **Perfil administrador**: lo mismo y, además, guarda y elimina series en la base de datos
  (Supabase). Las series guardadas se pueden consultar y reutilizar desde el portal.

Documentación técnica:
- [docs/analisis-inegi.md](docs/analisis-inegi.md): estructura de los ZIP, patrones, trampas y verificación.
- [docs/metodologia-viabilidad.md](docs/metodologia-viabilidad.md): los diez criterios, la escala,
  el puntaje y cómo se aplican en la sección «Evaluar indicador».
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

## Uso

1. Descarga de [inegi.org.mx/datosabiertos](https://www.inegi.org.mx/datosabiertos/) el ZIP en CSV
   de un censo de gobierno y arrástralo al recuadro (puedes cargar varios).
2. Selecciona variables. Cada tabla puede **desagregarse** por una columna de catálogo (tipo de
   trámite, pueblo indígena, institución…). "Número de registros" sirve para preguntas Sí/No.
3. En el espacio de trabajo cada tarjeta muestra el **total agregado** (suma de todas sus
   observaciones) y sus columnas (hombres y mujeres, o las categorías de la tabla); «Ver valores»
   despliega el detalle.
   Acciones: **Crear tabla** (formato ancho), **Crear indicador** (se calcula sobre los totales;
   fórmulas con `+ - * / ^`, `redondear`, `raiz`, `ln`, `log`, `abs` y las columnas de cada
   variable (`A.total`, `A.mujeres`, `A.si`, `A.amonestacion_publica`…, según la variable);
   con variables estatales puede calcularse también por entidad, donde
   además funcionan `suma`, `promedio`, `min` y `max`), **Mapa** (variables estatales),
   **Descargar** (Excel o CSV) y **Agregar información manualmente** (p. ej. población para tasas).
4. Códigos del INEGI que se conservan: NA (no aplica), NSS (no cuenta con elementos para
   responder), ND (no disponible), NP (no publicable). `*` = suma parcial (se omitieron registros
   NSS/ND/NP); `—` = la fuente no trae ese dato.

## Estructura

```
src/            servidor: app.js (Express, seguridad, API), sesion.js, supabase.js, validacion.js, config.js
public/         portal estático
  js/core/      núcleo isomorfo: columnas y texto (compartidos, sin dependencias), csv, zip,
                inegi, encig, agregacion, paquete, indicadores, exportar, manual, viabilidad, entidades
  js/           interfaz: app.js, procesador(.worker).js, mapa.js, ui.js, api.js
  data/         mexico-estados.json (generado con scripts/construir-mapa.js desde Natural Earth)
db/schema.sql   esquema de Supabase
scripts/        db-setup, crear-admin, construir-mapa, construir-sitio (build para Netlify)
netlify/        functions/api.mjs: la API como función de Netlify (configuración en netlify.toml)
test/           pruebas (node:test)
docs/           análisis y arquitectura
```

Mapa: Natural Earth 1:10m Admin 1 (dominio público).
