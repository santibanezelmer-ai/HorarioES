-- Réplica local del dominio de calificaciones (se carga DESPUÉS de la réplica de matrícula, que ya
-- trae auth, private.*, c1_rls, matricula_priv, colegios, user_roles, profiles, cursos, alumnos,
-- docentes y la cadena real de migraciones hasta 20261215140000).
--
-- Todo lo de este archivo se copió del catálogo de producción con SELECT de solo lectura
-- (pg_get_functiondef, pg_policies, pg_attribute, pg_constraint, pg_indexes) el 2026-12-15.
-- correr.sh compara md5(prosrc) de cada función y md5 del texto de cada política con
-- huellas-produccion.txt: si algo difiere, la réplica no sirve y las pruebas se detienen.

-- Trigger de updated_at con el cuerpo exacto de producción (la réplica de matrícula trae uno equivalente).
create or replace function public.update_updated_at_column() returns trigger language plpgsql
  set search_path to 'public' as E'\r\nBEGIN\r\n  NEW.updated_at = now();\r\n  RETURN NEW;\r\nEND;\r\n';

-- Funciones de private que faltan en la réplica de matrícula (cuerpos exactos, con \r\n) -------------
create function private.is_docente_only(_user_id uuid, _colegio_id uuid) returns boolean
  language sql stable security definer set search_path to 'public' as
E'\r\n  SELECT EXISTS (\r\n    SELECT 1\r\n    FROM public.user_roles\r\n    WHERE user_id = _user_id\r\n      AND colegio_id = _colegio_id\r\n      AND role = ''docente''\r\n  ) AND NOT (\r\n    private.is_superadmin(_user_id)\r\n    OR EXISTS (\r\n      SELECT 1\r\n      FROM public.user_roles\r\n      WHERE user_id = _user_id\r\n        AND colegio_id = _colegio_id\r\n        AND role IN (''admin'',''utp'',''editor'',''viewer'')\r\n    )\r\n  )\r\n';
create function private.my_docente_id(_user_id uuid, _colegio_id uuid) returns uuid
  language sql stable security definer set search_path to 'public' as
E'\r\n  SELECT id\r\n  FROM public.docentes\r\n  WHERE colegio_id = _colegio_id\r\n    AND user_id = _user_id\r\n  LIMIT 1\r\n';
grant execute on function private.is_docente_only(uuid, uuid), private.my_docente_id(uuid, uuid) to authenticated;

-- Tablas (columnas, defaults, restricciones e índices de producción) ------------------------------
create table public.asignaturas (
  id uuid not null default gen_random_uuid() primary key,
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  nombre text not null, color text not null default '#4f8ef7'::text,
  ciclos text[] not null default array['prebásica'::text, '1er ciclo'::text, '2do ciclo'::text],
  orden integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.schedule_slots (
  id uuid not null default gen_random_uuid() primary key,
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  curso_id uuid not null references public.cursos(id) on delete cascade,
  dia integer not null check (dia >= 0 and dia <= 6), slot integer not null check (slot >= 0),
  asignatura_id uuid references public.asignaturas(id) on delete set null,
  docente_id uuid references public.docentes(id) on delete set null,
  asistente_id uuid references public.docentes(id) on delete set null,
  espacio_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (curso_id, dia, slot));
create table public.calificaciones (
  id uuid not null default gen_random_uuid() primary key,
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  curso_id uuid not null references public.cursos(id),
  alumno_id uuid not null references public.alumnos(id),
  asignatura_id uuid not null references public.asignaturas(id),
  nota numeric(3,1) not null check (nota >= 1.0 and nota <= 7.0),
  descripcion text, fecha date not null default current_date, registrado_por uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  ponderacion numeric not null default 1 check (ponderacion > 0::numeric));
create table public.reemplazantes (
  id uuid not null default gen_random_uuid() primary key,
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  docente_id uuid not null references public.docentes(id) on delete cascade,
  titular_id uuid references public.docentes(id) on delete set null,
  fecha_inicio date not null, fecha_fin date not null, asignaturas jsonb not null default '{}'::jsonb,
  observaciones text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create index idx_calif_alumno on public.calificaciones (alumno_id);
create index idx_calif_curso_asig on public.calificaciones (curso_id, asignatura_id);
create index idx_calificaciones_asignatura_id on public.calificaciones (asignatura_id);
create index idx_calificaciones_colegio_id on public.calificaciones (colegio_id);
create index idx_schedule_slots_asignatura_id on public.schedule_slots (asignatura_id);
create index idx_schedule_slots_asistente_id on public.schedule_slots (asistente_id);
create index idx_schedule_slots_espacio_id on public.schedule_slots (espacio_id);
create index idx_slots_colegio on public.schedule_slots (colegio_id);
create index idx_slots_curso on public.schedule_slots (curso_id);
create index idx_slots_docente on public.schedule_slots (docente_id);
create index if not exists idx_cursos_colegio on public.cursos (colegio_id);
create index if not exists idx_cursos_prof_jefe_id on public.cursos (prof_jefe_id);
create index if not exists idx_docentes_colegio on public.docentes (colegio_id);
create index if not exists idx_user_roles_user on public.user_roles (user_id);
create index if not exists idx_user_roles_colegio on public.user_roles (colegio_id);

create trigger trg_asignaturas_updated before update on public.asignaturas for each row execute function update_updated_at_column();
create trigger trg_slots_updated before update on public.schedule_slots for each row execute function update_updated_at_column();
create trigger trg_reemp_updated before update on public.reemplazantes for each row execute function update_updated_at_column();
create trigger trg_calif_updated before update on public.calificaciones for each row execute function update_updated_at_column();

grant select, insert, update, delete on public.asignaturas, public.schedule_slots, public.calificaciones,
  public.reemplazantes to authenticated;
grant all on public.asignaturas, public.schedule_slots, public.calificaciones, public.reemplazantes to service_role;
alter table public.asignaturas enable row level security;
alter table public.schedule_slots enable row level security;
alter table public.calificaciones enable row level security;
alter table public.reemplazantes enable row level security;
alter table public.cursos enable row level security;

-- c2_rls (reemplazos): cuerpos exactos de producción -----------------------------------------------
create schema c2_rls;
revoke all on schema c2_rls from public;
create function c2_rls.c2_asignaturas_reemplazo(_a jsonb) returns uuid[] language sql immutable
  set search_path to '' as $function$
  select case
    when _a is null or jsonb_typeof(_a) = 'null' or _a = '[]'::jsonb or _a = '{}'::jsonb then null
    when jsonb_typeof(_a) = 'array'
         and not exists (select 1 from jsonb_array_elements(_a) e
                         where jsonb_typeof(e) <> 'string'
                            or (e #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      then (select array_agg(distinct (e #>> '{}')::uuid) from jsonb_array_elements(_a) e)
    else '{}'::uuid[]
  end
$function$;
create function c2_rls.c2_colegios_docente_solo() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  select coalesce(array_agg(distinct ur.colegio_id), '{}'::uuid[])
  from public.user_roles ur
  where ur.user_id = auth.uid()
    and ur.role = 'docente'
    and ur.colegio_id is not null
    and not public.is_superadmin(auth.uid())
    and not exists (select 1 from public.user_roles g
                    where g.user_id = ur.user_id and g.colegio_id = ur.colegio_id
                      and g.role in ('admin', 'direccion', 'inspectoria', 'utp', 'editor'))
$function$;
create function c2_rls.c2_slots_reemplazo() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  with yo as (
    select d.id, d.colegio_id from public.docentes d
    where d.user_id = auth.uid() and d.colegio_id = any (c2_rls.c2_colegios_docente_solo())
  ),
  vig as (
    select r.titular_id, r.colegio_id, c2_rls.c2_asignaturas_reemplazo(r.asignaturas::jsonb) asig
    from yo
    join public.reemplazantes r on r.docente_id = yo.id and r.colegio_id = yo.colegio_id
    join public.docentes t on t.id = r.titular_id and t.colegio_id = r.colegio_id and t.id <> yo.id
    where (now() at time zone 'America/Santiago')::date between r.fecha_inicio and r.fecha_fin
  )
  select coalesce(array_agg(distinct s.id), '{}'::uuid[])
  from vig join public.schedule_slots s
    on s.colegio_id = vig.colegio_id
   and (s.docente_id = vig.titular_id or s.asistente_id = vig.titular_id)
   and (vig.asig is null or s.asignatura_id = any (vig.asig))
$function$;
create function c2_rls.c2_cursos_reemplazo() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  with yo as (
    select d.id, d.colegio_id from public.docentes d
    where d.user_id = auth.uid() and d.colegio_id = any (c2_rls.c2_colegios_docente_solo())
  )
  select coalesce(array_agg(distinct x.curso_id), '{}'::uuid[]) from (
    select s.curso_id from public.schedule_slots s where s.id = any (c2_rls.c2_slots_reemplazo())
    union
    select c.id from yo
    join public.reemplazantes r on r.docente_id = yo.id and r.colegio_id = yo.colegio_id
    join public.docentes t on t.id = r.titular_id and t.colegio_id = r.colegio_id and t.id <> yo.id
    join public.cursos c on c.colegio_id = r.colegio_id and c.prof_jefe_id = r.titular_id
    where (now() at time zone 'America/Santiago')::date between r.fecha_inicio and r.fecha_fin
      and c2_rls.c2_asignaturas_reemplazo(r.asignaturas::jsonb) is null
  ) x
$function$;
create function c2_rls.c2_mis_cursos_docente() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  with yo as (
    select d.id, d.colegio_id from public.docentes d
    where d.user_id = auth.uid() and d.colegio_id = any (c2_rls.c2_colegios_docente_solo())
  )
  select coalesce(array_agg(distinct x.curso_id), '{}'::uuid[]) from (
    select s.curso_id from yo join public.schedule_slots s
      on s.colegio_id = yo.colegio_id and (s.docente_id = yo.id or s.asistente_id = yo.id)
    union
    select c.id from yo join public.cursos c on c.colegio_id = yo.colegio_id and c.prof_jefe_id = yo.id
    union
    select unnest(c2_rls.c2_cursos_reemplazo())
  ) x
$function$;
create function c2_rls.c2_mis_alumnos_docente() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  select coalesce(array_agg(a.id), '{}'::uuid[]) from public.alumnos a
  where a.curso_id = any (c2_rls.c2_mis_cursos_docente())
    and a.colegio_id = any (c2_rls.c2_colegios_docente_solo())
$function$;
create function c2_rls.c2_alumnos_reemplazo() returns uuid[] language sql stable security definer
  set search_path to '' as $function$
  select coalesce(array_agg(a.id), '{}'::uuid[]) from public.alumnos a
  where a.curso_id = any (c2_rls.c2_cursos_reemplazo())
    and a.colegio_id = any (c2_rls.c2_colegios_docente_solo())
$function$;
revoke all on all functions in schema c2_rls from public;
grant execute on function c2_rls.c2_cursos_reemplazo(), c2_rls.c2_slots_reemplazo() to authenticated;

-- Políticas de cursos, schedule_slots y calificaciones: texto exacto de producción ----------------
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'cursos' loop
    execute format('drop policy %I on public.cursos', p.policyname);
  end loop;
end $$;

create policy c1_viewer_sin_alta on public.cursos as restrictive for insert to authenticated
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_borrado on public.cursos as restrictive for delete to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_modificacion on public.cursos as restrictive for update to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)))
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c2_reemplazo_cursos on public.cursos for select to authenticated
  using ((id = ANY (( SELECT c2_rls.c2_cursos_reemplazo() AS c2_cursos_reemplazo)::uuid[])));
create policy cursos_ficha_asignada on public.cursos for select to authenticated
  using (matricula_priv.es_curso_de_ficha_asignada(id, colegio_id));
create policy editors_delete_cursos on public.cursos for delete to authenticated
  using (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy editors_insert_cursos on public.cursos for insert to authenticated
  with check (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy editors_update_cursos on public.cursos for update to authenticated
  using (private.can_edit(( SELECT auth.uid() AS uid), colegio_id))
  with check (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy members_select_cursos on public.cursos for select to authenticated
  using ((private.has_any_role(( SELECT auth.uid() AS uid), colegio_id) AND ((NOT private.is_docente_only(( SELECT auth.uid() AS uid), colegio_id)) OR (prof_jefe_id = private.my_docente_id(( SELECT auth.uid() AS uid), colegio_id)) OR (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.curso_id = cursos.id) AND (s.colegio_id = cursos.colegio_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))));

create policy c1_viewer_sin_alta on public.schedule_slots as restrictive for insert to authenticated
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_borrado on public.schedule_slots as restrictive for delete to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_modificacion on public.schedule_slots as restrictive for update to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)))
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c2_reemplazo_horario on public.schedule_slots for select to authenticated
  using ((id = ANY (( SELECT c2_rls.c2_slots_reemplazo() AS c2_slots_reemplazo)::uuid[])));
create policy editors_delete_schedule_slots on public.schedule_slots for delete to authenticated
  using (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy editors_insert_schedule_slots on public.schedule_slots for insert to authenticated
  with check (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy editors_update_schedule_slots on public.schedule_slots for update to authenticated
  using (private.can_edit(( SELECT auth.uid() AS uid), colegio_id))
  with check (private.can_edit(( SELECT auth.uid() AS uid), colegio_id));
create policy members_select_schedule_slots on public.schedule_slots for select to authenticated
  using ((private.has_any_role(( SELECT auth.uid() AS uid), colegio_id) AND ((NOT private.is_docente_only(( SELECT auth.uid() AS uid), colegio_id)) OR (docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), colegio_id)) OR (asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), colegio_id)))));

create policy c1_familia_lectura on public.calificaciones as restrictive for select to authenticated
  using (((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_viewer_familiar() AS c1_colegios_viewer_familiar)::uuid[])), false)) OR (alumno_id = ANY (( SELECT c1_rls.c1_mis_alumnos() AS c1_mis_alumnos)::uuid[]))));
create policy c1_viewer_sin_alta on public.calificaciones as restrictive for insert to authenticated
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_borrado on public.calificaciones as restrictive for delete to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy c1_viewer_sin_modificacion on public.calificaciones as restrictive for update to authenticated
  using ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)))
  with check ((NOT COALESCE((colegio_id = ANY (( SELECT c1_rls.c1_colegios_solo_viewer() AS c1_colegios_solo_viewer)::uuid[])), false)));
create policy members_select_calificaciones on public.calificaciones for select to authenticated
  using ((private.has_any_role(( SELECT auth.uid() AS uid), colegio_id) AND ((NOT private.is_docente_only(( SELECT auth.uid() AS uid), colegio_id)) OR (EXISTS ( SELECT 1
   FROM cursos c
  WHERE ((c.id = calificaciones.curso_id) AND (c.colegio_id = calificaciones.colegio_id) AND ((c.prof_jefe_id = private.my_docente_id(( SELECT auth.uid() AS uid), c.colegio_id)) OR (EXISTS ( SELECT 1
           FROM schedule_slots s
          WHERE ((s.curso_id = c.id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))))))));
create policy write_calificaciones on public.calificaciones for all to authenticated
  using ((private.can_edit(( SELECT auth.uid() AS uid), colegio_id) OR ((colegio_id = private.user_colegio_id(( SELECT auth.uid() AS uid))) AND (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.colegio_id = calificaciones.colegio_id) AND (s.curso_id = calificaciones.curso_id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))))
  with check ((private.can_edit(( SELECT auth.uid() AS uid), colegio_id) OR ((colegio_id = private.user_colegio_id(( SELECT auth.uid() AS uid))) AND (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.colegio_id = calificaciones.colegio_id) AND (s.curso_id = calificaciones.curso_id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))));
