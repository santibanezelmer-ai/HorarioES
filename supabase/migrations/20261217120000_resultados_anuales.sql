-- Resultados anuales históricos por estudiante (promedio final y % de asistencia según el acta
-- oficial de calificaciones finales y promoción).
--
-- · Tablas independientes: ningún cálculo de notas, promedios, asistencia, matrícula, indicadores
--   ni informes las lee. No tienen triggers sobre otras tablas ni las modifican.
-- · NO se agregan filas a public.alumnos ni a public.cursos: los estudiantes que figuran en un acta
--   pero no existen en el sistema (PIE Opción 4, adultos) quedan en public.estudiantes_historicos,
--   un registro solo histórico que no aparece en listas de curso, asistencia, calificaciones,
--   estadísticas ni reportes.
-- · Educación de adultos se clasifica con modalidad = 'adultos' y su nivel según el acta; no se
--   usa ni se modifica el tipo nivel_curso (prebásica / 1er ciclo / 2do ciclo).
-- · Identificación: (colegio, año escolar, estudiante) es único, tanto para estudiantes del
--   sistema como para estudiantes históricos.
-- · Se guardan el curso actual del estudiante (curso_actual_id) y el curso según el acta
--   (curso_acta_id + nivel_acta), que pueden ser distintos.
-- · Sin RUT, notas por asignatura, asistencia diaria ni observaciones.
-- · Lectura: superadmin, roles no docentes del colegio (admin, UTP, dirección, inspectoría,
--   editor, visualizador) y el profesor jefe del curso actual o del curso del acta. Las familias
--   solo ven a sus propios estudiantes y nunca el registro histórico. Escritura: ninguna desde la
--   aplicación (solo cargas administrativas con el rol del servidor).
-- Rollback: supabase/rollback/resultados_anuales_down.sql

do $$
begin
  if to_regclass('public.resultados_anuales') is not null
     or to_regclass('public.estudiantes_historicos') is not null then
    raise exception 'resultados_anuales / estudiantes_historicos ya existen: la migración no se aplica dos veces';
  end if;
  if to_regprocedure('calif_rls.colegios_lectura_total()') is null
     or to_regprocedure('calif_rls.colegios_con_rol()') is null
     or to_regprocedure('calif_rls.claves_jefatura()') is null
     or to_regprocedure('private.is_superadmin(uuid)') is null
     or to_regprocedure('c1_rls.c1_colegios_viewer_familiar()') is null
     or to_regprocedure('c1_rls.c1_mis_alumnos()') is null then
    raise exception 'Faltan funciones de seguridad esperadas (calif_rls / private / c1_rls): no se aplica';
  end if;
end $$;

-- ── Registro histórico de estudiantes que no existen en el sistema ──────────────────────────────
create table public.estudiantes_historicos (
  id          uuid primary key default gen_random_uuid(),
  colegio_id  uuid not null references public.colegios(id) on delete restrict,
  nombres     text not null check (length(btrim(nombres)) between 1 and 120),
  apellidos   text not null check (length(btrim(apellidos)) between 1 and 120),
  modalidad   text not null check (modalidad in ('basica_regular', 'pie_opcion_4', 'adultos')),
  created_at  timestamptz not null default now()
);
create unique index estudiantes_historicos_unico
  on public.estudiantes_historicos (colegio_id, lower(apellidos), lower(nombres));

comment on table public.estudiantes_historicos is
  'Estudiantes que figuran en actas históricas pero no en public.alumnos. Solo para resultados_anuales: no participan en cursos, asistencia, calificaciones, matrícula ni estadísticas.';

-- ── Resultados anuales ──────────────────────────────────────────────────────────────────────────
create table public.resultados_anuales (
  id                      uuid primary key default gen_random_uuid(),
  colegio_id              uuid not null references public.colegios(id) on delete restrict,
  anio_escolar            smallint not null check (anio_escolar between 2000 and 2100),
  -- Exactamente uno: estudiante del sistema o estudiante histórico.
  alumno_id               uuid references public.alumnos(id) on delete restrict,
  estudiante_historico_id uuid references public.estudiantes_historicos(id) on delete restrict,
  -- Curso del estudiante en el sistema al registrar el resultado (solo estudiantes del sistema).
  curso_actual_id         uuid references public.cursos(id) on delete restrict,
  -- Curso del sistema que corresponde al acta (NULL en adultos: no hay curso en el sistema).
  curso_acta_id           uuid references public.cursos(id) on delete restrict,
  nivel_acta              text not null check (length(btrim(nivel_acta)) between 1 and 80),
  modalidad               text not null check (modalidad in ('basica_regular', 'pie_opcion_4', 'adultos')),
  nombre_acta             text not null check (length(btrim(nombre_acta)) between 1 and 200),
  -- NULL = el acta no informa el dato (p. ej. estudiante retirado). Nunca se completa con supuestos.
  promedio_final          numeric(2,1) check (promedio_final between 1.0 and 7.0),
  asistencia_pct          smallint check (asistencia_pct between 0 and 100),
  documento_origen        text not null check (length(btrim(documento_origen)) between 1 and 200),
  created_at              timestamptz not null default now(),
  constraint resultados_anuales_un_estudiante check (num_nonnulls(alumno_id, estudiante_historico_id) = 1),
  constraint resultados_anuales_curso_actual check ((alumno_id is null) = (curso_actual_id is null)),
  constraint resultados_anuales_curso_acta check ((modalidad = 'adultos') = (curso_acta_id is null)),
  constraint resultados_anuales_unico unique (colegio_id, anio_escolar, alumno_id),
  constraint resultados_anuales_unico_historico unique (colegio_id, anio_escolar, estudiante_historico_id)
);

comment on table public.resultados_anuales is
  'Resultado anual histórico por estudiante según el acta oficial (promedio final y % de asistencia). Independiente de calificaciones, asistencias y estadísticas.';
comment on column public.resultados_anuales.curso_actual_id is 'Curso del estudiante en el sistema al registrar el resultado (NULL si es estudiante histórico).';
comment on column public.resultados_anuales.curso_acta_id is 'Curso del sistema que corresponde al acta (NULL en educación de adultos).';
comment on column public.resultados_anuales.nivel_acta is 'Curso o nivel tal como figura en el acta (p. ej. «3° Básico», «1er nivel (1° y 2° medio)»).';
comment on column public.resultados_anuales.modalidad is 'basica_regular, pie_opcion_4 o adultos.';
comment on column public.resultados_anuales.promedio_final is 'Columna «Prom» del acta; NULL si el acta no lo informa.';
comment on column public.resultados_anuales.asistencia_pct is 'Columna «%» del acta; NULL si el acta no lo informa.';

create index resultados_anuales_alumno_idx on public.resultados_anuales (alumno_id);
create index resultados_anuales_historico_idx on public.resultados_anuales (estudiante_historico_id);
create index resultados_anuales_curso_actual_idx on public.resultados_anuales (curso_actual_id);
create index resultados_anuales_curso_acta_idx on public.resultados_anuales (curso_acta_id);

-- Coherencia de colegio: estudiante y cursos deben pertenecer al colegio del resultado.
create or replace function private.resultados_anuales_coherencia()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.alumno_id is not null
     and not exists (select 1 from public.alumnos a where a.id = new.alumno_id and a.colegio_id = new.colegio_id) then
    raise exception 'El estudiante no pertenece al colegio del resultado';
  end if;
  if new.estudiante_historico_id is not null
     and not exists (select 1 from public.estudiantes_historicos h
                     where h.id = new.estudiante_historico_id and h.colegio_id = new.colegio_id) then
    raise exception 'El estudiante histórico no pertenece al colegio del resultado';
  end if;
  if (new.curso_actual_id is not null
      and not exists (select 1 from public.cursos c where c.id = new.curso_actual_id and c.colegio_id = new.colegio_id))
     or (new.curso_acta_id is not null
      and not exists (select 1 from public.cursos c where c.id = new.curso_acta_id and c.colegio_id = new.colegio_id)) then
    raise exception 'El curso no pertenece al colegio del resultado';
  end if;
  return new;
end $$;
revoke all on function private.resultados_anuales_coherencia() from public, anon, authenticated;

create trigger trg_resultados_anuales_coherencia
  before insert or update on public.resultados_anuales
  for each row execute function private.resultados_anuales_coherencia();

-- ── Privilegios: la aplicación solo puede leer (las políticas deciden qué filas) ─────────────────
revoke all on public.resultados_anuales, public.estudiantes_historicos from public, anon, authenticated;
grant select on public.resultados_anuales, public.estudiantes_historicos to authenticated;
grant all on public.resultados_anuales, public.estudiantes_historicos to service_role;

alter table public.resultados_anuales enable row level security;
alter table public.estudiantes_historicos enable row level security;

-- Superadmin, roles no docentes del colegio, o profesor jefe del curso actual o del curso del acta.
create policy members_select_resultados_anuales on public.resultados_anuales
  as permissive for select to authenticated
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_lectura_total())::uuid[])
    or (
      colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
      and (
        (curso_actual_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_jefatura())::text[])
        or (curso_acta_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_jefatura())::text[])
      )
    )
  );

-- Familias (viewer con correo de apoderado): solo sus propios estudiantes, igual que calificaciones.
-- Un resultado de estudiante histórico (alumno_id NULL) nunca es visible para una familia.
create policy c1_familia_lectura on public.resultados_anuales
  as restrictive for select to authenticated
  using (
    not coalesce(colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar())::uuid[]), false)
    or alumno_id = any ((select c1_rls.c1_mis_alumnos())::uuid[])
  );

-- Registro histórico: mismos lectores; el profesor jefe solo ve a quienes figuran en el acta de su curso.
create policy members_select_estudiantes_historicos on public.estudiantes_historicos
  as permissive for select to authenticated
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_lectura_total())::uuid[])
    or exists (
      select 1 from public.resultados_anuales r
      where r.estudiante_historico_id = estudiantes_historicos.id
    )
  );

create policy c1_familia_lectura on public.estudiantes_historicos
  as restrictive for select to authenticated
  using (not coalesce(colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar())::uuid[]), false));
