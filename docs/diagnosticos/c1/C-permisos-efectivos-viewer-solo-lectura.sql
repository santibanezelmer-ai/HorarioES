-- Diagnóstico C1 · C · Permisos EFECTIVOS de la cuenta viewer asignada a una familia. SOLO LECTURA.
-- Reemplaza a r2-c. Ejecutar COMPLETO, de una sola vez, en el SQL Editor del proyecto HorarioES,
-- con el rol por defecto del editor (postgres), sin elegir otro rol en el selector.
--
-- Qué cambia respecto de r2-c
--   * Cada tabla se mide dentro de su propio bloque protegido (BEGIN … EXCEPTION). Si una política usa
--     una función sin permiso EXECUTE (p. ej. "permission denied for function is_superadmin"), esa
--     tabla queda marcada con el error y el resto se sigue midiendo. Antes un error detenía todo.
--   * Además de lectura (SELECT con las políticas reales), mide qué filas podría MODIFICAR o BORRAR
--     evaluando las condiciones de las políticas de modificación y borrado con la identidad de la
--     cuenta, sin ejecutar ninguna escritura.
--   * Separa filas de SUS estudiantes (relación exacta) de filas de estudiantes ajenos.
--
-- Garantías de solo lectura
--   * La transacción es READ ONLY: PostgreSQL rechaza cualquier escritura o cambio de esquema.
--   * El bloque DO es anónimo: no crea objetos. Los resultados viajan en variables de sesión locales
--     a la transacción (set_config(..., true)), que desaparecen al terminar.
--   * Solo se cuentan filas; no se muestra contenido.
--
-- Columnas del resultado
--   tabla, total, total_su_colegio            filas reales
--   ve_viewer, ve_viewer_otros_colegios        filas visibles para la cuenta viewer (RLS real)
--   ve_viewer_alumnos_ajenos                   visibles que pertenecen a estudiantes que NO son suyos
--   ve_sin_rol                                 visibles para una sesión autenticada sin roles
--   modifica_viewer / borra_viewer             filas que las políticas de modificación / borrado le permitirían
--   modifica_sin_rol / borra_sin_rol           lo mismo para una sesión sin roles
--   error                                      error al medir (p. ej. función sin EXECUTE)
--   lectura                                    VE OTROS COLEGIOS / VE ALUMNOS AJENOS / AMPLIADA POR VIEWER /
--                                              ESCRITURA POR VIEWER / NO MEDIBLE

set transaction read only;

-- 1) Identificar la cuenta: rol viewer + relación exacta de apoderado + sin invitación viewer aceptada
select set_config('c1.uid', coalesce((array_agg(x.user_id::text order by x.user_id))[1], ''), true),
       set_config('c1.colegio', coalesce((array_agg(x.colegio_id::text order by x.user_id))[1], ''), true),
       set_config('c1.n', count(*)::text, true)
from (
  select distinct ur.user_id, ur.colegio_id
  from public.user_roles ur
  join auth.users u on u.id = ur.user_id
  where ur.role::text = 'viewer' and ur.colegio_id is not null
    and (exists (select 1 from public.matriculas mt
                 where mt.colegio_id = ur.colegio_id
                   and mt.estado::text not in ('rechazada', 'retirada', 'borrador')
                   and lower(trim(u.email)) in (lower(trim(mt.apoderado_titular_email)), lower(trim(mt.apoderado_suplente_email))))
         or exists (select 1 from public.alumnos a
                    cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')),
                      '([^[:space:]@,;:<>()"''\[\]\\/|]+@[^[:space:]@,;:<>()"''\[\]\\/|]+)', 'g') m
                    where a.colegio_id = ur.colegio_id and rtrim(m[1], '.-') = lower(trim(u.email))))
    and not exists (select 1 from public.invitaciones i
                    where i.colegio_id = ur.colegio_id and i.accepted_at is not null
                      and i.role::text = 'viewer' and lower(trim(i.email)) = lower(trim(u.email)))
) x;

-- 2) Sus estudiantes por relación exacta (misma regla que C1): matrícula aprobada o correo en ficha
select set_config('c1.propios', coalesce((
  select string_agg(distinct s.id::text, ',')
  from auth.users u
  cross join lateral (
    select mt.alumno_id as id from public.matriculas mt
    join public.alumnos a on a.id = mt.alumno_id and a.colegio_id = mt.colegio_id
    where mt.colegio_id::text = current_setting('c1.colegio') and mt.estado::text = 'aprobada'
      and lower(trim(u.email)) in (lower(trim(mt.apoderado_titular_email)), lower(trim(mt.apoderado_suplente_email)))
    union
    select a.id from public.alumnos a
    cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')),
      '([^[:space:]@,;:<>()"''\[\]\\/|]+@[^[:space:]@,;:<>()"''\[\]\\/|]+)', 'g') m
    where a.colegio_id::text = current_setting('c1.colegio') and rtrim(m[1], '.-') = lower(trim(u.email))
  ) s
  where u.id::text = current_setting('c1.uid')
), ''), true);

-- 3) Medición protegida tabla por tabla
do $medicion$
declare
  t record;
  pol record;
  uid text := current_setting('c1.uid');
  col text := current_setting('c1.colegio');
  propios text := current_setting('c1.propios');
  ninguno constant text := '00000000-0000-0000-0000-000000000000';
  res jsonb := '{}'::jsonb;
  fila jsonb;
  n bigint;
  q text;
  perm_upd text; restr_upd text; perm_del text; restr_del text;
  quien text;
begin
  for t in
    select c.oid, c.relname,
           exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'colegio_id' and a.atttypid <> 0) as con_colegio,
           exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'alumno_id' and a.atttypid <> 0) as con_alumno
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r', 'p')
      and has_table_privilege('authenticated', c.oid, 'SELECT')
    order by c.relname
  loop
    fila := '{}'::jsonb;

    -- 3a) Totales reales (rol del editor)
    begin
      execute format('select count(*) from public.%I', t.relname) into n;
      fila := fila || jsonb_build_object('total', n);
      if t.con_colegio and col <> '' then
        execute format('select count(*) from public.%I where colegio_id::text = %L', t.relname, col) into n;
        fila := fila || jsonb_build_object('total_col', n);
      end if;
    exception when others then
      fila := fila || jsonb_build_object('error', 'totales: ' || sqlstate || ' ' || sqlerrm);
    end;

    -- 3b) Lectura con RLS real: viewer y sin rol
    foreach quien in array array['viewer', 'sin_rol'] loop
      continue when quien = 'viewer' and uid = '';
      begin
        perform set_config('request.jwt.claims',
          json_build_object('sub', case quien when 'viewer' then uid else ninguno end, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', case quien when 'viewer' then uid else ninguno end, true);
        perform set_config('request.jwt.claim.role', 'authenticated', true);
        execute 'set local role authenticated';
        execute format('select count(*) from public.%I', t.relname) into n;
        fila := fila || jsonb_build_object('ve_' || quien, n);
        if quien = 'viewer' then
          if t.con_colegio then
            execute format('select count(*) from public.%I where colegio_id is not null and colegio_id::text <> %L', t.relname, col) into n;
            fila := fila || jsonb_build_object('otros', n);
          end if;
          if t.relname = 'alumnos' then
            execute format('select count(*) from public.alumnos where not (id::text = any (string_to_array(%L, '','')))', propios) into n;
            fila := fila || jsonb_build_object('ajenos', n);
          elsif t.con_alumno then
            execute format('select count(*) from public.%I where alumno_id is not null and not (alumno_id::text = any (string_to_array(%L, '','')))',
                           t.relname, propios) into n;
            fila := fila || jsonb_build_object('ajenos', n);
          end if;
        end if;
        execute 'reset role';
      exception when others then
        -- Al fallar, PostgreSQL revierte el SET LOCAL ROLE del bloque: se vuelve al rol del editor.
        fila := fila || jsonb_build_object('error',
          coalesce(fila ->> 'error' || ' · ', '') || 'lectura ' || quien || ': ' || sqlstate || ' ' || sqlerrm);
      end;
    end loop;

    -- 3c) Escritura potencial: se evalúan las expresiones USING de las políticas de modificación y borrado
    --     aplicables a authenticated (permisivas en OR, restrictivas en AND) con la identidad de la
    --     cuenta. No se ejecuta ninguna escritura.
    select string_agg('(' || pg_get_expr(p.polqual, p.polrelid) || ')', ' or ') filter (where p.polpermissive and p.polcmd in ('w', '*')),
           string_agg('(' || pg_get_expr(p.polqual, p.polrelid) || ')', ' and ') filter (where not p.polpermissive and p.polcmd in ('w', '*')),
           string_agg('(' || pg_get_expr(p.polqual, p.polrelid) || ')', ' or ') filter (where p.polpermissive and p.polcmd in ('d', '*')),
           string_agg('(' || pg_get_expr(p.polqual, p.polrelid) || ')', ' and ') filter (where not p.polpermissive and p.polcmd in ('d', '*'))
      into perm_upd, restr_upd, perm_del, restr_del
    from pg_policy p
    where p.polrelid = t.oid and p.polqual is not null
      and (0::oid = any (p.polroles) or 'authenticated'::regrole::oid = any (p.polroles));

    foreach quien in array array['viewer', 'sin_rol'] loop
      continue when quien = 'viewer' and uid = '';
      begin
        perform set_config('request.jwt.claims',
          json_build_object('sub', case quien when 'viewer' then uid else ninguno end, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', case quien when 'viewer' then uid else ninguno end, true);
        if perm_upd is not null then
          q := format('select count(*) from public.%I where (%s) and (%s)', t.relname, perm_upd, coalesce(restr_upd, 'true'));
          execute q into n;
          fila := fila || jsonb_build_object('upd_' || quien, n);
        end if;
        if perm_del is not null then
          q := format('select count(*) from public.%I where (%s) and (%s)', t.relname, perm_del, coalesce(restr_del, 'true'));
          execute q into n;
          fila := fila || jsonb_build_object('del_' || quien, n);
        end if;
      exception when others then
        fila := fila || jsonb_build_object('error',
          coalesce(fila ->> 'error' || ' · ', '') || 'escritura ' || quien || ': ' || sqlstate || ' ' || sqlerrm);
      end;
    end loop;

    res := res || jsonb_build_object(t.relname, fila);
  end loop;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('c1.res', res::text, true);
end
$medicion$;

-- 4) Resultado (rol del editor; solo lee variables de sesión)
select * from (
  select k as tabla,
         current_setting('c1.n') as cuentas_identificadas,
         (v ->> 'total')::bigint as total,
         (v ->> 'total_col')::bigint as total_su_colegio,
         (v ->> 've_viewer')::bigint as ve_viewer,
         (v ->> 'otros')::bigint as ve_viewer_otros_colegios,
         (v ->> 'ajenos')::bigint as ve_viewer_alumnos_ajenos,
         (v ->> 've_sin_rol')::bigint as ve_sin_rol,
         (v ->> 'upd_viewer')::bigint as modifica_viewer,
         (v ->> 'upd_sin_rol')::bigint as modifica_sin_rol,
         (v ->> 'del_viewer')::bigint as borra_viewer,
         (v ->> 'del_sin_rol')::bigint as borra_sin_rol,
         v ->> 'error' as error,
         concat_ws(' · ',
           case when v ? 'error' then 'NO MEDIBLE (ver error)' end,
           case when coalesce((v ->> 'otros')::bigint, 0) > 0 then 'VE OTROS COLEGIOS' end,
           case when coalesce((v ->> 'ajenos')::bigint, 0) > 0 then 'VE ALUMNOS AJENOS' end,
           case when coalesce((v ->> 've_viewer')::bigint, 0) > coalesce((v ->> 've_sin_rol')::bigint, 0) then 'AMPLIADA POR VIEWER' end,
           case when coalesce((v ->> 'upd_viewer')::bigint, 0) > coalesce((v ->> 'upd_sin_rol')::bigint, 0)
                  or coalesce((v ->> 'del_viewer')::bigint, 0) > coalesce((v ->> 'del_sin_rol')::bigint, 0)
                then 'ESCRITURA POR VIEWER' end
         ) as lectura
  from jsonb_each(current_setting('c1.res')::jsonb) as e(k, v)
) r
order by (r.lectura = ''), r.tabla;
