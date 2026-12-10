-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C2 · 06 · ANOTACIONES ACOTADAS A LOS CURSOS DEL DOCENTE
-- ⚠ CREA UN ESQUEMA, TRES FUNCIONES Y CUATRO POLÍTICAS RLS. NO EJECUTAR SIN AUTORIZACIÓN EXPRESA.
--   Requiere 01 y 04 aplicadas e intactas. Reversión: 07-rollback-docente-anotaciones.sql
--   (orden completo de reversión: 07 → 05 → 02).
--
-- Decisiones aprobadas
--   A. Roles de gestión: admin, direccion, inspectoria, utp, editor. Una cuenta es «solo
--      docente» en un colegio cuando tiene allí el rol docente y ninguno de esos cinco, y no es
--      superadmin (public.is_superadmin). viewer no exime: docente+viewer queda acotado como
--      docente y, además, c1_viewer_sin_alta sigue impidiendo su alta.
--   B. Lectura: anotaciones de los alumnos que pertenecen HOY a sus cursos (alumnos.curso_id),
--      con todo su historial, aunque la anotación se registrara en otro curso o año.
--   C. Cursos asignados: profesor jefe (cursos.prof_jefe_id) y bloques de horario como titular
--      (schedule_slots.docente_id) o asistente (schedule_slots.asistente_id).
--   D. Reemplazos: mientras el reemplazo está vigente (fecha de Chile entre fecha_inicio y
--      fecha_fin), el reemplazante recibe los cursos del titular (horario y jefatura).
--   E. Solo docente: puede consultar (B) y registrar anotaciones de sus alumnos, con curso_id
--      nulo o de uno de sus cursos y registrado_por = su cuenta; no puede modificar ni eliminar.
--   F. Gestión, superadmin, familia y viewer: sin cambios (C1 sigue igual).
--
-- Cómo
--   · Esquema nuevo c2_rls, sin USAGE para nadie salvo postgres: las políticas pueden usar sus
--     funciones; nadie puede llamarlas por nombre ni por /rpc.
--   · Tres funciones SECURITY DEFINER, STABLE, search_path vacío, sin argumentos (se evalúan
--     una vez por consulta), solo sobre auth.uid():
--       c2_colegios_docente_solo() · c2_mis_cursos_docente() · c2_mis_alumnos_docente()
--   · Cuatro políticas RESTRICTIVE en public.anotaciones para authenticated. RESTRICTIVE se
--     combina con AND: solo pueden QUITAR acceso, nunca darlo. Fuera de los colegios donde la
--     cuenta es solo docente, las cuatro son verdaderas y no cambian nada.
--
-- Qué NO hace: no modifica ninguna política existente (lo verifica con la huella de todas), no
--   toca las 108 c1_* ni las funciones c1_rls, private o public, ni datos, cuentas o roles.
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
  falta text;
begin
  if current_user <> 'postgres' then
    raise exception 'C2 06: ejecutar como postgres. Usuario actual: %', current_user;
  end if;

  -- 01 aplicada e intacta (10 funciones + 04 = 11) y 04 aplicada
  if to_regnamespace('c1_rls') is null then
    raise exception 'C2 06: 01 no está aplicada (no existe el esquema c1_rls)';
  end if;
  if to_regprocedure('c1_rls.c1_has_any_role(uuid,uuid)') is null
     or (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls')) <> 11 then
    raise exception 'C2 06: 04 no está aplicada, o c1_rls no tiene exactamente sus 11 funciones (10 de 01 + 1 de 04)';
  end if;
  com := coalesce(obj_description(to_regprocedure('c1_rls.c1_user_colegio_id(uuid)'), 'pg_proc'), '');
  if com !~ '^c1rls huella=[0-9a-f]{32} politicas=[0-9]+ c1=[0-9a-f]{32}$' then
    raise exception 'C2 06: no se encontró la huella de integridad de 01';
  end if;
  if (select count(*) from pg_policy where polname like 'c1\_%') <> 108
     or 'c1=' || coalesce((
          select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                       p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                       coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                                E'\n' order by ns.nspname, c.relname, p.polname))
          from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
          where p.polname like 'c1\_%'), '∅') <> substring(com from 'c1=[0-9a-f]{32}$') then
    raise exception 'C2 06: las 108 políticas c1_* no coinciden con las que creó 01';
  end if;
  perform set_config('c2.c1', substring(com from 'c1=[0-9a-f]{32}$'), true);

  -- 06 no aplicada antes
  if to_regnamespace('c2_rls') is not null then
    raise exception 'C2 06: ya existe el esquema c2_rls (¿06 ya aplicada?)';
  end if;
  if exists (select 1 from pg_policy where polname like 'c2\_%') then
    raise exception 'C2 06: ya existen políticas c2_* (¿06 ya aplicada?)';
  end if;

  -- Modelo de datos: tablas y columnas uuid/date que usan las funciones
  select string_agg(t || '.' || c, ', ') into falta
  from (values ('anotaciones','colegio_id','uuid'), ('anotaciones','alumno_id','uuid'), ('anotaciones','curso_id','uuid'),
               ('anotaciones','registrado_por','uuid'), ('docentes','id','uuid'), ('docentes','user_id','uuid'),
               ('docentes','colegio_id','uuid'), ('user_roles','user_id','uuid'), ('user_roles','colegio_id','uuid'),
               ('schedule_slots','colegio_id','uuid'), ('schedule_slots','curso_id','uuid'), ('schedule_slots','docente_id','uuid'),
               ('schedule_slots','asistente_id','uuid'), ('cursos','id','uuid'), ('cursos','colegio_id','uuid'),
               ('cursos','prof_jefe_id','uuid'), ('reemplazantes','docente_id','uuid'), ('reemplazantes','titular_id','uuid'),
               ('reemplazantes','colegio_id','uuid'), ('reemplazantes','fecha_inicio','date'), ('reemplazantes','fecha_fin','date'),
               ('alumnos','id','uuid'), ('alumnos','colegio_id','uuid'), ('alumnos','curso_id','uuid')) v(t, c, tipo)
  where not exists (select 1 from pg_attribute a
                    where a.attrelid = to_regclass('public.' || v.t) and a.attname = v.c and not a.attisdropped
                      and format_type(a.atttypid, a.atttypmod) = v.tipo);
  if falta is not null then
    raise exception 'C2 06: el modelo de datos no coincide (falta o cambió de tipo): %', falta;
  end if;
  select string_agg(r, ', ') into falta
  from unnest(array['admin','direccion','inspectoria','utp','editor','docente','superadmin']) r
  where not exists (select 1 from pg_enum e where e.enumtypid = 'public.app_role'::regtype and e.enumlabel = r);
  if falta is not null then
    raise exception 'C2 06: public.app_role no tiene los valores: %', falta;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.anotaciones'::regclass) then
    raise exception 'C2 06: public.anotaciones no tiene RLS activado';
  end if;
  if to_regprocedure('public.is_superadmin(uuid)') is null
     or to_regprocedure('auth.uid()') is null then
    raise exception 'C2 06: faltan public.is_superadmin(uuid) o auth.uid()';
  end if;

  -- Huella de TODAS las políticas antes de 06 (mismo formato que 01 y 04)
  perform set_config('c2.huella', coalesce((
    select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                             p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                             coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace), ''), true);
  perform set_config('c2.n_politicas', (select count(*) from pg_policy)::text, true);
end
$previo$;

-- ── 1 · Esquema y funciones ──────────────────────────────────────────────────────────────
create schema c2_rls;
revoke all on schema c2_rls from public;

-- Colegios donde la cuenta es «solo docente» (A). Superadmin: ninguno.
create function c2_rls.c2_colegios_docente_solo() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid()
    and ur.role = 'docente'
    and ur.colegio_id is not null
    and not public.is_superadmin(auth.uid())
    and not exists (select 1 from public.user_roles g
                    where g.user_id = ur.user_id and g.colegio_id = ur.colegio_id
                      and g.role in ('admin', 'direccion', 'inspectoria', 'utp', 'editor'))
$$;

-- Cursos asignados en esos colegios (C y D). La vigencia del reemplazo usa la fecha de Chile.
create function c2_rls.c2_mis_cursos_docente() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  with yo as (
    select d.id, d.colegio_id from public.docentes d
    where d.user_id = auth.uid() and d.colegio_id = any (c2_rls.c2_colegios_docente_solo())
  ),
  como as (                         -- yo mismo y, durante un reemplazo vigente, el titular
    select yo.id, yo.colegio_id from yo
    union
    select r.titular_id, r.colegio_id from yo
    join public.reemplazantes r on r.docente_id = yo.id and r.colegio_id = yo.colegio_id and r.titular_id is not null
     and (now() at time zone 'America/Santiago')::date between r.fecha_inicio and r.fecha_fin
  )
  select coalesce(array_agg(distinct x.curso_id), '{}'::uuid[]) from (
    select s.curso_id from como join public.schedule_slots s
      on s.colegio_id = como.colegio_id and (s.docente_id = como.id or s.asistente_id = como.id)
    union
    select c.id from como join public.cursos c on c.colegio_id = como.colegio_id and c.prof_jefe_id = como.id
  ) x
$$;

-- Alumnos que pertenecen hoy a esos cursos (B), mismo colegio.
create function c2_rls.c2_mis_alumnos_docente() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  select coalesce(array_agg(a.id), '{}'::uuid[]) from public.alumnos a
  where a.curso_id = any (c2_rls.c2_mis_cursos_docente())
    and a.colegio_id = any (c2_rls.c2_colegios_docente_solo())
$$;

revoke all on function c2_rls.c2_colegios_docente_solo(), c2_rls.c2_mis_cursos_docente(),
                       c2_rls.c2_mis_alumnos_docente() from public, anon;
grant execute on function c2_rls.c2_colegios_docente_solo(), c2_rls.c2_mis_cursos_docente(),
                          c2_rls.c2_mis_alumnos_docente() to authenticated;

-- ── 2 · Políticas RESTRICTIVE en public.anotaciones ──────────────────────────────────────
-- «not coalesce(colegio_id = any (F), false)» deja pasar las filas de cualquier otro colegio.
-- El cast ::uuid[] es obligatorio: sin él, «= any ((select f()))» se interpreta como subconsulta.
create policy c2_docente_lectura on public.anotaciones as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select c2_rls.c2_colegios_docente_solo())::uuid[]), false)
         or alumno_id = any ((select c2_rls.c2_mis_alumnos_docente())::uuid[]));

create policy c2_docente_alta on public.anotaciones as restrictive for insert to authenticated
  with check (not coalesce(colegio_id = any ((select c2_rls.c2_colegios_docente_solo())::uuid[]), false)
              or (alumno_id = any ((select c2_rls.c2_mis_alumnos_docente())::uuid[])
                  and (curso_id is null or curso_id = any ((select c2_rls.c2_mis_cursos_docente())::uuid[]))
                  and registrado_por is not distinct from (select auth.uid())));

create policy c2_docente_sin_modificacion on public.anotaciones as restrictive for update to authenticated
  using (not coalesce(colegio_id = any ((select c2_rls.c2_colegios_docente_solo())::uuid[]), false))
  with check (not coalesce(colegio_id = any ((select c2_rls.c2_colegios_docente_solo())::uuid[]), false));

create policy c2_docente_sin_borrado on public.anotaciones as restrictive for delete to authenticated
  using (not coalesce(colegio_id = any ((select c2_rls.c2_colegios_docente_solo())::uuid[]), false));

-- Huellas para que 07 verifique la integridad y la restauración exacta
do $huella$
begin
  execute format('comment on function c2_rls.c2_colegios_docente_solo() is %L',
    format('c2rls huella=%s politicas=%s c2=%s', md5(current_setting('c2.huella')), current_setting('c2.n_politicas'),
      (select md5(string_agg(format('%s|%s|%s|%s|%s|%s', p.polname, p.polcmd, p.polpermissive, p.polroles::regrole[]::text,
                                    coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                             E'\n' order by p.polname))
       from pg_policy p where p.polname like 'c2\_%')));
end
$huella$;

-- ── 3 · Verificación final (cualquier diferencia deshace todo) ───────────────────────────
do $verificacion$
declare
  huella text;
  f text;
begin
  -- a) Todas las políticas previas siguen idénticas (se excluyen solo las 4 c2_* nuevas)
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                           p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                           coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    into huella
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
  where p.polname not like 'c2\_%';
  if coalesce(huella, '') <> current_setting('c2.huella')
     or (select count(*) from pg_policy) <> current_setting('c2.n_politicas')::int + 4 then
    raise exception 'C2 06: las políticas existentes cambiaron o no se crearon exactamente 4 nuevas';
  end if;
  -- b) Las 4 c2_* son RESTRICTIVE, de public.anotaciones, solo para authenticated
  if (select count(*) from pg_policy p
      where p.polname in ('c2_docente_lectura', 'c2_docente_alta', 'c2_docente_sin_modificacion', 'c2_docente_sin_borrado')
        and p.polrelid = 'public.anotaciones'::regclass and not p.polpermissive
        and p.polroles = array['authenticated'::regrole::oid]) <> 4
     or (select count(*) from pg_policy where polname like 'c2\_%') <> 4 then
    raise exception 'C2 06: las políticas c2_* no quedaron como se esperaba';
  end if;
  -- c) Las 108 c1_* siguen idénticas a la huella de 01
  if 'c1=' || (select md5(string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                                            p.polroles::regrole[]::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                                            coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')),
                                     E'\n' order by ns.nspname, c.relname, p.polname))
               from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
               where p.polname like 'c1\_%') <> current_setting('c2.c1')
     or (select count(*) from pg_proc where pronamespace = to_regnamespace('c1_rls')) <> 11 then
    raise exception 'C2 06: cambió alguna política c1_* o función de c1_rls';
  end if;
  -- d) Funciones: exactamente 3, SECURITY DEFINER, search_path fijo, authenticated sí, PUBLIC y anon no
  if (select count(*) from pg_proc where pronamespace = to_regnamespace('c2_rls')) <> 3 then
    raise exception 'C2 06: c2_rls no tiene exactamente 3 funciones';
  end if;
  foreach f in array array['c2_rls.c2_colegios_docente_solo()', 'c2_rls.c2_mis_cursos_docente()', 'c2_rls.c2_mis_alumnos_docente()'] loop
    if not exists (select 1 from pg_proc p where p.oid = to_regprocedure(f) and p.prosecdef and p.provolatile = 's'
                     and exists (select 1 from unnest(p.proconfig) cfg where cfg like 'search_path=%'))
       or not has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE')
       or has_function_privilege('anon', to_regprocedure(f), 'EXECUTE')
       or exists (select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where p.oid = to_regprocedure(f) and a.grantee = 0) then
      raise exception 'C2 06: permisos o definición inesperados en %', f;
    end if;
  end loop;
  -- e) El esquema no es accesible por nombre para anon ni authenticated
  if has_schema_privilege('anon', 'c2_rls', 'USAGE') or has_schema_privilege('authenticated', 'c2_rls', 'USAGE') then
    raise exception 'C2 06: el esquema c2_rls tiene USAGE para anon o authenticated';
  end if;
  -- f) Las funciones se ejecutan (sin sesión: arrays vacíos)
  if cardinality(c2_rls.c2_colegios_docente_solo()) <> 0 or cardinality(c2_rls.c2_mis_alumnos_docente()) <> 0 then
    raise exception 'C2 06: sin sesión las funciones deberían devolver arrays vacíos';
  end if;
  raise notice 'C2 06: correcto. Esquema c2_rls con 3 funciones y 4 políticas RESTRICTIVE en public.anotaciones.';
end
$verificacion$;

commit;
