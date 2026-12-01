-- pruebas/sql/entorno-alertas.sql
-- Entorno MÍNIMO y LOCAL para probar public.resumen_alertas_convivencia en un PostgreSQL efímero.
-- NO es una migración ni debe ejecutarse en Supabase: emula solo lo indispensable (roles anon y
-- authenticated, auth.uid(), tablas con RLS por colegio). Los datos son ficticios.
\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

create schema if not exists auth;
-- Como en Supabase: el usuario sale del JWT de la solicitud
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create type public.asistencia_estado as enum ('presente', 'ausente', 'atrasado', 'justificado');

create table public.profiles (user_id uuid primary key, colegio_id uuid);
create table public.asistencias (
  id bigserial primary key, colegio_id uuid not null, alumno_id uuid not null, curso_id uuid,
  fecha date not null, estado public.asistencia_estado not null
);
create table public.atrasos (id bigserial primary key, colegio_id uuid not null, alumno_id uuid not null, fecha date not null);
create table public.retiros (id bigserial primary key, colegio_id uuid not null, alumno_id uuid not null, fecha date not null);

-- Colegio del usuario (equivalente a la ayuda user_colegio_id del proyecto)
create or replace function public.user_colegio_id(_user_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.colegio_id from public.profiles p where p.user_id = _user_id
$$;
grant execute on function public.user_colegio_id(uuid) to authenticated;

-- RLS por colegio (lectura) en las tres tablas
alter table public.asistencias enable row level security;
alter table public.atrasos     enable row level security;
alter table public.retiros     enable row level security;
create policy asis_mismo_colegio on public.asistencias for select to authenticated using (colegio_id = public.user_colegio_id(auth.uid()));
create policy atr_mismo_colegio  on public.atrasos     for select to authenticated using (colegio_id = public.user_colegio_id(auth.uid()));
create policy ret_mismo_colegio  on public.retiros     for select to authenticated using (colegio_id = public.user_colegio_id(auth.uid()));
grant usage on schema public to anon, authenticated;
grant select on public.asistencias, public.atrasos, public.retiros to authenticated;

-- Como en Supabase: las funciones nuevas de public otorgan EXECUTE a anon y authenticated por defecto.
-- Así la prueba comprueba que la migración retira el permiso a anon.
alter default privileges in schema public grant execute on functions to anon, authenticated;
