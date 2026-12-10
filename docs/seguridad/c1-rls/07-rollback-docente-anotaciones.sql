-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C2 · 07 · ROLLBACK de 06-docente-anotaciones.sql
-- ⚠ ELIMINA POLÍTICAS RLS Y FUNCIONES. Ejecutar solo para deshacer 06. Si también se van a
--   deshacer 04 y 01, ejecutar ESTE primero, después 05 y por último 02.
--
-- Antes de cambiar nada comprueba la integridad: las 7 políticas c2_* deben coincidir
-- exactamente con la huella que guardó 06 al crearlas, c2_rls debe contener solo sus 7
-- funciones y nada fuera de esas 7 políticas puede depender de ellas. Si algo difiere, se
-- detiene sin realizar ningún cambio.
--
-- Qué hace (exactamente lo inverso de 06):
--   1. Elimina las 4 políticas RESTRICTIVE c2_* de public.anotaciones y las 3 de lectura por
--      reemplazo (c2_reemplazo_alumnos, c2_reemplazo_cursos, c2_reemplazo_horario).
--   2. Elimina las 7 funciones c2_rls.* y el esquema c2_rls.
-- Verifica que todas las políticas queden idénticas a las previas a 06 (huella guardada por 06)
-- y que las 108 c1_* no cambien. Resultado: el docente vuelve a ver y registrar anotaciones de
-- todo su colegio activo y a poder modificar las que registró, y el reemplazante deja de ver
-- los alumnos, cursos y bloques del titular, como antes de 06.
-- Una transacción; ante cualquier diferencia PostgreSQL deshace todo. Ejecutar como postgres.
-- ════════════════════════════════════════════════════════════════════════════════════════
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local search_path = pg_catalog, pg_temp;

do $previo$
declare
  com text;
  r record;
begin
  if current_user <> 'postgres' then
    raise exception 'C2 07: ejecutar como postgres. Usuario actual: %', current_user;
  end if;
  if to_regnamespace('c2_rls') is null then
    raise exception 'C2 07: no existe el esquema c2_rls: 06 no está aplicada';
  end if;
  if (select count(*) from pg_proc where pronamespace = to_regnamespace('c2_rls')) <> 7
     or to_regprocedure('c2_rls.c2_colegios_docente_solo()') is null
     or to_regprocedure('c2_rls.c2_asignaturas_reemplazo(jsonb)') is null
     or to_regprocedure('c2_rls.c2_slots_reemplazo()') is null
     or to_regprocedure('c2_rls.c2_cursos_reemplazo()') is null
     or to_regprocedure('c2_rls.c2_mis_cursos_docente()') is null
     or to_regprocedure('c2_rls.c2_mis_alumnos_docente()') is null
     or to_regprocedure('c2_rls.c2_alumnos_reemplazo()') is null then
    raise exception 'C2 07: c2_rls no contiene exactamente las 7 funciones de 06. Revisar antes de revertir.';
  end if;
  if exists (select 1 from pg_class where relnamespace = to_regnamespace('c2_rls'))
     or exists (select 1 from pg_type where typnamespace = to_regnamespace('c2_rls')) then
    raise exception 'C2 07: c2_rls contiene objetos que 06 no crea. Revisar antes de revertir.';
  end if;
  com := coalesce(obj_description(to_regprocedure('c2_rls.c2_colegios_docente_solo()'), 'pg_proc'), '');
  if com !~ '^c2rls huella=[0-9a-f]{32} politicas=[0-9]+ c2=[0-9a-f]{32}$' then
    raise exception 'C2 07: no se encontró la huella guardada por 06; no se puede verificar la restauración exacta';
  end if;
  -- Integridad de las 7 políticas c2_* (tabla incluida en la huella)
  if (select count(*) from pg_policy where polname like 'c2\_%') <> 7
     or 'c2=' || coalesce((
          select md5(string_agg(format('%s|%s|%s|%s|%s|%s|%s', p.polrelid::regclass, p.polname, p.polcmd, p.polpermissive,
                                       p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                       coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                                E'\n' order by p.polrelid::regclass::text, p.polname))
          from pg_policy p where p.polname like 'c2\_%'), '∅')
        <> substring(com from 'c2=[0-9a-f]{32}$') then
    raise exception 'C2 07: las políticas c2_* no coinciden con las que creó 06 (modificadas, eliminadas o agregadas)';
  end if;
  -- Ninguna otra política depende de las funciones c2_rls
  for r in select distinct p.polname, n.nspname, c.relname
           from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
           join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
           join pg_proc f on d.refclassid = 'pg_proc'::regclass and d.refobjid = f.oid and f.pronamespace = to_regnamespace('c2_rls')
           where p.polname not like 'c2\_%' loop
    raise exception 'C2 07: la política "%" de %.% usa c2_rls y 06 no la creó', r.polname, r.nspname, r.relname;
  end loop;
  perform set_config('c2r.comentario', com, true);
  perform set_config('c2r.c1', coalesce((
    select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                 p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                 coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                          E'\n' order by ns.nspname, c.relname, p.polname))
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
    where p.polname like 'c1\_%'), '∅'), true);
end
$previo$;

-- 1 · Políticas (4 RESTRICTIVE en anotaciones + 3 de lectura por reemplazo)
drop policy c2_docente_lectura on public.anotaciones;
drop policy c2_docente_alta on public.anotaciones;
drop policy c2_docente_sin_modificacion on public.anotaciones;
drop policy c2_docente_sin_borrado on public.anotaciones;
drop policy c2_reemplazo_alumnos on public.alumnos;
drop policy c2_reemplazo_cursos on public.cursos;
drop policy c2_reemplazo_horario on public.schedule_slots;

-- 2 · Funciones y esquema (restrict: falla si quedara cualquier otro objeto)
drop function c2_rls.c2_alumnos_reemplazo();
drop function c2_rls.c2_mis_alumnos_docente();
drop function c2_rls.c2_mis_cursos_docente();
drop function c2_rls.c2_cursos_reemplazo();
drop function c2_rls.c2_slots_reemplazo();
drop function c2_rls.c2_asignaturas_reemplazo(jsonb);
drop function c2_rls.c2_colegios_docente_solo();
drop schema c2_rls restrict;

-- 3 · Verificación
do $verificacion$
declare huella text;
begin
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                           p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                           coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    into huella
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace;
  if 'c2rls huella=' || md5(coalesce(huella, '')) || ' politicas=' || (select count(*) from pg_policy)
     <> regexp_replace(current_setting('c2r.comentario'), ' c2=[0-9a-f]{32}$', '') then
    raise exception 'C2 07: las políticas no quedaron idénticas a las previas a 06';
  end if;
  if coalesce((
       select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                    p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                    coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                             E'\n' order by ns.nspname, c.relname, p.polname))
       from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
       where p.polname like 'c1\_%'), '∅') <> current_setting('c2r.c1') then
    raise exception 'C2 07: cambió alguna política c1_*';
  end if;
  if to_regnamespace('c2_rls') is not null
     or (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls')) <> 11 then
    raise exception 'C2 07: c2_rls sigue existiendo o c1_rls no conserva sus 11 funciones';
  end if;
  raise notice 'C2 07: correcto';
end
$verificacion$;

commit;
