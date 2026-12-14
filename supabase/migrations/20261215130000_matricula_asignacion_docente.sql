-- =============================================================================================
-- Asignación de fichas de matrícula a docentes (solo lectura e impresión)
--
-- ESTADO: PREPARADA. Requiere autorización expresa antes de aplicarse en producción.
-- Probada en la réplica local pruebas/sql/matricula/correr.sh (13-asignacion.sql).
--
-- Un docente ve, abre e imprime una ficha si:
--   - la ingresó él (ya existía: matricula_priv.es_docente_que_ingreso), o
--   - la ficha está asignada a su ficha docente (NUEVO: public.matricula_docentes_asignados).
--
-- La asignación es independiente de la autoría: no toca matriculas.ingresada_por ni ningún otro
-- dato de la matrícula. Solo amplía la política RESTRICTIVA de LECTURA matriculas_gestion_lectura
-- y agrega una política de lectura acotada en cursos (el curso de la ficha asignada, para imprimir).
-- No cambia ninguna política de INSERT/UPDATE/DELETE, ni verificar_matricula, ni
-- aprobar_matricula: el docente asignado no edita, no verifica, no aprueba ni oficializa.
--
-- La asignación se hace por ficha docente (public.docentes.id), no por cuenta: si la docente aún
-- no tiene cuenta, la asignación queda registrada y rige cuando su cuenta se vincule a esa ficha.
-- Además exige rol «docente» vigente en el colegio de la matrícula.
--
-- Escritura de asignaciones: solo service_role / SQL (no hay políticas de escritura para
-- authenticated). Lectura de la tabla: quien puede verificar matrículas en ese colegio.
--
-- ROLLBACK: supabase/rollback/matricula_asignacion_docente_down.sql
-- =============================================================================================
begin;

-- 0. Comprobaciones previas: si algo no es lo esperado, no se aplica nada.
do $previo$
begin
  if to_regclass('public.matricula_docentes_asignados') is not null then
    raise exception 'matricula_docentes_asignados ya existe: la migración parece aplicada';
  end if;
  if to_regprocedure('matricula_priv.tiene_rol(uuid, uuid, text[])') is null
     or to_regprocedure('matricula_priv.puede_verificar(uuid)') is null
     or to_regprocedure('matricula_priv.es_docente_que_ingreso(uuid, uuid)') is null
     or to_regclass('public.docentes') is null then
    raise exception 'Faltan funciones o tablas previas (20261211120100, 20261214174847, docentes)';
  end if;
  -- La política de lectura debe ser la de 20261214174847 (producción al 2026-12-14).
  if (select md5(qual) from pg_policies where schemaname = 'public' and tablename = 'matriculas'
        and policyname = 'matriculas_gestion_lectura') is distinct from '6dcafc406a1a148771b55c0c15d4218d' then
    raise exception 'matriculas_gestion_lectura no es la versión esperada: revisar antes de continuar';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cursos'
               and policyname = 'cursos_ficha_asignada') then
    raise exception 'cursos_ficha_asignada ya existe: revisar antes de continuar';
  end if;
end
$previo$;

-- 1. Tabla de asignaciones ---------------------------------------------------------------------
create table public.matricula_docentes_asignados (
  matricula_id uuid not null references public.matriculas(id) on delete cascade,
  docente_id   uuid not null references public.docentes(id) on delete cascade,
  colegio_id   uuid not null references public.colegios(id) on delete cascade,
  asignado_por uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (matricula_id, docente_id)
);
create index matricula_docentes_asignados_docente_idx on public.matricula_docentes_asignados (docente_id);

comment on table public.matricula_docentes_asignados is
  'Fichas de matrícula asignadas a un docente para verlas e imprimirlas. Independiente de ingresada_por. No da permisos de edición ni de aprobación.';

-- La matrícula y la ficha docente deben ser del mismo colegio que la asignación.
create or replace function matricula_priv.validar_asignacion_docente()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (select 1 from public.matriculas m where m.id = new.matricula_id and m.colegio_id = new.colegio_id)
     or not exists (select 1 from public.docentes d where d.id = new.docente_id and d.colegio_id = new.colegio_id) then
    raise exception 'La matrícula y el docente deben pertenecer al mismo colegio de la asignación'
      using errcode = '23514';
  end if;
  return new;
end
$function$;
revoke all on function matricula_priv.validar_asignacion_docente() from public, anon, authenticated;

create trigger trg_validar_asignacion_docente
  before insert or update on public.matricula_docentes_asignados
  for each row execute function matricula_priv.validar_asignacion_docente();

alter table public.matricula_docentes_asignados enable row level security;
revoke all on table public.matricula_docentes_asignados from public, anon, authenticated;
grant select on table public.matricula_docentes_asignados to authenticated;
grant all on table public.matricula_docentes_asignados to service_role;

create policy asignaciones_lectura_gestion on public.matricula_docentes_asignados
  for select to authenticated
  using (matricula_priv.puede_verificar(colegio_id));

-- 2. ¿La sesión es el docente asignado a esta matrícula? --------------------------------------
create or replace function matricula_priv.es_docente_asignado(p_matricula_id uuid, p_colegio uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select auth.uid() is not null
     and matricula_priv.tiene_rol(auth.uid(), p_colegio, array['docente'])
     and exists (select 1
                   from public.matricula_docentes_asignados a
                   join public.docentes d on d.id = a.docente_id
                  where a.matricula_id = p_matricula_id
                    and a.colegio_id = p_colegio
                    and d.colegio_id = p_colegio
                    and d.user_id = auth.uid());
$function$;
revoke all on function matricula_priv.es_docente_asignado(uuid, uuid) from public, anon;
grant execute on function matricula_priv.es_docente_asignado(uuid, uuid) to authenticated;

-- 3. Lectura: se agrega SOLO la condición del docente asignado ---------------------------------
alter policy matriculas_gestion_lectura on public.matriculas
  using (
    matricula_priv.puede_verificar(colegio_id)
    or id = any ((select c1_rls.c1_mis_matriculas())::uuid[])
    or matricula_priv.es_docente_que_ingreso(colegio_id, ingresada_por)
    or matricula_priv.es_docente_asignado(id, colegio_id)
  );

-- 4. Curso de la ficha asignada (para que la ficha impresa muestre «CURSO: …») ---------------
-- Política PERMISIVA nueva y acotada: el docente asignado lee solo el curso postulado/asignado de
-- sus fichas asignadas. No modifica members_select_cursos ni ninguna otra política de cursos.
create or replace function matricula_priv.es_curso_de_ficha_asignada(p_curso uuid, p_colegio uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select auth.uid() is not null
     and matricula_priv.tiene_rol(auth.uid(), p_colegio, array['docente'])
     and exists (select 1
                   from public.matricula_docentes_asignados a
                   join public.docentes d on d.id = a.docente_id
                   join public.matriculas m on m.id = a.matricula_id
                  where a.colegio_id = p_colegio
                    and d.colegio_id = p_colegio
                    and d.user_id = auth.uid()
                    and m.colegio_id = p_colegio
                    and (m.curso_postula_id = p_curso or m.curso_asignado_id = p_curso));
$function$;
revoke all on function matricula_priv.es_curso_de_ficha_asignada(uuid, uuid) from public, anon;
grant execute on function matricula_priv.es_curso_de_ficha_asignada(uuid, uuid) to authenticated;

create policy cursos_ficha_asignada on public.cursos
  for select to authenticated
  using (matricula_priv.es_curso_de_ficha_asignada(id, colegio_id));

commit;
