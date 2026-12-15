-- Rendimiento de RLS en public.calificaciones. NO cambia quién puede ver, crear, modificar o borrar
-- qué calificación: cada política reescrita es lógicamente equivalente a la original (la
-- demostración está en pruebas/sql/calificaciones/LEEME.md y las pruebas en correr.sh).
--
-- Problema: members_select_calificaciones y write_calificaciones (esta última es FOR ALL, así que
-- también participa en SELECT) llaman, POR CADA FILA de calificaciones, a funciones SECURITY
-- DEFINER (has_any_role, is_docente_only, can_edit, user_colegio_id) y a subconsultas sobre cursos
-- y schedule_slots que a su vez llaman a my_docente_id() por cada bloque horario. PostgreSQL no
-- puede integrar esas funciones en el plan, así que el costo crece como filas × bloques × llamadas.
-- En producción (2026-12-15) un docente sin notas tardaba 8,2 s en leer calificaciones (supera el
-- statement_timeout de 8 s) y un docente con notas 3,7 s.
--
-- Solución: el contexto del usuario se calcula UNA vez por consulta (InitPlan, «(select f())») y
-- cada fila solo se compara contra arreglos:
--   * private.is_superadmin(uid)              → igual que antes (ahora una sola vez).
--   * calif_rls.colegios_con_rol()            → colegios c con private.has_any_role(uid, c).
--   * calif_rls.colegios_lectura_total()      → colegios c con has_any_role y NOT is_docente_only.
--   * calif_rls.colegios_edicion()            → colegios c con private.can_edit(uid, c).
--   * calif_rls.claves_jefatura()             → «curso|colegio» de los cursos donde soy profesor jefe.
--   * calif_rls.claves_slot_curso()           → «curso|asignatura|colegio» de mis bloques cuyo
--                                               colegio coincide con el del curso.
--   * calif_rls.claves_slot_curso_cruzado()   → lo mismo para bloques cuyo colegio NO coincide con el
--                                               del curso (dato inconsistente: hoy 0 en producción).
--   * calif_rls.claves_slot_propio()          → «colegio|curso|asignatura» de mis bloques.
--
-- Visibilidad de cursos y bloques. Las subconsultas originales leían cursos y schedule_slots con el
-- RLS del usuario. Para bloques y cursos del MISMO colegio K, con has_any_role(uid, K) (que ambas
-- políticas exigen), ese RLS deja ver siempre la fila: members_select_schedule_slots acepta el bloque
-- porque soy su docente/asistente, y members_select_cursos acepta el curso por ese mismo bloque o
-- porque soy su profesor jefe. Por eso esas claves se calculan con SECURITY DEFINER sin cambiar el
-- resultado. En la rama de escritura se agrega «colegio ∈ colegios_con_rol()», que es exactamente la
-- condición de visibilidad del bloque. El único caso no cubierto (bloque de un colegio en un curso de
-- otro) se resuelve con claves_slot_curso_cruzado(), SECURITY INVOKER: lee cursos y schedule_slots
-- CON el RLS del usuario como antes, y solo si la cuenta tiene algún bloque así.
-- Demostración completa: pruebas/sql/calificaciones/LEEME.md.
--
-- Solo se reemplaza el texto USING / WITH CHECK de esas 2 políticas (ALTER POLICY): nombre, tabla,
-- comando, roles y tipo no cambian; no se borra ni se crea ninguna política; las 4 políticas
-- restrictivas (c1_*) no se tocan. No se modifican datos.
--
-- Guardas: aborta sin cambios si calif_rls ya existe, si alguna de las 2 políticas o de las
-- funciones de las que depende la equivalencia no es exactamente la de producción, o si una cuenta
-- tiene más de una ficha docente en el mismo colegio (my_docente_id usa LIMIT 1).
--
-- Rollback: supabase/rollback/rendimiento_rls_calificaciones_down.sql

begin;
set local lock_timeout = '5s';        -- ALTER POLICY toma un bloqueo exclusivo breve sobre calificaciones
set local statement_timeout = '60s';

do $$
declare
  v record;
begin
  if to_regnamespace('calif_rls') is not null then
    raise exception 'calif_rls ya existe: la migración parece aplicada';
  end if;

  -- Las 2 políticas a reescribir deben ser exactamente las de producción (texto tras 20261215140000).
  for v in
    select * from (values
      ('members_select_calificaciones', 'PERMISSIVE', 'SELECT', '3cd34dc3480b5adb1825596caaf26a50', null::text),
      ('write_calificaciones',          'PERMISSIVE', 'ALL',    '59cf856647805bbbcd27437a5a49b07e', '59cf856647805bbbcd27437a5a49b07e')
    ) as t(nombre, tipo, cmd, md5_using, md5_check)
  loop
    if not exists (
      select 1 from pg_policies p
       where p.schemaname = 'public' and p.tablename = 'calificaciones' and p.policyname = v.nombre
         and p.permissive = v.tipo and p.cmd = v.cmd and p.roles = array['authenticated']::name[]
         and md5(p.qual) = v.md5_using
         and md5(p.with_check) is not distinct from v.md5_check)
    then
      raise exception 'la política % de calificaciones no es la versión esperada: no se aplica nada', v.nombre;
    end if;
  end loop;

  -- Funciones cuya semántica se replica: deben ser exactamente las de producción (md5 de prosrc).
  for v in
    select * from (values
      ('private.is_superadmin(uuid)',          'c986902cab607d08de62ccc919a3118f'),
      ('private.has_any_role(uuid,uuid)',      'a7e9d94e7085f43a7ea8d50aab1c012e'),
      ('private.is_docente_only(uuid,uuid)',   'fcbdbbbd9f83593c07e3071327e3d9b6'),
      ('private.can_edit(uuid,uuid)',          '4308af315d117bf1e58b7c0fdb5f4670'),
      ('private.my_docente_id(uuid,uuid)',     '2e3481755a953bd4b485bccd78361d44'),
      ('private.user_colegio_id(uuid)',        '9714c9758d88085f5ea4b3918d923ace'),
      ('public.user_colegio_id(uuid)',         '5b039d5ddf55300b3100fa14ae20e45c')
    ) as t(firma, md5_src)
  loop
    if to_regprocedure(v.firma) is null
       or (select md5(prosrc) from pg_proc where oid = to_regprocedure(v.firma)) <> v.md5_src then
      raise exception 'la función % no es la versión esperada: no se aplica nada', v.firma;
    end if;
  end loop;

  -- my_docente_id() devuelve LA ficha de la cuenta en el colegio (LIMIT 1); la equivalencia exige
  -- que haya a lo sumo una, como garantiza el índice único parcial de producción.
  if not exists (
    select 1 from pg_index x join pg_class i on i.oid = x.indexrelid
     where x.indrelid = 'public.docentes'::regclass and x.indisunique and x.indisvalid
       and i.relname = 'docentes_user_id_colegio_unique')
  then
    raise exception 'falta el índice único docentes_user_id_colegio_unique: no se aplica nada';
  end if;
  if exists (select 1 from public.docentes where user_id is not null
              group by colegio_id, user_id having count(*) > 1) then
    raise exception 'hay cuentas con más de una ficha docente en un colegio: no se aplica nada';
  end if;
end $$;

create schema calif_rls;
revoke all on schema calif_rls from public;
-- USAGE es necesario porque claves_slot_curso_cruzado() (INVOKER) se ejecuta como el usuario y
-- llama a otras funciones de calif_rls. El esquema no está expuesto por la API (PostgREST: public, graphql_public).
grant usage on schema calif_rls to authenticated;

-- Fichas docentes de la cuenta (a lo sumo una por colegio). Equivale a private.my_docente_id(uid, c)
-- para todo colegio c. DEFINER, como my_docente_id: el docente no necesita leer la tabla docentes.
create function calif_rls.mis_docentes()
returns table (colegio_id uuid, docente_id uuid)
language sql stable security definer set search_path to '' as $$
  select d.colegio_id, d.id from public.docentes d where d.user_id = auth.uid()
$$;

-- Colegios c con private.has_any_role(uid, c) (sin la rama superadmin, que la política evalúa aparte).
create function calif_rls.colegios_con_rol()
returns uuid[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid() and ur.colegio_id is not null
    and private.has_any_role(auth.uid(), ur.colegio_id)
$$;

-- Colegios c con has_any_role(uid, c) AND NOT is_docente_only(uid, c): lectura de todo el colegio.
create function calif_rls.colegios_lectura_total()
returns uuid[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid() and ur.colegio_id is not null
    and private.has_any_role(auth.uid(), ur.colegio_id)
    and not private.is_docente_only(auth.uid(), ur.colegio_id)
$$;

-- Colegios c con private.can_edit(uid, c) (sin la rama superadmin).
create function calif_rls.colegios_edicion()
returns uuid[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid() and ur.colegio_id is not null
    and private.can_edit(auth.uid(), ur.colegio_id)
$$;

-- Cursos donde la cuenta es profesor jefe: «curso|colegio del curso». Equivale a
-- «c.prof_jefe_id = my_docente_id(uid, c.colegio_id)»; con has_any_role(uid, c.colegio_id), que la
-- política exige, members_select_cursos deja ver ese curso, así que leerlo sin RLS no cambia nada.
create function calif_rls.claves_jefatura()
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct c.id::text || '|' || c.colegio_id::text), '{}'::text[])
  from calif_rls.mis_docentes() d
  join public.cursos c on c.colegio_id = d.colegio_id and c.prof_jefe_id = d.docente_id
$$;

-- Bloques donde la cuenta es docente o asistente (según su ficha en el colegio del bloque) y cuyo
-- colegio es el del curso: «curso|asignatura|colegio». Con has_any_role(uid, colegio), el RLS de
-- schedule_slots y de cursos deja ver ambos (ver el encabezado), así que se leen sin RLS.
create function calif_rls.claves_slot_curso()
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct c.id::text || '|' || s.asignatura_id::text || '|' || c.colegio_id::text), '{}'::text[])
  from calif_rls.mis_docentes() d
  join public.schedule_slots s
    on s.colegio_id = d.colegio_id and (s.docente_id = d.docente_id or s.asistente_id = d.docente_id)
  join public.cursos c on c.id = s.curso_id and c.colegio_id = s.colegio_id
  where s.asignatura_id is not null
$$;

-- ¿Tiene la cuenta algún bloque propio cuyo colegio NO es el del curso? (dato inconsistente)
create function calif_rls.tiene_bloques_cruzados()
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1
    from calif_rls.mis_docentes() d
    join public.schedule_slots s
      on s.colegio_id = d.colegio_id and (s.docente_id = d.docente_id or s.asistente_id = d.docente_id)
    join public.cursos c on c.id = s.curso_id and c.colegio_id <> s.colegio_id
    where s.asignatura_id is not null)
$$;

-- Para esos bloques no hay garantía de visibilidad, así que se evalúa EXACTAMENTE como la subconsulta
-- original: SECURITY INVOKER, leyendo cursos y schedule_slots con el RLS del usuario. Solo se ejecuta
-- si la cuenta tiene algún bloque cruzado; si no, devuelve el arreglo vacío sin leer nada.
create function calif_rls.claves_slot_curso_cruzado()
returns text[] language plpgsql stable security invoker set search_path to '' as $$
begin
  if not calif_rls.tiene_bloques_cruzados() then
    return '{}'::text[];
  end if;
  return (
    select coalesce(array_agg(distinct c.id::text || '|' || s.asignatura_id::text || '|' || c.colegio_id::text), '{}'::text[])
    from calif_rls.mis_docentes() d
    join public.schedule_slots s
      on s.colegio_id = d.colegio_id and (s.docente_id = d.docente_id or s.asistente_id = d.docente_id)
    join public.cursos c on c.id = s.curso_id and c.colegio_id <> s.colegio_id
    where s.asignatura_id is not null);
end $$;

-- Bloques donde la cuenta es docente o asistente: «colegio del bloque|curso|asignatura». La política
-- lo combina con «colegio ∈ colegios_con_rol()», la condición exacta para que el RLS de
-- schedule_slots deje ver el bloque, así que se lee sin RLS.
create function calif_rls.claves_slot_propio()
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct s.colegio_id::text || '|' || s.curso_id::text || '|' || s.asignatura_id::text), '{}'::text[])
  from calif_rls.mis_docentes() d
  join public.schedule_slots s
    on s.colegio_id = d.colegio_id and (s.docente_id = d.docente_id or s.asistente_id = d.docente_id)
  where s.asignatura_id is not null
$$;

revoke all on all functions in schema calif_rls from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all functions in schema calif_rls from anon';
    execute 'revoke all on schema calif_rls from anon';
  end if;
end $$;
grant execute on all functions in schema calif_rls to authenticated;

-- Original: has_any_role(c) AND (NOT is_docente_only(c) OR jefatura OR bloque en el curso).
alter policy members_select_calificaciones on public.calificaciones
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_lectura_total())::uuid[])
    or (colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
        and ((curso_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_jefatura())::text[])
             or (curso_id::text || '|' || asignatura_id::text || '|' || colegio_id::text)
                  = any ((select calif_rls.claves_slot_curso())::text[])
             or (curso_id::text || '|' || asignatura_id::text || '|' || colegio_id::text)
                  = any ((select calif_rls.claves_slot_curso_cruzado())::text[])))
  );

-- Original: can_edit(c) OR (c = user_colegio_id(uid) AND bloque propio visible en colegio|curso|asignatura).
alter policy write_calificaciones on public.calificaciones
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[])
    or (colegio_id = (select private.user_colegio_id((select auth.uid())))
        and colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
        and (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
              = any ((select calif_rls.claves_slot_propio())::text[]))
  )
  with check (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[])
    or (colegio_id = (select private.user_colegio_id((select auth.uid())))
        and colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
        and (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
              = any ((select calif_rls.claves_slot_propio())::text[]))
  );

-- Verificación final: mismas 6 políticas en calificaciones (nombre, tipo, comando, roles); las 4
-- restrictivas intactas; las 2 reescritas usan calif_rls.
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones') <> 6 then
    raise exception 'calificaciones no quedó con 6 políticas';
  end if;
  if (select string_agg(policyname || ':' || permissive || ':' || cmd || ':' || md5(coalesce(qual, '')) || ':' || md5(coalesce(with_check, '')), ',' order by policyname)
        from pg_policies where schemaname = 'public' and tablename = 'calificaciones' and policyname like 'c1\_%')
     <> 'c1_familia_lectura:RESTRICTIVE:SELECT:ba56d5893af182a1468e995d85517fe3:d41d8cd98f00b204e9800998ecf8427e,'
     || 'c1_viewer_sin_alta:RESTRICTIVE:INSERT:d41d8cd98f00b204e9800998ecf8427e:e338745c1972431455946542ec3b3337,'
     || 'c1_viewer_sin_borrado:RESTRICTIVE:DELETE:e338745c1972431455946542ec3b3337:d41d8cd98f00b204e9800998ecf8427e,'
     || 'c1_viewer_sin_modificacion:RESTRICTIVE:UPDATE:e338745c1972431455946542ec3b3337:e338745c1972431455946542ec3b3337' then
    raise exception 'las políticas restrictivas de calificaciones cambiaron';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones'
         and policyname in ('members_select_calificaciones', 'write_calificaciones')
         and permissive = 'PERMISSIVE' and roles = array['authenticated']::name[]
         and qual like '%calif_rls.%' and (cmd = 'SELECT' or with_check like '%calif_rls.%')) <> 2 then
    raise exception 'las políticas reescritas no quedaron como se esperaba';
  end if;
  raise notice 'calif_rls: 2 políticas de calificaciones reescritas, 4 restrictivas intactas';
end $$;

commit;
