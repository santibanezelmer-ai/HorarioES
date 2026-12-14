-- Réplica LOCAL mínima de producción para probar las migraciones de matrícula.
-- Estructura copiada del catálogo de producción (consultas de solo lectura, sin datos).
-- Estado: ANTERIOR a 20261201120050, 20261211120000/120100/120200 y 20261214174847, que
-- correr.sh aplica después desde supabase/migrations (los archivos reales del repositorio).
-- Los cuerpos de las funciones auxiliares se copian con sus saltos de línea \r\n originales para
-- que su md5(prosrc) coincida con producción (ver huellas-produccion.txt).

-- Roles de Supabase (sin login) -------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create extension if not exists pgcrypto;

-- auth (equivalente funcional: auth.uid() y auth.role() leen los claims del JWT como Supabase)
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claim.sub', true),
                         (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(current_setting('request.jwt.claim.role', true),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Tipos -----------------------------------------------------------------------------------
create type public.app_role as enum ('admin','editor','viewer','utp','docente','superadmin','direccion','inspectoria');
-- Sin «verificada»: la agrega 20261211120000 (se reproduce la cadena real).
create type public.matricula_estado as enum ('borrador','solicitada','en_revision','observada','aprobada','rechazada','retirada');
create type public.nivel_curso as enum ('prebásica','1er ciclo','2do ciclo');

-- Tablas (columnas, tipos, defaults y restricciones de producción) -----------------------------
create table public.colegios (
  id uuid not null default gen_random_uuid() primary key, nombre text not null default 'Mi Colegio'::text,
  logo_url text, viernes_max_slot integer, owner_id uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  slug text not null, activo boolean not null default true, color_primario text,
  config jsonb not null default '{}'::jsonb,
  tipo text not null default 'produccion'::text check (tipo = any (array['produccion','demo','prueba'])));
create table public.user_roles (
  id uuid not null default gen_random_uuid() primary key, user_id uuid not null, colegio_id uuid,
  role public.app_role not null default 'viewer'::public.app_role, created_at timestamptz not null default now(),
  check ((role = 'superadmin'::public.app_role) or (colegio_id is not null)), unique (user_id, colegio_id, role));
create table public.profiles (
  id uuid not null default gen_random_uuid() primary key, user_id uuid not null unique, display_name text,
  email text, avatar_url text, colegio_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.cursos (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, nombre text not null,
  nivel public.nivel_curso not null default '1er ciclo'::public.nivel_curso, prof_jefe_id uuid,
  asignaturas jsonb not null default '{}'::jsonb, titulares jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.alumnos (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, curso_id uuid not null,
  nombres text not null, apellidos text not null, rut text, nivel text, fecha_nacimiento date, apoderado text,
  telefono text, numero_lista integer, retirado_en date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), fecha_ingreso date);
create table public.periodos_matricula (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, anio integer not null,
  nombre text not null, fecha_inicio date not null default current_date, fecha_fin date,
  activo boolean not null default true, requiere_documentos boolean not null default true,
  cupos_por_curso jsonb not null default '{}'::jsonb, instrucciones text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (colegio_id, anio));
-- Sin verificacion/verificado_por/verificado_en (120100) ni ingresada_por (174847).
create table public.matriculas (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, periodo_id uuid not null,
  alumno_id uuid, curso_postula_id uuid, curso_asignado_id uuid, numero_matricula integer,
  codigo_seguimiento text not null unique,
  estado public.matricula_estado not null default 'solicitada'::public.matricula_estado,
  estudiante_nombres text not null, estudiante_apellidos text not null, estudiante_rut text,
  estudiante_fecha_nacimiento date, estudiante_genero text, estudiante_nacionalidad text default 'Chilena'::text,
  estudiante_direccion text, estudiante_comuna text, estudiante_region text, estudiante_vive_con text,
  es_pie boolean not null default false, diagnostico_pie text, prevision_salud text, alergias_enfermedades text,
  medicamentos text, apoderado_titular_nombres text not null, apoderado_titular_apellidos text not null,
  apoderado_titular_rut text not null, apoderado_titular_parentesco text not null default 'Madre'::text,
  apoderado_titular_telefono text not null, apoderado_titular_email text, apoderado_titular_direccion text,
  apoderado_titular_nivel_estudios text, apoderado_titular_ocupacion text, apoderado_suplente_nombres text,
  apoderado_suplente_rut text, apoderado_suplente_telefono text, apoderado_suplente_parentesco text,
  apoderado_suplente_email text, colegio_procedencia text, repite_grado boolean not null default false,
  prioritario_preferente boolean not null default false, observaciones_apoderado text, observaciones_internas text,
  revisado_por uuid, fecha_aprobacion timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  motivo_observacion_publico text, datos_ficha jsonb not null default '{}'::jsonb);
create table public.change_log (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, user_id uuid not null,
  descripcion text not null, created_at timestamptz not null default now());
create table public.anotaciones (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, alumno_id uuid not null,
  curso_id uuid, asignatura_id uuid, fecha date not null default current_date,
  tipo text not null default 'neutra'::text check (tipo = any (array['positiva','neutra','negativa'])),
  categoria text, descripcion text not null, registrado_por uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.atrasos (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, alumno_id uuid not null,
  curso_id uuid, fecha date not null default current_date, hora time, motivo text,
  justificado boolean not null default false, registrado_por uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.retiros (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, alumno_id uuid not null,
  curso_id uuid, fecha date not null default current_date, hora time, retirado_por text, motivo text,
  registrado_por uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- Solo para c1_colegios_viewer_familiar (columnas que usa).
create table public.invitaciones (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, email text not null,
  role public.app_role not null, accepted_at timestamptz, expires_at timestamptz default now() + interval '7 days');
-- Fichas docentes (columnas que usa 20261215130000). Sin privilegios para authenticated/anon (se
-- revocan abajo): la asignación debe funcionar sin que el docente lea esta tabla.
create table public.docentes (
  id uuid not null default gen_random_uuid() primary key, colegio_id uuid not null, nombre text not null,
  user_id uuid, invited_email text, ficha jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index docentes_user_id_colegio_unique on public.docentes (colegio_id, user_id) where user_id is not null;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
do $$ declare t text; begin
  foreach t in array array['colegios','user_roles','profiles','cursos','alumnos','periodos_matricula','matriculas',
                           'change_log','anotaciones','atrasos','retiros','invitaciones'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
revoke all on table public.docentes from authenticated, anon;

-- Funciones auxiliares de producción (cuerpos exactos, con \r\n) ----------------------------
create function public.update_updated_at_column() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT EXISTS (\r\n    SELECT 1 FROM public.user_roles\r\n    WHERE user_id = _user_id AND role = ''superadmin'' AND colegio_id IS NULL\r\n  )\r\n';
create function public.has_role(_user_id uuid, _colegio_id uuid, _role public.app_role) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT public.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1 FROM public.user_roles\r\n    WHERE user_id = _user_id AND colegio_id = _colegio_id AND role = _role\r\n  )\r\n';
create function public.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT public.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1 FROM public.user_roles\r\n    WHERE user_id = _user_id AND colegio_id = _colegio_id\r\n  )\r\n';
create function public.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT public.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1 FROM public.user_roles\r\n    WHERE user_id = _user_id AND colegio_id = _colegio_id\r\n      AND role IN (''admin'',''editor'',''utp'')\r\n  )\r\n';
create function public.user_colegio_id(_user_id uuid) returns uuid language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT colegio_id FROM public.profiles WHERE user_id = _user_id LIMIT 1\r\n';
revoke all on function public.user_colegio_id(uuid) from public;
grant execute on function public.user_colegio_id(uuid) to service_role;

create function private.is_superadmin(_user_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT EXISTS (\r\n    SELECT 1\r\n    FROM public.user_roles\r\n    WHERE user_id = _user_id\r\n      AND role = ''superadmin''\r\n      AND colegio_id IS NULL\r\n  )\r\n';
create function private.has_role(_user_id uuid, _colegio_id uuid, _role public.app_role) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT private.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1\r\n    FROM public.user_roles\r\n    WHERE user_id = _user_id\r\n      AND colegio_id = _colegio_id\r\n      AND role = _role\r\n  )\r\n';
create function private.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT private.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1\r\n    FROM public.user_roles\r\n    WHERE user_id = _user_id\r\n      AND colegio_id = _colegio_id\r\n  )\r\n';
create function private.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT private.is_superadmin(_user_id) OR EXISTS (\r\n    SELECT 1\r\n    FROM public.user_roles\r\n    WHERE user_id = _user_id\r\n      AND colegio_id = _colegio_id\r\n      AND role IN (''admin'',''editor'',''utp'')\r\n  )\r\n';
create function private.tiene_rol_en(p_user uuid, p_colegio uuid, p_roles public.app_role[]) returns boolean language sql stable security definer
  set search_path to '' as $function$
  select p_user is not null and p_colegio is not null and (
         private.is_superadmin(p_user)
      or exists (select 1 from public.user_roles r
                 where r.user_id = p_user and r.colegio_id = p_colegio and r.role = any (p_roles)));
$function$;
create function private.user_colegio_id(_user_id uuid) returns uuid language sql stable security definer
  set search_path to 'public' as E'\r\n  SELECT colegio_id\r\n  FROM public.profiles\r\n  WHERE user_id = _user_id\r\n  LIMIT 1\r\n';
grant execute on all functions in schema private to authenticated;
-- Permisos de private.user_colegio_id como en producción (sin PUBLIC).
revoke all on function private.user_colegio_id(uuid) from public;
grant execute on function private.user_colegio_id(uuid) to authenticated, service_role;

create function public.prevent_profile_colegio_change() returns trigger language plpgsql security definer
  set search_path to 'public' as E'\r\nBEGIN\r\n  IF NEW.colegio_id IS DISTINCT FROM OLD.colegio_id\r\n     AND current_user = ''authenticated'' THEN\r\n    RAISE EXCEPTION ''colegio_id cannot be changed directly''\r\n      USING ERRCODE = ''42501'';\r\n  END IF;\r\n  RETURN NEW;\r\nEND;\r\n';
create trigger prevent_profile_colegio_change_trg before update on public.profiles
  for each row execute function public.prevent_profile_colegio_change();

create function public.fn_generar_codigo_matricula() returns trigger language plpgsql
  as E'\r\nDECLARE\r\n  v_anio TEXT;\r\n  v_random TEXT;\r\n  v_codigo TEXT;\r\n  v_existe BOOLEAN;\r\nBEGIN\r\n  IF NEW.codigo_seguimiento IS NULL OR NEW.codigo_seguimiento = '''' THEN\r\n    SELECT COALESCE(anio::text, to_char(now(), ''YYYY''))\r\n    INTO v_anio\r\n    FROM public.periodos_matricula\r\n    WHERE id = NEW.periodo_id;\r\n\r\n    LOOP\r\n      v_random := upper(substr(md5(random()::text), 1, 4));\r\n      v_codigo := ''MAT-'' || COALESCE(v_anio, ''2026'') || ''-'' || v_random;\r\n      SELECT EXISTS(SELECT 1 FROM public.matriculas WHERE codigo_seguimiento = v_codigo) INTO v_existe;\r\n      EXIT WHEN NOT v_existe;\r\n    END LOOP;\r\n\r\n    NEW.codigo_seguimiento := v_codigo;\r\n  END IF;\r\n  RETURN NEW;\r\nEND;\r\n';
create trigger trg_generar_codigo_matricula before insert on public.matriculas
  for each row execute function public.fn_generar_codigo_matricula();

create function public.fn_auditoria_matriculas() returns trigger language plpgsql security definer
  set search_path to 'public' as E'\r\nDECLARE\r\n  v_desc TEXT;\r\n  v_user UUID;\r\nBEGIN\r\n  v_user := COALESCE(auth.uid(), NEW.revisado_por);\r\n\r\n  IF TG_OP = ''INSERT'' THEN\r\n    v_desc := ''Nueva matrícula ingresada: '' || NEW.estudiante_nombres || '' '' || NEW.estudiante_apellidos || '' ('' || NEW.codigo_seguimiento || '')'';\r\n  ELSIF TG_OP = ''UPDATE'' AND OLD.estado <> NEW.estado THEN\r\n    v_desc := ''Matrícula '' || NEW.codigo_seguimiento || '' ('' || NEW.estudiante_apellidos || '') cambió de estado de ['' || OLD.estado || ''] a ['' || NEW.estado || '']'';\r\n    IF NEW.estado = ''aprobada'' AND NEW.numero_matricula IS NOT NULL THEN\r\n      v_desc := v_desc || '' con N° Matrícula #'' || NEW.numero_matricula;\r\n    END IF;\r\n  ELSE\r\n    RETURN NEW;\r\n  END IF;\r\n\r\n  IF v_user IS NOT NULL AND NEW.colegio_id IS NOT NULL THEN\r\n    INSERT INTO public.change_log (colegio_id, user_id, descripcion, created_at)\r\n    VALUES (NEW.colegio_id, v_user, v_desc, now());\r\n  END IF;\r\n\r\n  RETURN NEW;\r\nEND;\r\n';
create trigger trg_auditoria_matriculas after insert or update on public.matriculas
  for each row execute function public.fn_auditoria_matriculas();

-- normalizar_rut: copiada de 20261201120000_fase1a_esquema.sql (que no se reproduce entera).
create or replace function public.normalizar_rut(p_rut text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v        text := upper(regexp_replace(coalesce(p_rut, ''), '[^0-9kK]', '', 'g'));
  v_cuerpo text;
  v_dv     text;
  v_suma   int := 0;
  v_mult   int := 2;
  v_res    int;
  i        int;
begin
  if length(v) < 7 or length(v) > 9 then return null; end if;
  v_cuerpo := left(v, length(v) - 1);
  v_dv     := right(v, 1);
  if v_cuerpo !~ '^[0-9]+$' then return null; end if;
  if v_cuerpo ~ '^(.)\1+$' or v_cuerpo::bigint < 100000 then return null; end if;
  for i in reverse length(v_cuerpo)..1 loop
    v_suma := v_suma + v_mult * substr(v_cuerpo, i, 1)::int;
    v_mult := case when v_mult = 7 then 2 else v_mult + 1 end;
  end loop;
  v_res := 11 - (v_suma % 11);
  if (case v_res when 11 then '0' when 10 then 'K' else v_res::text end) <> v_dv then
    return null;
  end if;
  return v_cuerpo || v_dv;
end;
$$;

-- aprobar_matricula ORIGINAL (anterior a 050): 050 la renombra a aprobar_matricula_nucleo.
-- Su cuerpo no influye en el estado final (120100 reemplaza la aprobación por matricula_priv.revisar).
create function public.aprobar_matricula(p_matricula_id uuid, p_curso_id uuid, p_revisor_id uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  raise exception 'aprobar_matricula original: no debe invocarse en la réplica';
end $$;
