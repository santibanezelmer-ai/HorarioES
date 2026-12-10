-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C1-RLS · 02 · ROLLBACK COMPLETO de 01-migracion-correctiva.sql
-- ⚠ MODIFICA FUNCIONES Y POLÍTICAS RLS. Ejecutar solo para deshacer la migración 01.
--
-- Qué hace (exactamente lo inverso de 01):
--   1. Elimina las 108 políticas RESTRICTIVE c1_* que creó 01 (ninguna otra).
--   2. Devuelve a cada política modificada su referencia original:
--      private.c1_user_colegio_id → public.user_colegio_id, private.c1_is_superadmin →
--      public.is_superadmin, private.c1_has_role → public.has_role.
--   3. Elimina las 9 funciones private.c1_*. No elimina el esquema private (existía desde 4b).
-- Resultado: las políticas quedan como antes de 01, incluido el fallo «permission denied for
-- function …» para authenticated en las que usan esas tres funciones, y la cuenta viewer
-- familiar recupera el acceso amplio que tenía. No cambia datos, cuentas ni roles.
--
-- Una transacción; verifica al final y, ante cualquier diferencia, PostgreSQL deshace todo.
-- Ejecutar completo en el SQL Editor como postgres, de una sola vez.
-- ════════════════════════════════════════════════════════════════════════════════════════
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local search_path = pg_catalog, pg_temp;

do $previo$
begin
  if current_user <> 'postgres' then
    raise exception 'C1-RLS rollback: ejecutar como postgres. Usuario actual: %', current_user;
  end if;
  if (select count(*) from pg_policy where polname like 'c1\_%') <> 108 then
    raise exception 'C1-RLS rollback: se esperaban 108 políticas c1_* y hay %. Revisar antes de revertir.',
      (select count(*) from pg_policy where polname like 'c1\_%');
  end if;
  if exists (select 1 from pg_policy where polname like 'c1\_%' and polpermissive) then
    raise exception 'C1-RLS rollback: hay una política c1_* PERMISSIVE que 01 no crea. Revisar.';
  end if;
  if (select count(*) from pg_proc where pronamespace = to_regnamespace('private') and proname like 'c1\_%') <> 9 then
    raise exception 'C1-RLS rollback: se esperaban 9 funciones private.c1_*';
  end if;
  perform set_config('c1rls.n_politicas', (select count(*) from pg_policy)::text, true);
  -- Huella del estado previo a 01, guardada por 01 en el comentario de private.c1_user_colegio_id
  perform set_config('c1rls.comentario',
    coalesce(obj_description(to_regprocedure('private.c1_user_colegio_id(uuid)'), 'pg_proc'), ''), true);
  if current_setting('c1rls.comentario') !~ '^c1rls huella=[0-9a-f]{32} politicas=[0-9]+ esquema_creado=(true|false)$' then
    raise exception 'C1-RLS rollback: no se encontró la huella guardada por 01; no se puede verificar la restauración exacta';
  end if;
end
$previo$;

-- 1 · Políticas c1_* creadas por 01
do $quitar$
declare r record;
begin
  for r in
    select n.nspname, c.relname, p.polname
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where p.polname like 'c1\_%' and n.nspname = 'public'
    order by c.relname, p.polname
  loop
    execute format('drop policy %I on public.%I', r.polname, r.relname);
  end loop;
end
$quitar$;

-- 2 · Referencias originales en las políticas que 01 modificó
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
    join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid and d.refclassid = 'pg_proc'::regclass
    join pg_proc f on f.oid = d.refobjid and f.pronamespace = 'private'::regnamespace
                  and f.proname in ('c1_user_colegio_id', 'c1_is_superadmin', 'c1_has_role')
    order by c.relname, p.polname
  loop
    q := pg_get_expr(r.polqual, r.polrelid);
    w := pg_get_expr(r.polwithcheck, r.polrelid);
    q := regexp_replace(regexp_replace(regexp_replace(q,
           '\mprivate\.c1_user_colegio_id\(', 'public.user_colegio_id(', 'g'),
           '\mprivate\.c1_is_superadmin\(', 'public.is_superadmin(', 'g'),
           '\mprivate\.c1_has_role\(', 'public.has_role(', 'g');
    w := regexp_replace(regexp_replace(regexp_replace(w,
           '\mprivate\.c1_user_colegio_id\(', 'public.user_colegio_id(', 'g'),
           '\mprivate\.c1_is_superadmin\(', 'public.is_superadmin(', 'g'),
           '\mprivate\.c1_has_role\(', 'public.has_role(', 'g');
    if q is not null and w is not null then
      execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.relname, q, w);
    elsif q is not null then
      execute format('alter policy %I on public.%I using (%s)', r.polname, r.relname, q);
    else
      execute format('alter policy %I on public.%I with check (%s)', r.polname, r.relname, w);
    end if;
    n := n + 1;
  end loop;
  raise notice 'C1-RLS rollback: referencias restauradas en % políticas', n;
end
$referencias$;

-- 3 · Funciones private.c1_* (ya sin dependencias)
drop function private.c1_colegio_de_matricula(uuid);
drop function private.c1_mis_matriculas();
drop function private.c1_mis_alumnos();
drop function private.c1_colegios_viewer_familiar();
drop function private.c1_colegios_solo_viewer();
drop function private.c1_mi_correo();
drop function private.c1_has_role(uuid, uuid, public.app_role);
drop function private.c1_is_superadmin(uuid);
drop function private.c1_user_colegio_id(uuid);

-- 3b · Esquema private: solo si lo creó 01 (en producción ya existía desde 4b) y quedó vacío
do $esquema$
begin
  if current_setting('c1rls.comentario') like '%esquema_creado=true'
     and not exists (select 1 from pg_class where relnamespace = 'private'::regnamespace)
     and not exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace) then
    execute 'drop schema private';
  end if;
end
$esquema$;

-- 4 · Verificación
do $verificacion$
declare huella text;
begin
  -- Restauración exacta: misma huella que antes de 01 (mismo formato y search_path)
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                           p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                           coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    into huella
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace;
  if 'c1rls huella=' || md5(coalesce(huella, '')) || ' politicas=' || (select count(*) from pg_policy)
     <> regexp_replace(current_setting('c1rls.comentario'), ' esquema_creado=(true|false)$', '') then
    raise exception 'C1-RLS rollback: las políticas no quedaron idénticas a las previas a 01';
  end if;
  if exists (select 1 from pg_policy where polname like 'c1\_%') then
    raise exception 'C1-RLS rollback: quedan políticas c1_*';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace and proname like 'c1\_%') then
    raise exception 'C1-RLS rollback: quedan funciones private.c1_*';
  end if;
  if exists (select 1 from pg_policy p where pg_get_expr(p.polqual, p.polrelid) ~ 'private\.c1_'
                                          or pg_get_expr(p.polwithcheck, p.polrelid) ~ 'private\.c1_') then
    raise exception 'C1-RLS rollback: alguna política sigue mencionando private.c1_*';
  end if;
  if (select count(*) from pg_policy) <> current_setting('c1rls.n_politicas')::int - 108 then
    raise exception 'C1-RLS rollback: el total de políticas no cuadra';
  end if;
  raise notice 'C1-RLS rollback: correcto';
end
$verificacion$;

commit;
