-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C1-RLS · 05 · ROLLBACK de 04-correccion-has-any-role.sql
-- ⚠ MODIFICA POLÍTICAS RLS. Ejecutar solo para deshacer 04. Si también se va a deshacer 01,
--   ejecutar ESTE primero y después 02. Si 06 está aplicada, ejecutar antes 07 (orden 07 → 05 → 02).
--
-- Qué hace (exactamente lo inverso de 04):
--   1. Devuelve a cada política que usa c1_rls.c1_has_any_role la referencia public.has_any_role.
--   2. Elimina c1_rls.c1_has_any_role.
-- Verifica que todas las políticas queden idénticas a las previas a 04 (huella guardada por 04)
-- y que las 108 políticas c1_* no cambien. Resultado: anotaciones_insert_member vuelve a fallar
-- con «permission denied for function has_any_role», como antes de 04.
-- Una transacción; ante cualquier diferencia PostgreSQL deshace todo. Ejecutar como postgres.
-- ════════════════════════════════════════════════════════════════════════════════════════
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local search_path = pg_catalog, pg_temp;

do $previo$
declare com text;
begin
  if current_user <> 'postgres' then
    raise exception 'C1-RLS 05: ejecutar como postgres. Usuario actual: %', current_user;
  end if;
  if to_regnamespace('c2_rls') is not null or exists (select 1 from pg_policy where polname like 'c2\_%') then
    raise exception 'C1-RLS 05: la migración 06 (c2_rls) está aplicada. Ejecutar primero 07-rollback-docente-anotaciones.sql.';
  end if;
  if to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)') is null then
    raise exception 'C1-RLS 05: no existe c1_rls.c1_has_any_role: 04 no está aplicada';
  end if;
  com := coalesce(obj_description(to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)'), 'pg_proc'), '');
  if com !~ '^c1rls-04 huella=[0-9a-f]{32} politicas=[0-9]+$' then
    raise exception 'C1-RLS 05: no se encontró la huella guardada por 04; no se puede verificar la restauración exacta';
  end if;
  perform set_config('c1rls5.comentario', com, true);
  -- Huella de las 108 políticas c1_* (no deben cambiar)
  perform set_config('c1rls5.c1', coalesce((
    select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                 p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                 coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                          E'\n' order by ns.nspname, c.relname, p.polname))
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
    where p.polname like 'c1\_%'), '∅'), true);
end
$previo$;

-- 1 · Referencias originales
do $referencias$
declare
  r record;
  q text; w text;
  n int := 0;
begin
  for r in
    select distinct p.oid, n.nspname, c.relname, p.polname, p.polqual, p.polwithcheck, p.polrelid
    from pg_policy p
    join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid
                    and d.refclassid = 'pg_proc'::regclass and d.refobjid = to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)')
    order by n.nspname, c.relname, p.polname
  loop
    if r.nspname <> 'public' then
      raise exception 'C1-RLS 05: la política "%" de %.% usa c1_rls.c1_has_any_role y 04 no la creó', r.polname, r.nspname, r.relname;
    end if;
    q := regexp_replace(pg_get_expr(r.polqual, r.polrelid), '\mc1_rls\.c1_has_any_role\(', 'public.has_any_role(', 'g');
    w := regexp_replace(pg_get_expr(r.polwithcheck, r.polrelid), '\mc1_rls\.c1_has_any_role\(', 'public.has_any_role(', 'g');
    if q is not null and w is not null then
      execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.relname, q, w);
    elsif q is not null then
      execute format('alter policy %I on public.%I using (%s)', r.polname, r.relname, q);
    else
      execute format('alter policy %I on public.%I with check (%s)', r.polname, r.relname, w);
    end if;
    n := n + 1;
  end loop;
  raise notice 'C1-RLS 05: referencias restauradas en % políticas', n;
end
$referencias$;

-- 2 · Envoltorio
drop function c1_rls.c1_has_any_role(uuid, uuid);

-- 3 · Verificación
do $verificacion$
declare huella text;
begin
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                           p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                           coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    into huella
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace;
  if 'c1rls-04 huella=' || md5(coalesce(huella, '')) || ' politicas=' || (select count(*) from pg_policy)
     <> current_setting('c1rls5.comentario') then
    raise exception 'C1-RLS 05: las políticas no quedaron idénticas a las previas a 04';
  end if;
  if coalesce((
       select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                    p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                    coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                             E'\n' order by ns.nspname, c.relname, p.polname))
       from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
       where p.polname like 'c1\_%'), '∅') <> current_setting('c1rls5.c1') then
    raise exception 'C1-RLS 05: cambió alguna política c1_*';
  end if;
  if (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls')) <> 10 then
    raise exception 'C1-RLS 05: c1_rls no quedó con las 10 funciones de 01';
  end if;
  raise notice 'C1-RLS 05: correcto';
end
$verificacion$;

commit;
