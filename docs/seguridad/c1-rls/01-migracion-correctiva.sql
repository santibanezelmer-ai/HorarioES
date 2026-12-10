-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C1-RLS · 01 · MIGRACIÓN CORRECTIVA
-- ⚠ MODIFICA FUNCIONES Y POLÍTICAS RLS. NO EJECUTAR SIN AUTORIZACIÓN EXPRESA.
--   Antes: ejecutar 03-validacion-solo-lectura.sql y guardar su resultado (línea base).
--   Después: ejecutar 03 otra vez y comparar. Reversión: 02-rollback.sql.
--
-- Qué corrige
--   1. Funciones sin EXECUTE (public.user_colegio_id, public.is_superadmin, public.has_role).
--      NO se concede EXECUTE sobre las funciones de public: quedarían invocables por /rpc con
--      cualquier uuid (sabrían el colegio o los roles de otra cuenta). Se crean envoltorios
--      private.c1_* (SECURITY DEFINER, solo delegan) y cada política que usaba una de las tres
--      pasa a usar su envoltorio. La condición de la política no cambia: solo la referencia.
--      authenticated recibe EXECUTE sobre los envoltorios, sin USAGE sobre el esquema private
--      (una política no necesita USAGE; una llamada /rpc por nombre sí). Es el mismo patrón
--      que la corrección 4b aplicó en atrasos y retiros.
--   2. Cuenta familiar con rol viewer: políticas RESTRICTIVE (se combinan con AND con las
--      existentes, por lo que solo pueden QUITAR acceso, nunca darlo). En el colegio donde una
--      cuenta es «viewer familiar» solo ve sus estudiantes (relación exacta, la misma regla
--      que C1 en la aplicación) y los registros de esos estudiantes.
--   3. Rol viewer sin escritura: políticas RESTRICTIVE de alta, modificación y borrado. En el
--      colegio donde una cuenta solo tiene viewer, no puede insertar, modificar ni borrar
--      registros académicos ni administrativos (excepto su propio perfil).
--
-- Definiciones (por colegio, para la cuenta que consulta)
--   solo viewer       tiene viewer y ningún otro rol en ese colegio, y no es superadmin.
--   viewer familiar   solo viewer + relación exacta de apoderado en ese colegio (correo exacto
--                     en una matrícula no rechazada/retirada/borrador o en la ficha del alumno)
--                     + sin invitación viewer aceptada para su correo en ese colegio.
--   sus estudiantes   matrícula APROBADA con su correo exacto y alumno del mismo colegio, o
--                     correo exacto en alumnos.apoderado.
--   Una cuenta de personal (admin, editor, utp, docente, direccion, inspectoria, superadmin)
--   nunca es «solo viewer», así que estas políticas no la afectan.
--
-- Qué NO hace: no cambia datos, cuentas, roles ni privilegios de tabla; no elimina ni reemplaza
--   políticas existentes; no toca anon, service_role ni storage (solo informa); no habilita RLS
--   en tablas que no la tengan (se detiene).
--
-- Seguridad de la ejecución
--   · UNA transacción. Comprueba el esquema real antes de cambiar nada y verifica el resultado
--     al final. Cualquier diferencia lanza un error y PostgreSQL deshace todo.
--   · search_path = pg_catalog durante la migración: pg_get_expr muestra nombres calificados
--     (public.has_role) y todas las referencias de este script van calificadas.
--   · lock_timeout corto: si una tabla está ocupada, falla en vez de bloquear la aplicación.
-- Ejecutar completo en el SQL Editor como postgres, de una sola vez.
-- ════════════════════════════════════════════════════════════════════════════════════════
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local search_path = pg_catalog, pg_temp;

-- ── 0 · Comprobaciones previas: el esquema real debe coincidir con lo que asume la migración ──
do $previo$
declare
  falta text;
  r record;
  -- columnas que usan las funciones auxiliares y las políticas nuevas: tabla.columna:tipo
  esperadas text[] := array[
    'user_roles.user_id:uuid', 'user_roles.colegio_id:uuid', 'user_roles.role:app_role',
    'alumnos.id:uuid', 'alumnos.colegio_id:uuid', 'alumnos.apoderado:text',
    'matriculas.id:uuid', 'matriculas.colegio_id:uuid', 'matriculas.alumno_id:uuid', 'matriculas.estado:*',
    'matriculas.apoderado_titular_email:text', 'matriculas.apoderado_suplente_email:text',
    'invitaciones.colegio_id:uuid', 'invitaciones.email:text', 'invitaciones.role:app_role', 'invitaciones.accepted_at:*',
    'matricula_documentos.matricula_id:uuid',
    'profiles.user_id:uuid', 'profiles.colegio_id:uuid',
    'intranet_publicaciones.colegio_id:uuid', 'intranet_publicaciones.activo:bool', 'intranet_publicaciones.destinatarios:_text',
    'intranet_documentos.colegio_id:uuid', 'intranet_documentos.visible_para:_text',
    'calificaciones.alumno_id:uuid', 'calificaciones.colegio_id:uuid',
    'asistencias.alumno_id:uuid', 'asistencias.colegio_id:uuid',
    'anotaciones.alumno_id:uuid', 'anotaciones.colegio_id:uuid',
    'atrasos.alumno_id:uuid', 'atrasos.colegio_id:uuid',
    'retiros.alumno_id:uuid', 'retiros.colegio_id:uuid',
    'eventos_bloque.alumno_id:uuid', 'eventos_bloque.colegio_id:uuid',
    'documento_accesos.colegio_id:uuid', 'change_log.colegio_id:uuid', 'docentes.colegio_id:uuid',
    'libro_clases.colegio_id:uuid', 'planificaciones.colegio_id:uuid', 'colegios.id:uuid'];
  e text;
begin
  if current_user <> 'postgres' then
    raise exception 'C1-RLS: ejecutar como postgres. Usuario actual: %', current_user;
  end if;
  if current_setting('server_version_num')::int < 150000 then
    raise exception 'C1-RLS: se esperaba PostgreSQL 15 o superior. Versión: %', current_setting('server_version');
  end if;

  -- Columnas y tipos
  foreach e in array esperadas loop
    if not exists (
      select 1 from pg_attribute a
      join pg_class c on c.oid = a.attrelid and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      join pg_type t on t.oid = a.atttypid
      where c.relname = split_part(split_part(e, ':', 1), '.', 1)
        and a.attname = split_part(split_part(e, ':', 1), '.', 2)
        and a.attnum > 0 and a.atttypid <> 0
        and (split_part(e, ':', 2) = '*' or t.typname = split_part(e, ':', 2))) then
      raise exception 'C1-RLS: el esquema real no coincide: falta public.% (o su tipo no es el esperado)', e;
    end if;
  end loop;

  -- Las tres funciones, con la firma que usan las políticas, y no VOLATILE
  for r in select unnest(array['public.user_colegio_id(uuid)', 'public.is_superadmin(uuid)',
                               'public.has_role(uuid,uuid,public.app_role)']) as firma loop
    if to_regprocedure(r.firma) is null then
      raise exception 'C1-RLS: no existe la función % con esa firma', r.firma;
    end if;
    if (select provolatile from pg_proc where oid = to_regprocedure(r.firma)) = 'v' then
      raise exception 'C1-RLS: % es VOLATILE; revisar antes de envolverla como STABLE', r.firma;
    end if;
  end loop;
  if (select prorettype::regtype::text from pg_proc where oid = to_regprocedure('public.user_colegio_id(uuid)')) <> 'uuid'
     or (select prorettype::regtype::text from pg_proc where oid = to_regprocedure('public.is_superadmin(uuid)')) <> 'boolean'
     or (select prorettype::regtype::text from pg_proc where oid = to_regprocedure('public.has_role(uuid,uuid,public.app_role)')) <> 'boolean' then
    raise exception 'C1-RLS: el tipo de retorno de user_colegio_id/is_superadmin/has_role no es el esperado';
  end if;

  -- Ningún objeto c1_ previo (la migración no se aplica dos veces)
  if exists (select 1 from pg_policy where polname like 'c1\_%') then
    raise exception 'C1-RLS: ya existen políticas c1_*: la migración parece aplicada';
  end if;
  if exists (select 1 from pg_proc where pronamespace = to_regnamespace('private') and proname like 'c1\_%') then
    raise exception 'C1-RLS: ya existen funciones private.c1_*: la migración parece aplicada';
  end if;

  -- Esquema private: nadie salvo su dueño puede usarlo. Sin USAGE, las funciones private.c1_* no
  -- se pueden llamar por nombre (ni por /rpc aunque el esquema estuviera expuesto en PostgREST);
  -- las políticas sí pueden usarlas, porque guardan la referencia ya resuelta.
  if to_regnamespace('private') is not null then
    if has_schema_privilege('anon', 'private', 'USAGE') or has_schema_privilege('authenticated', 'private', 'USAGE') then
      raise exception 'C1-RLS: anon o authenticated tienen USAGE sobre private: las funciones nuevas serían invocables por nombre. Revisar.';
    end if;
    if exists (select 1 from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
               where n.nspname = 'private' and a.grantee = 0) then
      raise exception 'C1-RLS: PUBLIC tiene privilegios sobre el esquema private. Revisar.';
    end if;
    if pg_get_userbyid((select nspowner from pg_namespace where nspname = 'private')) <> 'postgres' then
      raise exception 'C1-RLS: el esquema private no es de postgres';
    end if;
  end if;

  -- Los envoltorios se ejecutan como postgres: postgres debe poder ejecutar las tres funciones
  -- y leer auth.users (correo de la cuenta).
  if not (has_function_privilege('postgres', to_regprocedure('public.user_colegio_id(uuid)'), 'EXECUTE')
          and has_function_privilege('postgres', to_regprocedure('public.is_superadmin(uuid)'), 'EXECUTE')
          and has_function_privilege('postgres', to_regprocedure('public.has_role(uuid,uuid,public.app_role)'), 'EXECUTE')) then
    raise exception 'C1-RLS: postgres no puede ejecutar user_colegio_id/is_superadmin/has_role; los envoltorios fallarían';
  end if;
  if not has_table_privilege('postgres', 'auth.users', 'SELECT') then
    raise exception 'C1-RLS: postgres no puede leer auth.users';
  end if;

  -- Otras funciones sin EXECUTE usadas por políticas de public (esta migración no las corrige):
  -- se informan y se cuentan para la verificación final.
  for r in
    select distinct c.relname, p.polname, f.oid::regprocedure::text as funcion
    from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
    join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
    join pg_proc f on d.refclassid = 'pg_proc'::regclass and f.oid = d.refobjid
    where (0::oid = any (p.polroles) or 'authenticated'::regrole::oid = any (p.polroles))
      and not has_function_privilege('authenticated', f.oid, 'EXECUTE')
      and f.oid not in (to_regprocedure('public.user_colegio_id(uuid)'), to_regprocedure('public.is_superadmin(uuid)'),
                        to_regprocedure('public.has_role(uuid,uuid,public.app_role)'))
  loop
    raise notice 'C1-RLS: aviso: la política "%" de public.% usa % sin EXECUTE y seguirá fallando', r.polname, r.relname, r.funcion;
  end loop;

  -- Tablas que leen las funciones auxiliares: dueño postgres y sin FORCE RLS (sin recursión)
  select string_agg(c.relname, ', ') into falta
  from pg_class c
  where c.relnamespace = 'public'::regnamespace
    and c.relname in ('user_roles', 'alumnos', 'matriculas', 'invitaciones')
    and (pg_get_userbyid(c.relowner) <> 'postgres' or c.relforcerowsecurity);
  if falta is not null then
    raise exception 'C1-RLS: % no es de postgres o tiene FORCE RLS: las funciones auxiliares podrían entrar en recursión', falta;
  end if;

  -- RLS habilitada en todas las tablas donde se agregan políticas (sin RLS serían inútiles)
  select string_agg(t, ', ') into falta
  from unnest(array['alumnos', 'calificaciones', 'asistencias', 'anotaciones', 'atrasos', 'retiros', 'eventos_bloque',
                    'matriculas', 'matricula_documentos', 'documento_accesos', 'intranet_publicaciones', 'intranet_documentos',
                    'invitaciones', 'profiles', 'user_roles', 'change_log', 'docentes', 'libro_clases', 'planificaciones',
                    'asignaturas', 'bloques', 'cursos', 'docente_blocks', 'espacios', 'objetivos_aprendizaje',
                    'periodos_matricula', 'pie_plan', 'reemplazantes', 'schedule_slots', 'unidades_curriculares', 'colegios']) t
  where not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = t
                      and c.relkind in ('r', 'p') and c.relrowsecurity);
  if falta is not null then
    raise exception 'C1-RLS: tablas inexistentes o sin RLS habilitada: %. No se habilita RLS en esta migración.', falta;
  end if;

  -- Red de seguridad: ninguna tabla legible por authenticated con alumno_id puede quedar sin
  -- restricción familiar (si existe una que esta migración no conoce, se detiene).
  select string_agg(c.relname, ', ') into falta
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'alumno_id' and a.attnum > 0 and a.atttypid <> 0)
    and has_table_privilege('authenticated', c.oid, 'SELECT')
    and c.relname not in ('calificaciones', 'asistencias', 'anotaciones', 'atrasos', 'retiros', 'eventos_bloque', 'matriculas');
  if falta is not null then
    raise exception 'C1-RLS: tablas con alumno_id legibles por authenticated que esta migración no restringe: %', falta;
  end if;

  -- Tablas de la lista sin escritura: todas deben tener colegio_id uuid
  select string_agg(t, ', ') into falta
  from unnest(array['alumnos', 'anotaciones', 'asignaturas', 'asistencias', 'atrasos', 'bloques', 'calificaciones',
                    'cursos', 'docente_blocks', 'docentes', 'documento_accesos', 'espacios', 'eventos_bloque',
                    'intranet_documentos', 'intranet_publicaciones', 'invitaciones', 'libro_clases', 'matriculas',
                    'objetivos_aprendizaje', 'periodos_matricula', 'pie_plan', 'planificaciones', 'reemplazantes',
                    'retiros', 'schedule_slots', 'unidades_curriculares', 'user_roles', 'profiles']) t
  where not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
                    where c.relnamespace = 'public'::regnamespace and c.relname = t and a.attname = 'colegio_id'
                      and a.atttypid = 'uuid'::regtype and a.attnum > 0);
  if falta is not null then
    raise exception 'C1-RLS: tablas sin columna colegio_id uuid: %', falta;
  end if;

  -- Huella de TODAS las políticas existentes (se compara al final: solo deben cambiar las
  -- referencias a las tres funciones y aparecer las nuevas c1_*)
  perform set_config('c1rls.huella', coalesce((
    select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', n.nspname, c.relname, p.polname, p.polcmd, p.polpermissive,
                             p.polroles::text, coalesce(pg_get_expr(p.polqual, p.polrelid), '∅'),
                             coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '∅')), E'\n' order by n.nspname, c.relname, p.polname)
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace), ''), true);
  perform set_config('c1rls.n_politicas', (select count(*) from pg_policy)::text, true);
end
$previo$;

-- ── 1 · Esquema private (existe desde 4b; se crea solo si faltara, sin permisos para nadie) ──
-- Si existe (caso esperado) no se toca su ACL. Si faltara, se crea sin permisos para nadie y el
-- rollback lo elimina.
do $esquema$
begin
  if to_regnamespace('private') is null then
    execute 'create schema private';
    execute 'revoke all on schema private from public';
    perform set_config('c1rls.esquema_creado', 'true', true);
  else
    perform set_config('c1rls.esquema_creado', 'false', true);
  end if;
end
$esquema$;

-- ── 2 · Envoltorios de las tres funciones (solo delegan; mismo resultado) ──────────────────
create function private.c1_user_colegio_id(_user_id uuid) returns uuid
  language sql stable security definer set search_path = '' as
$$ select public.user_colegio_id(_user_id) $$;
create function private.c1_is_superadmin(_user_id uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$ select public.is_superadmin(_user_id) $$;
create function private.c1_has_role(_user_id uuid, _colegio_id uuid, _role public.app_role) returns boolean
  language sql stable security definer set search_path = '' as
$$ select public.has_role(_user_id, _colegio_id, _role) $$;

-- ── 3 · Funciones auxiliares de la restricción familiar y de solo lectura ────────────────────
-- Correo de la cuenta que consulta, normalizado (trim + minúsculas), desde auth.users.
create function private.c1_mi_correo() returns text
  language sql stable security definer set search_path = '' as
$$ select nullif(lower(trim(u.email)), '') from auth.users u where u.id = auth.uid() $$;

-- Colegios donde la cuenta tiene viewer y NINGÚN rol de personal en ese mismo colegio, y no es
-- superadmin en ninguna fila. La lista de personal es explícita: un rol que se agregue en el futuro
-- (p. ej. 'apoderado') no saca a la cuenta de la restricción. Un rol de personal en OTRO colegio no
-- cuenta: cada colegio se evalúa por separado (cuentas mixtas).
create function private.c1_colegios_solo_viewer() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid() and ur.colegio_id is not null and ur.role::text = 'viewer'
    and not exists (select 1 from public.user_roles o
                    where o.user_id = ur.user_id and o.colegio_id = ur.colegio_id
                      and o.role::text in ('admin', 'editor', 'utp', 'docente', 'direccion', 'inspectoria', 'superadmin'))
    and not exists (select 1 from public.user_roles s
                    where s.user_id = ur.user_id and s.role::text = 'superadmin')
$$;

-- Colegios donde la cuenta es «viewer familiar».
create function private.c1_colegios_viewer_familiar() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  with yo as (select private.c1_mi_correo() as correo)
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from unnest(private.c1_colegios_solo_viewer()) as c(id) cross join yo
  where yo.correo is not null
    and not exists (select 1 from public.invitaciones i
                    where i.colegio_id = c.id and i.accepted_at is not null and i.role::text = 'viewer'
                      and lower(trim(i.email)) = yo.correo)
    and (exists (select 1 from public.matriculas m
                 where m.colegio_id = c.id and m.estado::text not in ('rechazada', 'retirada', 'borrador')
                   and yo.correo in (lower(trim(m.apoderado_titular_email)), lower(trim(m.apoderado_suplente_email))))
         or exists (select 1 from public.alumnos a
                    cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')),
                      '([^[:space:]@,;:<>()"''\[\]\\/|]+@[^[:space:]@,;:<>()"''\[\]\\/|]+)', 'g') x
                    where a.colegio_id = c.id and rtrim(x[1], '.-') = yo.correo))
$$;

-- Estudiantes de la familia en esos colegios (misma regla que getApoderadoAlumnos en C1).
create function private.c1_mis_alumnos() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  with yo as (select private.c1_mi_correo() as correo),
       fam as (select unnest(private.c1_colegios_viewer_familiar()) as id)
  select coalesce(array_agg(distinct s.id), '{}'::uuid[])
  from (
    select m.alumno_id as id
    from public.matriculas m
    join public.alumnos a on a.id = m.alumno_id and a.colegio_id = m.colegio_id
    cross join yo
    where m.colegio_id in (select id from fam) and m.estado::text = 'aprobada'
      and yo.correo in (lower(trim(m.apoderado_titular_email)), lower(trim(m.apoderado_suplente_email)))
    union
    select a.id
    from public.alumnos a
    cross join yo
    cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')),
      '([^[:space:]@,;:<>()"''\[\]\\/|]+@[^[:space:]@,;:<>()"''\[\]\\/|]+)', 'g') x
    where a.colegio_id in (select id from fam) and rtrim(x[1], '.-') = yo.correo
  ) s
  where s.id is not null
$$;

-- Matrículas propias (correo exacto, estado vigente) en esos colegios.
create function private.c1_mis_matriculas() returns uuid[]
  language sql stable security definer set search_path = '' as
$$
  with yo as (select private.c1_mi_correo() as correo)
  select coalesce(array_agg(m.id), '{}'::uuid[])
  from public.matriculas m cross join yo
  where m.colegio_id = any (private.c1_colegios_viewer_familiar())
    and m.estado::text not in ('rechazada', 'retirada', 'borrador')
    and yo.correo in (lower(trim(m.apoderado_titular_email)), lower(trim(m.apoderado_suplente_email)))
$$;

-- Colegio de una matrícula (para matricula_documentos, que no tiene colegio_id).
create function private.c1_colegio_de_matricula(_matricula_id uuid) returns uuid
  language sql stable security definer set search_path = '' as
$$ select m.colegio_id from public.matriculas m where m.id = _matricula_id $$;

-- Huella previa (md5 de todas las políticas, mismo formato que la comprobación final) guardada en
-- el comentario de una función nueva: el rollback la compara para confirmar la restauración exacta.
do $huella$
begin
  execute format('comment on function private.c1_user_colegio_id(uuid) is %L',
    format('c1rls huella=%s politicas=%s esquema_creado=%s', md5(current_setting('c1rls.huella')),
           current_setting('c1rls.n_politicas'), current_setting('c1rls.esquema_creado')));
end
$huella$;

-- Permisos: nadie salvo authenticated (que las necesita para evaluar políticas) y el dueño.
do $permisos$
declare f text;
begin
  foreach f in array array[
    'private.c1_user_colegio_id(uuid)', 'private.c1_is_superadmin(uuid)',
    'private.c1_has_role(uuid,uuid,public.app_role)', 'private.c1_mi_correo()',
    'private.c1_colegios_solo_viewer()', 'private.c1_colegios_viewer_familiar()',
    'private.c1_mis_alumnos()', 'private.c1_mis_matriculas()', 'private.c1_colegio_de_matricula(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$permisos$;

-- ── 4 · Políticas existentes: cambiar la referencia de las tres funciones por su envoltorio ──
-- Solo en el esquema public (las de storage.objects pertenecen a otro dueño: se informan).
do $referencias$
declare
  r record;
  q text; w text;
  trio oid[] := array[to_regprocedure('public.user_colegio_id(uuid)'), to_regprocedure('public.is_superadmin(uuid)'),
                      to_regprocedure('public.has_role(uuid,uuid,public.app_role)')]::oid[];
  n int := 0;
begin
  for r in
    select distinct p.oid, n.nspname, c.relname, p.polname, p.polqual, p.polwithcheck, p.polrelid
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid
                    and d.refclassid = 'pg_proc'::regclass and d.refobjid = any (trio)
    order by n.nspname, c.relname, p.polname
  loop
    if r.nspname <> 'public' then
      raise notice 'C1-RLS: la política "%" de %.% usa una de las tres funciones y NO se modifica (otro esquema)',
        r.polname, r.nspname, r.relname;
      continue;
    end if;
    q := pg_get_expr(r.polqual, r.polrelid);
    w := pg_get_expr(r.polwithcheck, r.polrelid);
    q := regexp_replace(regexp_replace(regexp_replace(q,
           '\mpublic\.user_colegio_id\(', 'private.c1_user_colegio_id(', 'g'),
           '\mpublic\.is_superadmin\(', 'private.c1_is_superadmin(', 'g'),
           '\mpublic\.has_role\(', 'private.c1_has_role(', 'g');
    w := regexp_replace(regexp_replace(regexp_replace(w,
           '\mpublic\.user_colegio_id\(', 'private.c1_user_colegio_id(', 'g'),
           '\mpublic\.is_superadmin\(', 'private.c1_is_superadmin(', 'g'),
           '\mpublic\.has_role\(', 'private.c1_has_role(', 'g');
    if q is not null and w is not null then
      execute format('alter policy %I on public.%I using (%s) with check (%s)', r.polname, r.relname, q, w);
    elsif q is not null then
      execute format('alter policy %I on public.%I using (%s)', r.polname, r.relname, q);
    else
      execute format('alter policy %I on public.%I with check (%s)', r.polname, r.relname, w);
    end if;
    n := n + 1;
    raise notice 'C1-RLS: referencia actualizada en "%" de public.%', r.polname, r.relname;
  end loop;
  perform set_config('c1rls.n_reescritas', n::text, true);
end
$referencias$;

-- ── 5 · Viewer familiar: solo sus estudiantes y los registros de esos estudiantes (SELECT) ──
-- Notación: F = colegios donde es viewer familiar; M = sus estudiantes.
-- «not coalesce(colegio_id = any (F), false)» deja pasar las filas de cualquier otro colegio
-- (las decide la política existente) y las de colegio nulo.
create policy c1_familia_lectura on public.alumnos as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or id = any ((select private.c1_mis_alumnos())::uuid[]));

do $familia_alumno$
declare t text;
begin
  foreach t in array array['calificaciones', 'asistencias', 'anotaciones', 'atrasos', 'retiros', 'eventos_bloque'] loop
    execute format($f$create policy c1_familia_lectura on public.%I as restrictive for select to authenticated
      using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
             or alumno_id = any ((select private.c1_mis_alumnos())::uuid[]))$f$, t);
  end loop;
  -- Registros administrativos sin relación con un estudiante propio: nada en su colegio.
  foreach t in array array['documento_accesos', 'change_log', 'docentes', 'libro_clases', 'planificaciones'] loop
    execute format($f$create policy c1_familia_lectura on public.%I as restrictive for select to authenticated
      using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false))$f$, t);
  end loop;
end
$familia_alumno$;

create policy c1_familia_lectura on public.matriculas as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or id = any ((select private.c1_mis_matriculas())::uuid[]));

create policy c1_familia_lectura on public.matricula_documentos as restrictive for select to authenticated
  using (not coalesce(private.c1_colegio_de_matricula(matricula_id) = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or matricula_id = any ((select private.c1_mis_matriculas())::uuid[]));

create policy c1_familia_lectura on public.invitaciones as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or lower(trim(email)) = (select private.c1_mi_correo()));

create policy c1_familia_lectura on public.profiles as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or user_id = (select auth.uid()));

create policy c1_familia_lectura on public.user_roles as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or user_id = (select auth.uid()));

-- Intranet: lo mismo que entrega el portal a las familias (publicaciones activas para
-- apoderados o para todos; documentos visibles para todos o para apoderados).
create policy c1_familia_lectura on public.intranet_publicaciones as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or (activo and destinatarios && array['apoderados', 'todos']::text[]));

create policy c1_familia_lectura on public.intranet_documentos as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_viewer_familiar())::uuid[]), false)
         or visible_para && array['apoderados', 'todos']::text[]);

-- ── 6 · Solo viewer: sin alta, modificación ni borrado (V = colegios donde solo tiene viewer) ──
do $sin_escritura$
declare t text;
begin
  foreach t in array array['alumnos', 'anotaciones', 'asignaturas', 'asistencias', 'atrasos', 'bloques', 'calificaciones',
                           'cursos', 'docente_blocks', 'docentes', 'documento_accesos', 'espacios', 'eventos_bloque',
                           'intranet_documentos', 'intranet_publicaciones', 'invitaciones', 'libro_clases', 'matriculas',
                           'objetivos_aprendizaje', 'periodos_matricula', 'pie_plan', 'planificaciones', 'reemplazantes',
                           'retiros', 'schedule_slots', 'unidades_curriculares', 'user_roles'] loop
    execute format($f$create policy c1_viewer_sin_alta on public.%I as restrictive for insert to authenticated
      with check (not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))$f$, t);
    execute format($f$create policy c1_viewer_sin_modificacion on public.%I as restrictive for update to authenticated
      using (not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))
      with check (not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))$f$, t);
    execute format($f$create policy c1_viewer_sin_borrado on public.%I as restrictive for delete to authenticated
      using (not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))$f$, t);
  end loop;
end
$sin_escritura$;

-- matricula_documentos: el colegio sale de la matrícula.
create policy c1_viewer_sin_alta on public.matricula_documentos as restrictive for insert to authenticated
  with check (not coalesce(private.c1_colegio_de_matricula(matricula_id) = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));
create policy c1_viewer_sin_modificacion on public.matricula_documentos as restrictive for update to authenticated
  using (not coalesce(private.c1_colegio_de_matricula(matricula_id) = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))
  with check (not coalesce(private.c1_colegio_de_matricula(matricula_id) = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));
create policy c1_viewer_sin_borrado on public.matricula_documentos as restrictive for delete to authenticated
  using (not coalesce(private.c1_colegio_de_matricula(matricula_id) = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));

-- profiles: puede mantener su propio perfil, no el de otros.
create policy c1_viewer_sin_alta on public.profiles as restrictive for insert to authenticated
  with check (user_id = (select auth.uid()) or not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));
create policy c1_viewer_sin_modificacion on public.profiles as restrictive for update to authenticated
  using (user_id = (select auth.uid()) or not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))
  with check (user_id = (select auth.uid()) or not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));
create policy c1_viewer_sin_borrado on public.profiles as restrictive for delete to authenticated
  using (not coalesce(colegio_id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));

-- colegios: no puede modificar ni borrar la ficha del colegio.
create policy c1_viewer_sin_modificacion on public.colegios as restrictive for update to authenticated
  using (not coalesce(id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false))
  with check (not coalesce(id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));
create policy c1_viewer_sin_borrado on public.colegios as restrictive for delete to authenticated
  using (not coalesce(id = any ((select private.c1_colegios_solo_viewer())::uuid[]), false));

-- ── 7 · Verificación final (cualquier diferencia deshace todo) ────────────────────────────
do $verificacion$
declare
  trio oid[] := array[to_regprocedure('public.user_colegio_id(uuid)'), to_regprocedure('public.is_superadmin(uuid)'),
                      to_regprocedure('public.has_role(uuid,uuid,public.app_role)')]::oid[];
  huella_ahora text;
  esperadas int;
  n int;
begin
  -- a) Ninguna política de public depende ya de las tres funciones
  select count(*) into n
  from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
  join pg_class c on c.oid = p.polrelid
  where d.refclassid = 'pg_proc'::regclass and d.refobjid = any (trio) and c.relnamespace = 'public'::regnamespace;
  if n > 0 then
    raise exception 'C1-RLS: % políticas de public siguen dependiendo de user_colegio_id/is_superadmin/has_role', n;
  end if;

  -- b) Las políticas previas son idénticas, salvo la referencia a los envoltorios
  select string_agg(format('%s.%s|%s|%s|%s|%s|%s|%s', ns.nspname, c.relname, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
           coalesce(regexp_replace(regexp_replace(regexp_replace(pg_get_expr(p.polqual, p.polrelid),
             '\mprivate\.c1_user_colegio_id\(', 'public.user_colegio_id(', 'g'),
             '\mprivate\.c1_is_superadmin\(', 'public.is_superadmin(', 'g'),
             '\mprivate\.c1_has_role\(', 'public.has_role(', 'g'), '∅'),
           coalesce(regexp_replace(regexp_replace(regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid),
             '\mprivate\.c1_user_colegio_id\(', 'public.user_colegio_id(', 'g'),
             '\mprivate\.c1_is_superadmin\(', 'public.is_superadmin(', 'g'),
             '\mprivate\.c1_has_role\(', 'public.has_role(', 'g'), '∅')), E'\n' order by ns.nspname, c.relname, p.polname)
    into huella_ahora
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace ns on ns.oid = c.relnamespace
  where p.polname not like 'c1\_%';
  if coalesce(huella_ahora, '') <> current_setting('c1rls.huella') then
    raise exception 'C1-RLS: las políticas existentes cambiaron más allá de la referencia a las funciones';
  end if;

  -- c) Número exacto de políticas nuevas: 19 de lectura familiar + 27×3 + 3 + 3 + 2 de escritura = 108
  esperadas := 19 + 27 * 3 + 3 + 3 + 2;
  select count(*) into n from pg_policy where polname like 'c1\_%';
  if n <> esperadas then
    raise exception 'C1-RLS: se esperaban % políticas c1_* y hay %', esperadas, n;
  end if;
  if exists (select 1 from pg_policy where polname like 'c1\_%' and polpermissive) then
    raise exception 'C1-RLS: alguna política c1_* quedó PERMISSIVE (solo pueden ser RESTRICTIVE)';
  end if;
  if (select count(*) from pg_policy) <> current_setting('c1rls.n_politicas')::int + esperadas then
    raise exception 'C1-RLS: el total de políticas no cuadra (¿se eliminó o duplicó alguna?)';
  end if;

  -- d) Permisos de las funciones nuevas: authenticated sí; anon y PUBLIC no
  select count(*) into n
  from pg_proc f
  where f.pronamespace = 'private'::regnamespace and f.proname like 'c1\_%'
    and (not has_function_privilege('authenticated', f.oid, 'EXECUTE')
         or has_function_privilege('anon', f.oid, 'EXECUTE')
         or exists (select 1 from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE')
         or not f.prosecdef
         or not exists (select 1 from unnest(f.proconfig) cfg where cfg like 'search_path=%'));
  if n > 0 or (select count(*) from pg_proc where pronamespace = 'private'::regnamespace and proname like 'c1\_%') <> 9 then
    raise exception 'C1-RLS: permisos o definición inesperados en las funciones private.c1_*';
  end if;

  -- e2) private sigue sin USAGE para anon/authenticated (no invocables por nombre ni por /rpc)
  if has_schema_privilege('anon', 'private', 'USAGE') or has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'C1-RLS: private quedó con USAGE para anon o authenticated';
  end if;
  -- e3) Los envoltorios responden (como postgres, con un identificador inexistente)
  perform private.c1_user_colegio_id('00000000-0000-0000-0000-000000000000'::uuid),
          private.c1_is_superadmin('00000000-0000-0000-0000-000000000000'::uuid);

  -- e) Las funciones de public NO ganaron EXECUTE para authenticated ni anon
  if exists (select 1 from unnest(trio) f where has_function_privilege('anon', f, 'EXECUTE')) then
    raise notice 'C1-RLS: aviso: anon ya tenía EXECUTE sobre alguna de las tres funciones (no lo cambia esta migración)';
  end if;

  raise notice 'C1-RLS: correcto. Referencias actualizadas: %. Políticas nuevas: %.',
    current_setting('c1rls.n_reescritas'), esperadas;
end
$verificacion$;

commit;
