-- Réplica mínima del entorno Supabase previo a M1a, SOLO para pruebas locales.
-- Columnas tomadas de src/integrations/supabase/types.ts. No es el esquema de producción.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator noinherit login;
grant anon, authenticated, service_role to authenticator;
create extension if not exists pgcrypto;
-- Privilegios por defecto de Supabase para objetos creados por postgres en public
-- (documentados por Supabase; en producción se verifican con la comprobación 0b de M1b).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, owner_id text, metadata jsonb, version text, created_at timestamptz default now(),
  updated_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
-- Privilegios por defecto de Supabase en storage (supuesto; ver informe): se prueban ambos casos.
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
create policy "Public can upload to matriculas" on storage.objects for insert to anon with check (bucket_id = 'matriculas');
create policy "Staff can view matriculas files" on storage.objects for select to authenticated using (bucket_id = 'matriculas');
create policy "Intranet lectura" on storage.objects for select to authenticated using (bucket_id = 'intranet');
insert into storage.buckets (id, name, public) values ('matriculas','matriculas', true), ('intranet','intranet', true);

create type public.app_role as enum ('admin','editor','viewer','utp','docente','superadmin','direccion','inspectoria');
create type public.matricula_estado as enum ('borrador','solicitada','en_revision','observada','aprobada','rechazada','retirada');
create table public.colegios (id uuid primary key default gen_random_uuid(), activo boolean not null default true,
  nombre text not null, slug text not null unique, owner_id uuid, config jsonb default '{}', created_at timestamptz default now(), updated_at timestamptz default now());
create table public.cursos (id uuid primary key default gen_random_uuid(), colegio_id uuid not null references public.colegios(id),
  nombre text not null, created_at timestamptz default now());
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid not null,
  colegio_id uuid references public.colegios(id), role public.app_role not null, created_at timestamptz default now());
create table public.periodos_matricula (id uuid primary key default gen_random_uuid(), colegio_id uuid not null references public.colegios(id),
  activo boolean not null default true, anio int not null default 2027, nombre text not null default 'P', fecha_inicio date not null default current_date,
  fecha_fin date, requiere_documentos boolean default false, cupos_por_curso jsonb default '{}', instrucciones text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table public.matriculas (
  id uuid primary key default gen_random_uuid(), colegio_id uuid not null references public.colegios(id),
  periodo_id uuid not null references public.periodos_matricula(id), estado public.matricula_estado not null default 'solicitada',
  codigo_seguimiento text not null default ('MAT-' || substr(md5(random()::text),1,8)),
  numero_matricula int, curso_postula_id uuid, curso_asignado_id uuid, revisado_por uuid, fecha_aprobacion timestamptz,
  estudiante_nombres text not null default 'E', estudiante_apellidos text not null default 'A', estudiante_rut text,
  estudiante_fecha_nacimiento date, estudiante_genero text, estudiante_nacionalidad text, estudiante_direccion text,
  estudiante_comuna text, estudiante_region text, estudiante_vive_con text, prevision_salud text, es_pie boolean not null default false,
  diagnostico_pie text, alergias_enfermedades text, medicamentos text,
  apoderado_titular_nombres text not null default 'T', apoderado_titular_apellidos text not null default 'T',
  apoderado_titular_rut text not null default '11111111-1', apoderado_titular_parentesco text not null default 'madre',
  apoderado_titular_telefono text not null default '+56900000000', apoderado_titular_email text, apoderado_titular_direccion text,
  apoderado_titular_nivel_estudios text, apoderado_titular_ocupacion text, apoderado_suplente_nombres text, apoderado_suplente_rut text,
  apoderado_suplente_telefono text, apoderado_suplente_parentesco text, apoderado_suplente_email text, colegio_procedencia text,
  repite_grado boolean not null default false, prioritario_preferente boolean not null default false,
  observaciones_apoderado text, observaciones_internas text, alumno_id uuid,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table public.matricula_documentos (id uuid primary key default gen_random_uuid(),
  matricula_id uuid not null references public.matriculas(id) on delete cascade, tipo_documento text not null,
  nombre_archivo text not null, archivo_url text not null, estado text not null default 'pendiente', observacion text,
  created_at timestamptz default now());
alter table public.matricula_documentos enable row level security;
alter table public.matriculas enable row level security;
create policy "Public can insert matricula_documentos" on public.matricula_documentos for insert to anon, authenticated with check (true);
create policy "Staff read docs" on public.matricula_documentos for select to authenticated using (true);
grant all on all tables in schema public to anon, authenticated, service_role;

create function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = 'superadmin') $$;
create function public.has_role(_user_id uuid, _colegio_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from public.user_roles where user_id = _user_id and colegio_id = _colegio_id and role = _role) $$;

-- aprobar_matricula ORIGINAL simulada (su cuerpo real no está en el repo): vulnerable a propósito,
-- igual que lo descrito en la auditoría (SECURITY DEFINER, sin validación, ejecutable por anon).
create function public.aprobar_matricula(p_matricula_id uuid, p_curso_id uuid, p_revisor_id uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select coalesce(max(numero_matricula),0)+1 into n from public.matriculas;
  update public.matriculas set estado = 'aprobada', curso_asignado_id = p_curso_id, revisado_por = p_revisor_id,
         numero_matricula = n, fecha_aprobacion = now() where id = p_matricula_id;
  return json_build_object('ok', true, 'numero_matricula', n);
end $$;
grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to anon, authenticated, service_role;
