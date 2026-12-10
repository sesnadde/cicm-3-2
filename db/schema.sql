-- Portal de procesamiento INEGI · Esquema (Supabase / PostgreSQL 15+). Idempotente.
-- Aplicar en Supabase > SQL Editor, o con `npm run db:setup` si tu red permite el puerto 5432.

-- Una serie es una variable, un indicador o un dato capturado a mano, con sus valores por
-- unidad (entidad o institución). Los valores van en JSONB: cada serie se guarda y se lee
-- completa, en una sola operación atómica.
create table if not exists public.series (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null check (tipo in ('variable', 'indicador', 'manual')),
  -- Asunto de la tabla del INEGI (o pregunta de la encuesta). Va aparte del nombre: todas las
  -- variables de una tabla la comparten, y dentro del nombre lo hacía ilegible. Nula en los
  -- indicadores y en la captura manual, que no salen de una tabla.
  pregunta        text check (char_length(pregunta) between 1 and 500),
  nombre          text not null check (char_length(nombre) between 1 and 500),
  nivel           text not null check (nivel in ('Estatal', 'Federal', 'Mixto')),
  anio            smallint check (anio between 1900 and 2100),
  periodo         text,
  fuente          text,
  formula         text,
  desagregacion   text,
  filas           jsonb not null check (jsonb_typeof(filas) = 'array'),
  n_filas         integer not null,
  -- Columnas propias de la serie [{clave, etiqueta}]: las respuestas de una pregunta de
  -- encuesta (Sí, No…). Nulo en los censos y en la captura manual, que usan las clásicas
  -- (total, hombres, mujeres).
  desglose        jsonb,
  -- Total agregado, con una celda por columna. Solo los indicadores lo guardan: el de una
  -- variable es la suma de sus filas, pero el de un indicador no (no se suman porcentajes).
  resumen         jsonb,
  guardado_por    uuid references auth.users (id) on delete set null,
  actualizado_en  timestamptz not null default now(),
  -- Guardar de nuevo la misma serie la reemplaza
  constraint series_unica unique nulls not distinct (pregunta, nombre, nivel, anio, desagregacion)
);

-- Para bases creadas con una versión anterior de este esquema
alter table public.series add column if not exists resumen jsonb;
alter table public.series add column if not exists desglose jsonb;
alter table public.series add column if not exists pregunta text;
-- La pregunta entra en la llave única: sin ella, la variable «Total» de dos tablas distintas
-- sería la misma serie. Las series guardadas antes conservan su nombre largo y su pregunta nula.
alter table public.series drop constraint if exists series_unica;
alter table public.series add constraint series_unica unique nulls not distinct (pregunta, nombre, nivel, anio, desagregacion);

create index if not exists series_actualizado_idx on public.series (actualizado_en desc);

-- RLS activado y sin políticas: las llaves públicas (anon/publishable) no pueden leer ni
-- escribir. Solo el backend, con la llave service_role, accede a la tabla.
alter table public.series enable row level security;
revoke all on public.series from anon, authenticated;
