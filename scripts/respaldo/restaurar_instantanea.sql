-- scripts/respaldo/restaurar_instantanea.sql — devuelve una tabla al contenido de la instantánea.
-- Solo para un error de datos (no esperado). Restaura UNA tabla por ejecución:
--   psql "$DB_URL" -v tabla=alumnos -f scripts/respaldo/restaurar_instantanea.sql
-- Antes de usarlo, ejecutar los rollback si se quiere volver también a la estructura anterior.
-- Las columnas que la migración agregó (si siguen existiendo) toman su valor por defecto.
-- Desactiva los triggers solo dentro de esta transacción (session_replication_role = replica),
-- para no generar auditoría falsa ni disparar la protección; RLS no se toca.
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
select format('delete from public.%1$I; insert into public.%1$I (%2$s) select %2$s from respaldo_matricula_20261210.%1$I;',
              :'tabla',
              (select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
                 from pg_attribute a
                where a.attrelid = format('respaldo_matricula_20261210.%I', :'tabla')::regclass
                  and a.attnum > 0 and not a.attisdropped
                  and a.attname in (select attname from pg_attribute where attrelid = format('public.%I', :'tabla')::regclass
                                      and attnum > 0 and not attisdropped)))
\gexec
select :'tabla' as tabla,
       (xpath('/row/f/text()', query_to_xml(format(
          'select (select count(*) from public.%1$I) || '' filas; respaldo: '' || (select count(*) from respaldo_matricula_20261210.%1$I) as f',
          :'tabla'), false, true, '')))[1]::text as resultado;
commit;
