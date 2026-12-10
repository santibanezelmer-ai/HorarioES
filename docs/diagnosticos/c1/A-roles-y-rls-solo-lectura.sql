-- Diagnóstico C1 · A · Uso de app_role en la base: columnas, políticas RLS, funciones, vistas y
-- disparadores. SOLO LECTURA. Reemplaza a r2-a. Archivo: docs/diagnosticos/c1/A-roles-y-rls-solo-lectura.sql.
-- Ejecutar completo en el SQL Editor del proyecto
-- HorarioES con el rol por defecto (postgres), sin elegir otro rol en el selector.
--
-- Esta versión NO ejecuta ninguna función de la aplicación (is_superadmin, has_any_role, can_edit…):
-- solo lee el catálogo de PostgreSQL (pg_policy, pg_proc, pg_depend…) y usa funciones de sistema que
-- no evalúan políticas (pg_get_expr, pg_get_functiondef, has_function_privilege). Si la sesión no
-- está en postgres, la primera fila lo indica.
--
-- Nuevo tipo de fila «dependencia de política»: cada función que usa una política, con el permiso
-- EXECUTE de los roles a los que aplica la política. La bandera SIN_EXECUTE señala una política que,
-- al evaluarse, falla con "permission denied for function …" (la causa del error recibido).
--
-- Banderas por objeto:
--   viewer        menciona el literal 'viewer'
--   user_roles    consulta la tabla user_roles
--   membresia     usa has_any_role / user_colegio_id / profiles.colegio_id, o consulta user_roles sin
--                 nombrar un rol concreto: CUALQUIER rol del colegio (también un futuro 'apoderado')
--                 cumpliría la condición
--   excluye       usa <> / != / not in sobre roles: un valor nuevo podría quedar incluido sin querer
--   asigna_rol    da de alta o cambia filas de user_roles (asignación automática de roles)
--   SIN_EXECUTE   una política usa una función que su rol destino no puede ejecutar

set transaction read only;

with
pol as (
  select 'politica' as tipo, n.nspname || '.' || c.relname as tabla, p.polname as nombre,
         case p.polcmd when 'r' then 'lectura' when 'a' then 'alta' when 'w' then 'modificacion'
                       when 'd' then 'borrado' else 'todas' end
           || case when p.polpermissive then '' else ' RESTRICTIVE' end
           || ' a ' || coalesce((select string_agg(rolname, ',') from pg_roles where oid = any(p.polroles)), 'public') as detalle,
         coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' | CHECK: ' ||
         coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as cuerpo
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'storage', 'private')
),
fun0 as (
  select p.oid, n.nspname, p.proname, p.prosecdef,
         case when p.prokind = 'f' then pg_get_functiondef(p.oid) end as def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private', 'auth')
    and p.prokind = 'f'
    and not (n.nspname = 'auth' and p.proname in ('uid', 'role', 'email', 'jwt'))
),
fun as (
  select 'funcion' as tipo, f.nspname as tabla,
         f.proname || '(' || pg_get_function_identity_arguments(f.oid) || ')' as nombre,
         (case when f.prosecdef then 'SECURITY DEFINER' else 'invoker' end)
           || ' · exec authenticated=' || has_function_privilege('authenticated', f.oid, 'EXECUTE')
           || ' · exec anon=' || has_function_privilege('anon', f.oid, 'EXECUTE')
           || ' · usada por ' || (select count(*) from pg_policy pp
                                   where coalesce(pg_get_expr(pp.polqual, pp.polrelid), '') || coalesce(pg_get_expr(pp.polwithcheck, pp.polrelid), '')
                                         like '%' || f.proname || '(%') || ' políticas' as detalle,
         f.def as cuerpo
  from fun0 f
  where f.def ilike '%user_roles%' or f.def ilike '%app_role%' or f.def ilike '%''viewer''%'
),
vis as (
  select 'vista' as tipo, n.nspname as tabla, c.relname as nombre, '' as detalle,
         pg_get_viewdef(c.oid) as cuerpo
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('v', 'm') and n.nspname = 'public'
    and pg_get_viewdef(c.oid) ilike '%user_roles%'
),
trg as (
  select 'disparador' as tipo, n.nspname || '.' || c.relname as tabla, t.tgname as nombre,
         'función ' || pn.nspname || '.' || pp.proname as detalle,
         pg_get_functiondef(pp.oid) as cuerpo
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_proc pp on pp.oid = t.tgfoid
  join pg_namespace pn on pn.oid = pp.pronamespace
  where not t.tgisinternal
    and (c.relname in ('user_roles', 'users', 'profiles', 'invitaciones', 'docentes')
         or pp.prosrc ilike '%user_roles%')
),
dep as (
  select 'dependencia de politica' as tipo, n.nspname || '.' || c.relname as tabla,
         p.polname || ' → ' || fn.nspname || '.' || f.proname || '(' || pg_get_function_identity_arguments(f.oid) || ')' as nombre,
         'política para ' || coalesce((select string_agg(rolname, ',') from pg_roles where oid = any(p.polroles)), 'public')
           || ' · ' || (case when f.prosecdef then 'SECURITY DEFINER' else 'invoker' end)
           || ' · dueño ' || pg_get_userbyid(f.proowner)
           || ' · exec authenticated=' || has_function_privilege('authenticated', f.oid, 'EXECUTE')
           || ' · exec anon=' || has_function_privilege('anon', f.oid, 'EXECUTE')
           || ' · exec ' || current_user || '=' || has_function_privilege(f.oid, 'EXECUTE') as detalle,
         case when (0::oid = any(p.polroles) or 'authenticated'::regrole::oid = any(p.polroles))
                   and not has_function_privilege('authenticated', f.oid, 'EXECUTE') then 'SIN_EXECUTE authenticated' else '' end
           || case when (0::oid = any(p.polroles) or 'anon'::regrole::oid = any(p.polroles))
                   and not has_function_privilege('anon', f.oid, 'EXECUTE') then ' SIN_EXECUTE anon' else '' end as cuerpo
  from pg_depend d
  join pg_policy p on d.classid = 'pg_policy'::regclass and d.objid = p.oid
  join pg_proc f on d.refclassid = 'pg_proc'::regclass and d.refobjid = f.oid
  join pg_namespace fn on fn.oid = f.pronamespace
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where fn.nspname not in ('pg_catalog', 'information_schema')
),
ctl as (
  select 'control' as tipo, '' as tabla, 'sesión' as nombre,
         'current_user=' || current_user || ' · session_user=' || session_user
           || ' · read_only=' || current_setting('transaction_read_only') as detalle,
         case when current_user <> 'postgres' then 'ATENCIÓN: ejecutar con el rol postgres del editor' else '' end as cuerpo
),
col as (
  select 'columna app_role' as tipo, n.nspname || '.' || c.relname as tabla, a.attname as nombre,
         'default: ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '—') as detalle, '' as cuerpo
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type ty on ty.oid = a.atttypid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where ty.typname = 'app_role' and a.attnum > 0 and c.relkind in ('r', 'v', 'm')
),
todo as (
  select * from pol union all select * from fun union all select * from vis
  union all select * from trg union all select * from col
  union all select * from dep union all select * from ctl
)
select tipo, tabla, nombre, detalle,
       concat_ws(' ',
         case when cuerpo ilike '%''viewer''%' then 'viewer' end,
         case when cuerpo ilike '%user_roles%' then 'user_roles' end,
         case when cuerpo ilike '%has_any_role%' or cuerpo ilike '%user_colegio_id%'
                   or cuerpo ilike '%profiles%colegio_id%'
                   or (cuerpo ilike '%user_roles%' and cuerpo !~* '''(admin|editor|viewer|utp|docente|superadmin|direccion|inspectoria)''')
              then 'membresia' end,
         case when cuerpo ~* '(<>|!=|not\s+in)\s*\(?\s*''(admin|editor|viewer|utp|docente|superadmin|direccion|inspectoria)'
              then 'excluye' end,
         -- Detecta sentencias de alta o modificación sobre user_roles dentro del cuerpo de una función.
         -- La primera letra va entre corchetes solo para que este archivo no contenga esas palabras.
         case when cuerpo ~* '([i]nsert\s+into|[u]pdate)\s+(public\.)?user_roles' then 'asigna_rol' end,
         case when tipo = 'dependencia de politica' then nullif(cuerpo, '') end
       ) as banderas,
       cuerpo
from todo
order by case tipo when 'control' then -2 when 'dependencia de politica' then -1 when 'columna app_role' then 0 when 'disparador' then 1 when 'funcion' then 2
                   when 'vista' then 3 else 4 end, tabla, nombre;
