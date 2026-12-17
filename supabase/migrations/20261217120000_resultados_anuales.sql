-- Resultados anuales históricos por estudiante (promedio final y % de asistencia según el acta
-- oficial de calificaciones finales y promoción).
--
-- · Tabla independiente: no la lee ni la escribe ningún cálculo de notas, promedios o asistencia.
--   No tiene triggers sobre otras tablas ni las modifica.
-- · Identificación: (colegio, año escolar, estudiante) es único.
-- · Guarda el curso del estudiante en el sistema al registrar el resultado (curso_actual_id) y el
--   curso según el acta (curso_acta_id + nivel_acta), que pueden ser distintos.
-- · Solo nombre según acta, curso, promedio final y % de asistencia: sin RUT, notas por asignatura,
--   asistencia diaria ni observaciones.
-- · Lectura: superadmin, roles no docentes del colegio y profesor jefe del curso actual; las
--   familias solo ven a sus propios estudiantes (misma regla restrictiva que calificaciones).
--   Escritura: ninguna desde la aplicación (solo cargas administrativas con el rol del servidor).
-- Rollback: supabase/rollback/resultados_anuales_down.sql

do $$
begin
  if to_regclass('public.resultados_anuales') is not null then
    raise exception 'public.resultados_anuales ya existe: la migración no se aplica dos veces';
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

create table public.resultados_anuales (
  id               uuid primary key default gen_random_uuid(),
  colegio_id       uuid not null references public.colegios(id) on delete restrict,
  anio_escolar     smallint not null check (anio_escolar between 2000 and 2100),
  alumno_id        uuid not null references public.alumnos(id) on delete restrict,
  -- Curso del estudiante en el sistema al registrar el resultado (no cambia si después se le mueve).
  curso_actual_id  uuid not null references public.cursos(id) on delete restrict,
  -- Curso que corresponde al acta (histórico) y su rótulo tal como lo informa el acta.
  curso_acta_id    uuid not null references public.cursos(id) on delete restrict,
  nivel_acta       text not null check (length(btrim(nivel_acta)) between 1 and 80),
  modalidad        text not null check (modalidad in ('basica_regular', 'pie_opcion_4', 'adultos')),
  nombre_acta      text not null check (length(btrim(nombre_acta)) between 1 and 200),
  -- NULL = el acta no informa el dato (p. ej. estudiante retirado). Nunca se completa con supuestos.
  promedio_final   numeric(2,1) check (promedio_final between 1.0 and 7.0),
  asistencia_pct   smallint check (asistencia_pct between 0 and 100),
  documento_origen text not null check (length(btrim(documento_origen)) between 1 and 200),
  created_at       timestamptz not null default now(),
  constraint resultados_anuales_unico unique (colegio_id, anio_escolar, alumno_id)
);

comment on table public.resultados_anuales is
  'Resultado anual histórico por estudiante según el acta oficial (promedio final y % de asistencia). Independiente de calificaciones y asistencias.';
comment on column public.resultados_anuales.curso_actual_id is 'Curso del estudiante en el sistema al registrar el resultado.';
comment on column public.resultados_anuales.curso_acta_id is 'Curso del sistema que corresponde al acta (histórico).';
comment on column public.resultados_anuales.nivel_acta is 'Curso o nivel tal como figura en el acta (p. ej. «3° Básico»).';
comment on column public.resultados_anuales.promedio_final is 'Columna «Prom» del acta; NULL si el acta no lo informa.';
comment on column public.resultados_anuales.asistencia_pct is 'Columna «%» del acta; NULL si el acta no lo informa.';

create index resultados_anuales_alumno_idx on public.resultados_anuales (alumno_id);
create index resultados_anuales_curso_actual_idx on public.resultados_anuales (curso_actual_id);
create index resultados_anuales_curso_acta_idx on public.resultados_anuales (curso_acta_id);

-- Coherencia de colegio: estudiante y cursos deben pertenecer al colegio del resultado.
create or replace function private.resultados_anuales_coherencia()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.alumnos a where a.id = new.alumno_id and a.colegio_id = new.colegio_id) then
    raise exception 'El estudiante no pertenece al colegio del resultado';
  end if;
  if not exists (select 1 from public.cursos c where c.id = new.curso_actual_id and c.colegio_id = new.colegio_id)
     or not exists (select 1 from public.cursos c where c.id = new.curso_acta_id and c.colegio_id = new.colegio_id) then
    raise exception 'El curso no pertenece al colegio del resultado';
  end if;
  return new;
end $$;
revoke all on function private.resultados_anuales_coherencia() from public, anon, authenticated;

create trigger trg_resultados_anuales_coherencia
  before insert or update on public.resultados_anuales
  for each row execute function private.resultados_anuales_coherencia();

-- Privilegios: la aplicación solo puede leer (las políticas deciden qué filas).
revoke all on public.resultados_anuales from public, anon, authenticated;
grant select on public.resultados_anuales to authenticated;
grant all on public.resultados_anuales to service_role;

alter table public.resultados_anuales enable row level security;

create policy members_select_resultados_anuales on public.resultados_anuales
  as permissive for select to authenticated
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_lectura_total())::uuid[])
    or (
      colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
      and (curso_actual_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_jefatura())::text[])
    )
  );

-- Familias (viewer con correo de apoderado): solo sus propios estudiantes, igual que calificaciones.
create policy c1_familia_lectura on public.resultados_anuales
  as restrictive for select to authenticated
  using (
    not coalesce(colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar())::uuid[]), false)
    or alumno_id = any ((select c1_rls.c1_mis_alumnos())::uuid[])
  );
