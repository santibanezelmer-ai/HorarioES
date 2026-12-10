-- ════════════════════════════════════════════════════════════════════════════════════════
-- HorarioES · C1-RLS · 03 · VALIDACIÓN (SOLO LECTURA). Ejecutar ANTES y DESPUÉS de 01.
-- Ejecutar completo en el SQL Editor como postgres, de una sola vez. Exportar el resultado a CSV.
--
-- Garantías: la primera sentencia fija la transacción en READ ONLY; el bloque DO es anónimo y
-- no crea objetos; los resultados viajan en variables locales de la transacción; solo cuenta
-- filas (no muestra contenido); identificadores de cuentas abreviados a 8 caracteres.
--
-- Resultado: una tabla «seccion | cuenta | tabla | ve | otros_colegios | ajenos | inserta |
--   modifica | borra | error | estado».
--   seccion = estructura   comprobaciones del catálogo (estado OK / REVISAR / INFO).
--   seccion = familia      la cuenta viewer familiar (misma identificación que el script C).
--   seccion = mixta        hasta 3 cuentas con viewer en un colegio y personal en otro, medidas en
--                          el colegio de personal (no deben perder nada respecto de la línea base).
--   seccion = rol          una cuenta por rol (la primera por user_id): admin, editor, utp,
--                          docente, direccion, inspectoria, superadmin y viewer de personal.
--   ve             filas visibles con la RLS real (rol authenticated + identidad de la cuenta)
--   otros_colegios visibles de un colegio distinto del de la cuenta
--   ajenos         (familia) visibles de estudiantes que no son suyos
--   inserta        filas existentes que cumplirían las condiciones de alta (aproximación: «podría
--                  insertar una fila como esta»); modifica / borra: filas que las políticas de
--                  modificación / borrado le permiten. Se evalúan las condiciones de las políticas
--                  con la identidad de la cuenta y el privilegio de tabla; no se escribe nada.
-- Comparar ANTES y DESPUÉS: en la familia, ajenos = 0 y escritura = 0; en los demás roles los
-- números deben ser iguales, salvo tablas que ANTES daban error (permission denied for function).
-- ════════════════════════════════════════════════════════════════════════════════════════
set transaction read only;

do $validacion$
declare
  tablas text[] := array['alumnos', 'calificaciones', 'asistencias', 'anotaciones', 'atrasos', 'retiros', 'eventos_bloque',
                         'matriculas', 'matricula_documentos', 'documento_accesos', 'intranet_publicaciones',
                         'intranet_documentos', 'invitaciones', 'profiles', 'user_roles', 'change_log', 'docentes',
                         'libro_clases', 'planificaciones', 'cursos'];
  regex constant text := '([^[:space:]@,;:<>()"''\[\]\\/|]+@[^[:space:]@,;:<>()"''\[\]\\/|]+)';
  cuentas jsonb := '[]'::jsonb;
  cta jsonb;
  t text;
  toid oid;
  fila jsonb;
  res jsonb := '[]'::jsonb;
  n bigint;
  uid text; col text; propios text;
  con_col boolean; con_alu boolean;
  perm text; restr text; cmd text; priv text;
begin
  -- 1) Cuenta viewer familiar (misma regla que el script C)
  select coalesce(jsonb_agg(jsonb_build_object('seccion', 'familia', 'rol', 'viewer familiar', 'uid', x.user_id::text,
                                               'col', x.colegio_id::text)), '[]'::jsonb)
    into cta
  from (
    select distinct ur.user_id, ur.colegio_id
    from public.user_roles ur join auth.users u on u.id = ur.user_id
    where ur.role::text = 'viewer' and ur.colegio_id is not null
      and not exists (select 1 from public.user_roles o where o.user_id = ur.user_id and o.colegio_id = ur.colegio_id
                        and o.role::text in ('admin', 'editor', 'utp', 'docente', 'direccion', 'inspectoria', 'superadmin'))
      and not exists (select 1 from public.user_roles s where s.user_id = ur.user_id and s.role::text = 'superadmin')
      -- Las cuentas con rol de personal en OTRO colegio se miden en la sección «mixta»: aquí sus
      -- totales mezclarían el colegio donde son personal y darían falsos FALLA.
      and not exists (select 1 from public.user_roles o2 where o2.user_id = ur.user_id
                        and o2.role::text in ('admin', 'editor', 'utp', 'docente', 'direccion', 'inspectoria'))
      and (exists (select 1 from public.matriculas mt
                   where mt.colegio_id = ur.colegio_id and mt.estado::text not in ('rechazada', 'retirada', 'borrador')
                     and lower(trim(u.email)) in (lower(trim(mt.apoderado_titular_email)), lower(trim(mt.apoderado_suplente_email))))
           or exists (select 1 from public.alumnos a cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')), regex, 'g') m
                      where a.colegio_id = ur.colegio_id and rtrim(m[1], '.-') = lower(trim(u.email))))
      and not exists (select 1 from public.invitaciones i where i.colegio_id = ur.colegio_id and i.accepted_at is not null
                        and i.role::text = 'viewer' and lower(trim(i.email)) = lower(trim(u.email)))
    order by ur.user_id
  ) x;
  cuentas := cuentas || cta;

  -- 2) Una cuenta por rol (la primera por user_id). Viewer de personal = viewer que no es familiar.
  select coalesce(jsonb_agg(jsonb_build_object('seccion', 'rol', 'rol', r.rol, 'uid', r.uid, 'col', r.col) order by r.rol), '[]'::jsonb)
    into cta
  from (
    select distinct on (ur.role::text) ur.role::text as rol, ur.user_id::text as uid, ur.colegio_id::text as col
    from public.user_roles ur
    where ur.role::text in ('admin', 'editor', 'utp', 'docente', 'direccion', 'inspectoria', 'superadmin', 'viewer')
      and (ur.role::text = 'superadmin' or ur.colegio_id is not null)
      and not (ur.role::text = 'viewer' and ur.user_id::text in (select e ->> 'uid' from jsonb_array_elements(cuentas) e))
    order by ur.role::text, ur.user_id
  ) r;
  cuentas := cuentas || cta;

  -- 2b) Cuentas mixtas: viewer en un colegio y rol de personal en OTRO (hasta 3). Se miden en el
  --     colegio donde tienen rol de personal: no deben perder nada respecto de la línea base.
  select coalesce(jsonb_agg(jsonb_build_object('seccion', 'mixta', 'rol', 'mixta ' || m.rol, 'uid', m.uid, 'col', m.col)), '[]'::jsonb)
    into cta
  from (
    select distinct on (p.user_id) p.role::text as rol, p.user_id::text as uid, p.colegio_id::text as col
    from public.user_roles p
    join public.user_roles v on v.user_id = p.user_id and v.role::text = 'viewer'
                            and v.colegio_id is not null and v.colegio_id <> p.colegio_id
    where p.role::text in ('admin', 'editor', 'utp', 'docente', 'direccion', 'inspectoria') and p.colegio_id is not null
    order by p.user_id, p.role::text
    limit 3
  ) m;
  cuentas := cuentas || cta;

  -- 3) Medición por cuenta y tabla
  for cta in select * from jsonb_array_elements(cuentas) loop
    uid := cta ->> 'uid';
    col := coalesce(cta ->> 'col', '');
    propios := '';
    if cta ->> 'seccion' = 'familia' then
      select coalesce(string_agg(distinct s.id::text, ','), '') into propios
      from auth.users u
      cross join lateral (
        select mt.alumno_id as id from public.matriculas mt
        join public.alumnos a on a.id = mt.alumno_id and a.colegio_id = mt.colegio_id
        where mt.colegio_id::text = col and mt.estado::text = 'aprobada'
          and lower(trim(u.email)) in (lower(trim(mt.apoderado_titular_email)), lower(trim(mt.apoderado_suplente_email)))
        union
        select a.id from public.alumnos a cross join lateral regexp_matches(lower(coalesce(a.apoderado, '')), regex, 'g') m
        where a.colegio_id::text = col and rtrim(m[1], '.-') = lower(trim(u.email))
      ) s
      where u.id::text = uid;
    end if;

    foreach t in array tablas loop
      toid := to_regclass('public.' || t);
      continue when toid is null;
      fila := jsonb_build_object('seccion', cta ->> 'seccion', 'cuenta', (cta ->> 'rol') || ' · ' || left(uid, 8), 'tabla', t);
      select exists (select 1 from pg_attribute where attrelid = toid and attname = 'colegio_id' and attnum > 0 and atttypid <> 0),
             exists (select 1 from pg_attribute where attrelid = toid and attname = 'alumno_id' and attnum > 0 and atttypid <> 0)
        into con_col, con_alu;

      -- Lectura con la RLS real
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', uid, true);
        perform set_config('request.jwt.claim.role', 'authenticated', true);
        execute 'set local role authenticated';
        execute format('select count(*) from public.%I', t) into n;
        fila := fila || jsonb_build_object('ve', n);
        if con_col and col <> '' then
          execute format('select count(*) from public.%I where colegio_id is not null and colegio_id::text <> %L', t, col) into n;
          fila := fila || jsonb_build_object('otros', n);
        end if;
        if cta ->> 'seccion' = 'familia' then
          if t = 'alumnos' then
            execute format('select count(*) from public.alumnos where not (id::text = any (string_to_array(%L, '','')))', propios) into n;
            fila := fila || jsonb_build_object('ajenos', n);
          elsif con_alu then
            execute format('select count(*) from public.%I where alumno_id is not null and not (alumno_id::text = any (string_to_array(%L, '','')))',
                           t, propios) into n;
            fila := fila || jsonb_build_object('ajenos', n);
          end if;
        end if;
        execute 'reset role';
      exception when others then
        fila := fila || jsonb_build_object('error', 'lectura: ' || sqlstate || ' ' || sqlerrm);
      end;

      -- Escritura potencial: condiciones de las políticas (permisivas en OR, restrictivas en AND)
      foreach cmd in array array['a', 'w', 'd'] loop
        priv := case cmd when 'a' then 'INSERT' when 'w' then 'UPDATE' else 'DELETE' end;
        begin
          perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
          perform set_config('request.jwt.claim.sub', uid, true);
          if not has_table_privilege('authenticated', toid, priv) then
            n := 0;
          else
            select string_agg('(' || pg_get_expr(case when cmd = 'a' then coalesce(p.polwithcheck, p.polqual) else p.polqual end, p.polrelid) || ')', ' or ')
                     filter (where p.polpermissive),
                   string_agg('(' || pg_get_expr(case when cmd = 'a' then coalesce(p.polwithcheck, p.polqual) else p.polqual end, p.polrelid) || ')', ' and ')
                     filter (where not p.polpermissive)
              into perm, restr
            from pg_policy p
            where p.polrelid = toid and p.polcmd in (cmd, '*')
              and (case when cmd = 'a' then coalesce(p.polwithcheck, p.polqual) else p.polqual end) is not null
              and (0::oid = any (p.polroles) or 'authenticated'::regrole::oid = any (p.polroles));
            if perm is null then
              n := 0;
            else
              execute format('select count(*) from public.%I where (%s) and (%s)', t, perm, coalesce(restr, 'true')) into n;
            end if;
          end if;
          fila := fila || jsonb_build_object(case cmd when 'a' then 'ins' when 'w' then 'upd' else 'del' end, n);
        exception when others then
          fila := fila || jsonb_build_object('error', coalesce(fila ->> 'error' || ' · ', '') || priv || ': ' || sqlstate || ' ' || sqlerrm);
        end;
      end loop;
      res := res || jsonb_build_array(fila);
    end loop;
  end loop;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('c1v.res', res::text, true);
end
$validacion$;

with
med as (
  select e ->> 'seccion' as seccion, e ->> 'cuenta' as cuenta, e ->> 'tabla' as tabla,
         (e ->> 've')::bigint as ve, (e ->> 'otros')::bigint as otros_colegios, (e ->> 'ajenos')::bigint as ajenos,
         (e ->> 'ins')::bigint as inserta, (e ->> 'upd')::bigint as modifica, (e ->> 'del')::bigint as borra,
         e ->> 'error' as error
  from jsonb_array_elements(current_setting('c1v.res')::jsonb) e
),
trio as (
  select unnest(array[to_regprocedure('public.user_colegio_id(uuid)'), to_regprocedure('public.is_superadmin(uuid)'),
                      to_regprocedure('public.has_role(uuid,uuid,public.app_role)'), to_regprocedure('public.can_edit(uuid,uuid)')])::oid as foid
),
estructura (seccion, cuenta, tabla, ve, otros_colegios, ajenos, inserta, modifica, borra, error, estado) as (
  select 'estructura'::text as seccion, ''::text as cuenta, 'políticas c1_* (0 antes · 108 después)'::text as tabla,
         count(*)::bigint as ve, null::bigint, null::bigint, null::bigint, null::bigint, null::bigint, null::text,
         case count(*) when 0 then 'INFO: migración no aplicada' when 108 then 'OK: migración aplicada' else 'REVISAR' end
  from pg_policy where polname like 'c1\_%'
  union all
  select 'estructura', '', 'políticas c1_* PERMISSIVE (debe ser 0)', count(*), null, null, null, null, null, null,
         case count(*) when 0 then 'OK' else 'REVISAR' end
  from pg_policy where polname like 'c1\_%' and polpermissive
  union all
  select 'estructura', '', 'políticas de public que dependen de user_colegio_id/is_superadmin/has_role/can_edit',
         count(distinct p.oid), null, null, null, null, null,
         string_agg(distinct c.relname || '.' || p.polname, ', '),
         case when count(*) = 0 then 'OK' else 'INFO antes / REVISAR después' end
  from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
  join pg_class c on c.oid = p.polrelid and c.relnamespace = 'public'::regnamespace
  where d.refclassid = 'pg_proc'::regclass and d.refobjid in (select foid from trio)
  union all
  select 'estructura', '', 'políticas para authenticated con funciones sin EXECUTE',
         count(distinct p.oid), null, null, null, null, null,
         string_agg(distinct n.nspname || '.' || c.relname || '.' || p.polname || ' → ' || f.proname, ', '),
         case when count(*) = 0 then 'OK'
              when count(*) filter (where n.nspname = 'public') > 0 then 'REVISAR: hay políticas de public que fallan'
              else 'INFO: solo esquemas de Supabase (realtime/storage); ver LEEME' end
  from pg_depend d join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
  join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc f on d.refclassid = 'pg_proc'::regclass and f.oid = d.refobjid
  where (0::oid = any (p.polroles) or 'authenticated'::regrole::oid = any (p.polroles))
    and not has_function_privilege('authenticated', f.oid, 'EXECUTE')
  union all
  select 'estructura', '', 'funciones c1_rls.c1_* con permisos indebidos (sin authenticated, anon distinto de la original, PUBLIC, sin SECURITY DEFINER o sin search_path)',
         count(*), null, null, null, null, null, string_agg(f.proname, ', '),
         case when count(*) = 0 then 'OK' else 'REVISAR' end
  from pg_proc f
  left join (values ('c1_user_colegio_id', 'public.user_colegio_id(uuid)'), ('c1_is_superadmin', 'public.is_superadmin(uuid)'),
                    ('c1_has_role', 'public.has_role(uuid,uuid,public.app_role)'), ('c1_can_edit', 'public.can_edit(uuid,uuid)'),
                    ('c1_has_any_role', 'public.has_any_role(uuid,uuid)')) o(nombre, original)
         on o.nombre = f.proname
  where f.pronamespace = to_regnamespace('c1_rls')
    and (not has_function_privilege('authenticated', f.oid, 'EXECUTE')
         or has_function_privilege('anon', f.oid, 'EXECUTE')
            is distinct from coalesce(has_function_privilege('anon', to_regprocedure(o.original), 'EXECUTE'), false)
         or exists (select 1 from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
         or not f.prosecdef or not exists (select 1 from unnest(f.proconfig) cfg where cfg like 'search_path=%'))
  union all
  select 'estructura', '', 'las cuatro funciones de public siguen SIN EXECUTE para authenticated y anon (no se exponen por /rpc)',
         count(*), null, null, null, null, null, string_agg(f.proname, ', '),
         case when count(*) = 0 then 'OK' else 'INFO: tienen EXECUTE' end
  from trio join pg_proc f on f.oid = trio.foid
  where has_function_privilege('authenticated', f.oid, 'EXECUTE') or has_function_privilege('anon', f.oid, 'EXECUTE')
  union all
  select 'estructura', '', 'esquema c1_rls (nuevo): USAGE de anon / authenticated (debe ser false/false: sin RPC)',
         null, null, null, null, null, null,
         'anon=' || coalesce(has_schema_privilege('anon', to_regnamespace('c1_rls')::oid, 'USAGE')::text, '—')
           || ' · authenticated=' || coalesce(has_schema_privilege('authenticated', to_regnamespace('c1_rls')::oid, 'USAGE')::text, '—'),
         case when to_regnamespace('c1_rls') is null then 'INFO: no existe (antes de 01 y después del rollback)'
              when has_schema_privilege('anon', to_regnamespace('c1_rls')::oid, 'USAGE')
                or has_schema_privilege('authenticated', to_regnamespace('c1_rls')::oid, 'USAGE') then 'REVISAR' else 'OK' end
  union all
  select 'estructura', '', 'esquema private (no lo modifica C1): USAGE de anon / authenticated',
         null, null, null, null, null, null,
         'anon=' || coalesce(has_schema_privilege('anon', to_regnamespace('private')::oid, 'USAGE')::text, '—')
           || ' · authenticated=' || coalesce(has_schema_privilege('authenticated', to_regnamespace('private')::oid, 'USAGE')::text, '—'),
         'INFO: debe ser igual antes y después'
  union all
  select 'estructura', '', 'políticas duplicadas (misma tabla, orden, roles, tipo y condiciones)',
         count(*), null, null, null, null, null, string_agg(x.nombres, ' | '),
         case when count(*) = 0 then 'OK' else 'REVISAR' end
  from (select string_agg(n.nspname || '.' || c.relname || '.' || p.polname, ', ') as nombres
        from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'storage')
        group by p.polrelid, p.polcmd, p.polpermissive, p.polroles, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)
        having count(*) > 1) x
  union all
  select 'estructura', '', 'cuentas medidas', (select count(distinct cuenta) from med), null, null, null, null, null,
         (select string_agg(distinct cuenta, ', ') from med), 'INFO'
),
detalle as (
  select seccion, cuenta, tabla, ve, otros_colegios, ajenos, inserta, modifica, borra, error,
         concat_ws(' · ',
           case when error is not null then 'ERROR AL MEDIR' end,
           case when seccion = 'familia' and coalesce(ajenos, 0) > 0 then 'FALLA: ve alumnos ajenos' end,
           case when seccion = 'familia' and coalesce(otros_colegios, 0) > 0 then 'FALLA: ve otros colegios' end,
           case when seccion = 'familia' and tabla in ('documento_accesos', 'change_log', 'docentes', 'libro_clases', 'planificaciones')
                     and coalesce(ve, 0) > 0 then 'FALLA: ve registros administrativos' end,
           -- En profiles se admite solo su propio perfil (1 fila para alta/modificación, ninguna para borrado).
           case when (seccion = 'familia' or cuenta like 'viewer%')
                     and (coalesce(inserta, 0) + coalesce(modifica, 0) + coalesce(borra, 0)) > 0
                     and not (tabla = 'profiles' and coalesce(inserta, 0) <= 1 and coalesce(modifica, 0) <= 1 and coalesce(borra, 0) = 0)
                then 'FALLA: viewer puede escribir' end,
           case when seccion = 'rol' and cuenta not like 'superadmin%' and coalesce(otros_colegios, 0) > 0 then 'REVISAR: ve otros colegios' end
         ) as estado
  from med
)
select seccion, cuenta, tabla, ve, otros_colegios, ajenos, inserta, modifica, borra, error,
       case when seccion = 'estructura' then estado else coalesce(nullif(estado, ''), 'OK') end as estado
from (select * from estructura union all select * from detalle) r
order by case seccion when 'estructura' then 0 when 'familia' then 1 when 'mixta' then 2 else 3 end, cuenta, tabla;
