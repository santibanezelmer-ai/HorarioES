-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C1-RLS · 04 · CORRECCIÓN ACOTADA: public.has_any_role sin EXECUTE
-- ⚠ MODIFICA UNA FUNCIÓN Y LA REFERENCIA EN POLÍTICAS RLS. NO EJECUTAR SIN AUTORIZACIÓN EXPRESA.
--   Requiere 01 aplicada e intacta. Reversión: 05-rollback-has-any-role.sql (antes que 02).
--
-- Problema (confirmado en la validación posterior a 01)
--   La política public.anotaciones.anotaciones_insert_member usa public.has_any_role, y
--   authenticated no tiene EXECUTE sobre esa función. PostgreSQL combina todas las políticas de
--   INSERT de la tabla, así que TODA alta de anotaciones de un usuario autenticado falla con
--   «permission denied for function has_any_role», aunque otra política la permita. La pantalla
--   Inspectoría › Convivencia da de alta anotaciones desde el navegador, por lo que hoy no puede
--   registrar anotaciones. La lectura no se ve afectada (esa política es solo de INSERT).
--
-- Corrección (mismo patrón que 01)
--   · NO se concede EXECUTE sobre public.has_any_role: por /rpc revelaría si cualquier cuenta
--     pertenece a cualquier colegio. La función original no se modifica.
--   · Se crea c1_rls.c1_has_any_role (SECURITY DEFINER, search_path vacío, solo delega con los
--     mismos argumentos en el mismo orden) en el esquema c1_rls, que no tiene USAGE para nadie
--     salvo postgres: las políticas pueden usarla, nadie puede llamarla por nombre ni por /rpc.
--   · Cada política de public que usa public.has_any_role pasa a usar el envoltorio. La condición
--     no cambia; se verifica comparando la huella de todas las políticas.
--   · authenticated recibe EXECUTE sobre el envoltorio; anon, exactamente el que tenga hoy sobre
--     la original.
--
-- Efecto esperado
--   · Personal con rol en el colegio de la fila: vuelve a poder dar de alta anotaciones.
--   · Otro colegio: has_any_role exige rol en el colegio de la fila (aislamiento intacto).
--   · Viewer (familia o personal): la política RESTRICTIVE c1_viewer_sin_alta de 01 sigue
--     impidiendo el alta en el colegio donde solo es viewer.
--
-- Qué NO hace: no toca las 108 políticas c1_* (lo verifica con la huella de 01), ni private, ni
--   las cuatro funciones de 01, ni las políticas de realtime/storage, ni datos, cuentas o roles.
-- Una transacción; ante cualquier diferencia PostgreSQL deshace todo. Ejecutar completo como
-- postgres en el SQL Editor, de una sola vez.
-- ════════════════════════════════════════════════════════════════════════════════════════
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local search_path = pg_catalog, pg_temp;

-- ── 0 · Comprobaciones previas ───────────────────────────────────────────────────────────
do $previo$
declare
  com text;
  r record;
begin
  if current_user <> 'postgres' then
    raise exception 'C1-RLS 04: ejecutar como postgres. Usuario actual: %', current_user;
  end if;

  -- 01 aplicada e intacta: c1_rls con sus 10 funciones, 108 políticas c1_* idénticas a su huella
  if to_regnamespace('c1_rls') is null
     or (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls')) <> 10 then
    raise exception 'C1-RLS 04: 01 no está aplicada, o c1_rls no tiene exactamente sus 10 funciones (¿04 ya aplicada?)';
  end if;
  com := coalesce(obj_description(to_regprocedure('c1_rls.c1_user_colegio_id(uuid)'), 'pg_proc'), '');
  if com !~ '^c1rls huella=[0-9a-f]{32} politicas=[0-9]+ c1=[0-9a-f]{32}$' then
    raise exception 'C1-RLS 04: no se encontró la huella de integridad de 01';
  end if;
  if (select count(*) from pg_policy where polname like 'c1\_%') <> 108
     or 'c1=' || coalesce((
          select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                       p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                       coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                                E'\n' order by ns.nspname, c.relname, p.polname))
          from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
          where p.polname like 'c1\_%'), '∅') <> substring(com from 'c1=[0-9a-f]{32}$') then
    raise exception 'C1-RLS 04: las 108 políticas c1_* no coinciden con las que creó 01';
  end if;
  perform set_config('c1rls4.c1', substring(com from 'c1=[0-9a-f]{32}$'), true);

  -- La función: existe con esa firma, devuelve boolean, no es VOLATILE, postgres puede ejecutarla
  if to_regprocedure('public.has_any_role(uuid,uuid)') is null then
    raise exception 'C1-RLS 04: no existe public.has_any_role(uuid,uuid)';
  end if;
  if (select prorettype::regtype::text from pg_proc where oid = to_regprocedure('public.has_any_role(uuid,uuid)')) <> 'boolean'
     or (select provolatile from pg_proc where oid = to_regprocedure('public.has_any_role(uuid,uuid)')) = 'v' then
    raise exception 'C1-RLS 04: public.has_any_role no devuelve boolean o es VOLATILE';
  end if;
  if not has_function_privilege('postgres', to_regprocedure('public.has_any_role(uuid,uuid)'), 'EXECUTE') then
    raise exception 'C1-RLS 04: postgres no puede ejecutar public.has_any_role';
  end if;
  if not (select prosecdef from pg_proc where oid = to_regprocedure('public.has_any_role(uuid,uuid)')) then
    raise notice 'C1-RLS 04: aviso: public.has_any_role es SECURITY INVOKER; el envoltorio la ejecuta como postgres';
  end if;
  -- Solo se aplica si de verdad falta EXECUTE (si no, no hay nada que corregir)
  if has_function_privilege('authenticated', to_regprocedure('public.has_any_role(uuid,uuid)'), 'EXECUTE') then
    raise exception 'C1-RLS 04: authenticated ya tiene EXECUTE sobre public.has_any_role: no hace falta esta corrección';
  end if;
  if not exists (select 1 from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
                 join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
                 where d.refclassid = 'pg_proc'::regclass and d.refobjid = to_regprocedure('public.has_any_role(uuid,uuid)')) then
    raise exception 'C1-RLS 04: ninguna política de public usa public.has_any_role: no hace falta esta corrección';
  end if;
  for r in select p.polname, c.relname from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
           join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
           where d.refclassid = 'pg_proc'::regclass and d.refobjid = to_regprocedure('public.has_any_role(uuid,uuid)')
           order by 2, 1 loop
    raise notice 'C1-RLS 04: se corregirá "%" de public.%', r.polname, r.relname;
  end loop;

  -- Huella de TODAS las políticas antes de 04 (mismo formato que 01)
  perform set_config('c1rls4.huella', coalesce((
    select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                             p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                             coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace), ''), true);
  perform set_config('c1rls4.n_politicas', (select count(*) from pg_policy)::text, true);
end
$previo$;

-- ── 1 · Envoltorio (solo delega; mismo resultado) ──────────────────────────────────────────
create function c1_rls.c1_has_any_role(_a uuid, _b uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$ select public.has_any_role(_a, _b) $$;
revoke all on function c1_rls.c1_has_any_role(uuid, uuid) from public, anon;
grant execute on function c1_rls.c1_has_any_role(uuid, uuid) to authenticated;
do $anon$
begin
  if has_function_privilege('anon', to_regprocedure('public.has_any_role(uuid,uuid)'), 'EXECUTE') then
    execute 'grant execute on function c1_rls.c1_has_any_role(uuid, uuid) to anon';
    raise notice 'C1-RLS 04: anon ya tenía EXECUTE sobre public.has_any_role; se replica en el envoltorio';
  end if;
  -- Huella previa guardada para que 05 confirme la restauración exacta
  execute format('comment on function c1_rls.c1_has_any_role(uuid, uuid) is %L',
    format('c1rls-04 huella=%s politicas=%s', md5(current_setting('c1rls4.huella')), current_setting('c1rls4.n_politicas')));
end
$anon$;

-- ── 2 · Políticas de public: public.has_any_role → c1_rls.c1_has_any_role ──────────────────
do $referencias$
declare
  r record;
  q text; w text;
  n int := 0;
begin
  for r in
    select distinct p.oid, c.relname, p.polname, p.polqual, p.polwithcheck, p.polrelid
    from pg_policy p
    join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
    join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid
                    and d.refclassid = 'pg_proc'::regclass and d.refobjid = to_regprocedure('public.has_any_role(uuid,uuid)')
    order by c.relname, p.polname
  loop
    q := regexp_replace(pg_get_expr(r.polqual, r.polrelid), '\mpublic\.has_any_role\(', 'c1_rls.c1_has_any_role(', 'g');
    w := regexp_replace(pg_get_expr(r.polwithcheck, r.polrelid), '\mpublic\.has_any_role\(', 'c1_rls.c1_has_any_role(', 'g');
    if q is not null and w is not null then
      execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.relname, q, w);
    elsif q is not null then
      execute format('alter policy %I on public.%I using (%s)', r.polname, r.relname, q);
    else
      execute format('alter policy %I on public.%I with check (%s)', r.polname, r.relname, w);
    end if;
    n := n + 1;
  end loop;
  perform set_config('c1rls4.n', n::text, true);
end
$referencias$;

-- ── 3 · Verificación final (cualquier diferencia deshace todo) ───────────────────────────
do $verificacion$
declare
  huella text;
begin
  -- a) Ninguna política de public depende ya de public.has_any_role
  if exists (select 1 from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
             join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
             where d.refclassid = 'pg_proc'::regclass and d.refobjid = to_regprocedure('public.has_any_role(uuid,uuid)')) then
    raise exception 'C1-RLS 04: alguna política de public sigue usando public.has_any_role';
  end if;
  -- b) Todas las políticas idénticas a las previas salvo la referencia (mismo total)
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
           coalesce(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\mc1_rls\.c1_has_any_role\(', 'public.has_any_role(', 'g'), '∅'),
           coalesce(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\mc1_rls\.c1_has_any_role\(', 'public.has_any_role(', 'g'), '∅')),
           E'\n' order by n.nspname, c.relname, p.polname)
    into huella
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace;
  if coalesce(huella, '') <> current_setting('c1rls4.huella')
     or (select count(*) from pg_policy) <> current_setting('c1rls4.n_politicas')::int then
    raise exception 'C1-RLS 04: las políticas cambiaron más allá de la referencia a has_any_role';
  end if;
  -- c) Las 108 políticas c1_* siguen idénticas a la huella de 01
  if 'c1=' || (select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                            p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                            coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                                     E'\n' order by ns.nspname, c.relname, p.polname))
               from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
               where p.polname like 'c1\_%') <> current_setting('c1rls4.c1') then
    raise exception 'C1-RLS 04: cambió alguna de las 108 políticas c1_*';
  end if;
  -- d) Envoltorio: SECURITY DEFINER, search_path fijo, authenticated sí, PUBLIC no, anon igual que la original
  if not exists (select 1 from pg_proc f where f.oid = to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)')
                   and f.prosecdef and exists (select 1 from unnest(f.proconfig) cfg where cfg like 'search_path=%'))
     or not has_function_privilege('authenticated', to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)'), 'EXECUTE')
     or exists (select 1 from pg_proc f cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
                where f.oid = to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)') and a.grantee = 0)
     or has_function_privilege('anon', to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)'), 'EXECUTE')
        <> has_function_privilege('anon', to_regprocedure('public.has_any_role(uuid,uuid)'), 'EXECUTE') then
    raise exception 'C1-RLS 04: permisos o definición inesperados en c1_rls.c1_has_any_role';
  end if;
  -- e) La original no cambió de permisos y c1_rls sigue sin USAGE para anon/authenticated
  if has_function_privilege('authenticated', to_regprocedure('public.has_any_role(uuid,uuid)'), 'EXECUTE')
     or has_schema_privilege('anon', 'c1_rls', 'USAGE') or has_schema_privilege('authenticated', 'c1_rls', 'USAGE') then
    raise exception 'C1-RLS 04: permisos inesperados en public.has_any_role o en el esquema c1_rls';
  end if;
  perform c1_rls.c1_has_any_role('00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid);

  raise notice 'C1-RLS 04: correcto. Políticas corregidas: %.', current_setting('c1rls4.n');
end
$verificacion$;

commit;
