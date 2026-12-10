-- scripts/respaldo/instantanea_interna.sql — copia, dentro de la misma base, de las tablas que la
-- publicación de Matrícula puede tocar. Complementa (no reemplaza) el respaldo lógico externo:
-- protege ante un error de datos, no ante la pérdida del proyecto.
--
-- Crea el esquema respaldo_matricula_20261210 sin acceso para anon ni authenticated (no queda
-- expuesto por la API) y copia las tablas. Al final compara filas y md5 de cada copia con su
-- original: todas las filas deben decir «idéntica».
\set ON_ERROR_STOP on
begin;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'respaldo_matricula_20261210') then
    raise exception 'La instantánea ya existe: revisar antes de sobrescribirla';
  end if;
end $$;
create schema respaldo_matricula_20261210;
revoke all on schema respaldo_matricula_20261210 from public, anon, authenticated;
create table respaldo_matricula_20261210.matriculas as table public.matriculas;
create table respaldo_matricula_20261210.alumnos as table public.alumnos;
create table respaldo_matricula_20261210.change_log as table public.change_log;
create table respaldo_matricula_20261210.user_roles as table public.user_roles;
create table respaldo_matricula_20261210.portal_matricula_control as table public.portal_matricula_control;
create table respaldo_matricula_20261210.politicas as
  select * from pg_policies where schemaname = 'public' and tablename in ('matriculas', 'alumnos');
create table respaldo_matricula_20261210.funciones as
  select p.oid::regprocedure::text as firma, pg_get_functiondef(p.oid) as definicion, p.proacl::text as permisos
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%matricula%';
revoke all on all tables in schema respaldo_matricula_20261210 from public, anon, authenticated;
commit;

select t as tabla,
       (xpath('/row/f/text()', query_to_xml(format(
          'select case when (select count(*) || md5(coalesce(string_agg(x::text, E''\n'' order by x::text), '''')) from public.%1$I x)
                          = (select count(*) || md5(coalesce(string_agg(y::text, E''\n'' order by y::text), '''')) from respaldo_matricula_20261210.%1$I y)
                       then ''idéntica'' else ''DISTINTA'' end as f', t), false, true, '')))[1]::text as copia
  from unnest(array['matriculas', 'alumnos', 'change_log', 'user_roles', 'portal_matricula_control']) t;
