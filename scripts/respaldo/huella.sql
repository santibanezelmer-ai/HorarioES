-- Huella de la base: filas y md5 por tabla del esquema public, más la huella de su estructura
-- (funciones, políticas, triggers y permisos). Es UNA consulta SELECT: no escribe nada, ni siquiera
-- tablas temporales. No muestra datos personales: devuelve conteos y hashes.
--
-- Se ejecuta igual en producción y en la copia restaurada. Si todas las líneas coinciden, el
-- respaldo contiene exactamente los mismos datos y la misma estructura.
--   psql "$DB_URL" -X -A -t -v ON_ERROR_STOP=1 -f scripts/respaldo/huella.sql > huella.txt
-- (las tablas renombradas *_rollback se excluyen para poder comparar después de un rollback)
\set ON_ERROR_STOP on
set timezone = 'UTC';
set extra_float_digits = 3;
set datestyle = 'ISO, YMD';
set intervalstyle = 'postgres';
select linea from (
  select 'public.' || c.relname || '|' ||
         (xpath('/row/f/text()', query_to_xml(format(
            'select count(*) || ''|'' || coalesce(md5(string_agg(t::text, E''\n'' order by t::text)), ''-'') as f from public.%I t',
            c.relname), false, true, '')))[1]::text as linea
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname not like '%\_rollback'
  union all
  select 'estructura.funciones|' || count(*) || '|' || md5(string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc) || coalesce(p.proacl::text, ''), ',' order by p.proname, pg_get_function_identity_arguments(p.oid)))
    from pg_proc p where p.pronamespace = 'public'::regnamespace
  union all
  select 'estructura.politicas|' || count(*) || '|' || md5(string_agg(tablename || policyname || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text, ',' order by tablename, policyname))
    from pg_policies where schemaname = 'public'
  union all
  select 'estructura.triggers|' || count(*) || '|' || md5(string_agg(tgrelid::regclass::text || tgname || tgenabled::text, ',' order by tgrelid::regclass::text, tgname))
    from pg_trigger where not tgisinternal and tgrelid::regclass::text not like '%.%'
  union all
  select 'estructura.permisos_tablas|' || count(*) || '|' || md5(string_agg(c.relname || coalesce(c.relacl::text, '') || c.relrowsecurity::text, ',' order by c.relname))
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p')
      and c.relname not like '%\_rollback'
) h order by linea;
