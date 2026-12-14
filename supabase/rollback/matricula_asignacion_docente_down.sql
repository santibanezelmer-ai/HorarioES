-- Reversión de 20261215130000_matricula_asignacion_docente.sql
-- Efectos: los docentes asignados dejan de ver las fichas asignadas y su curso (siguen viendo las
-- que ingresaron). Se eliminan la tabla de asignaciones y sus filas. No toca matrículas ni cursos.
begin;
do $previo$
declare v_n int;
begin
  if to_regclass('public.matricula_docentes_asignados') is null then
    raise exception 'matricula_docentes_asignados no existe: la migración no está aplicada o ya se revirtió';
  end if;
  select count(*) into v_n from public.matricula_docentes_asignados;
  raise notice 'Se eliminan % asignación(es) de fichas a docentes', v_n;
end
$previo$;

alter policy matriculas_gestion_lectura on public.matriculas
  using (
    matricula_priv.puede_verificar(colegio_id)
    or id = any ((select c1_rls.c1_mis_matriculas())::uuid[])
    or matricula_priv.es_docente_que_ingreso(colegio_id, ingresada_por)
  );

drop policy cursos_ficha_asignada on public.cursos;
drop function matricula_priv.es_curso_de_ficha_asignada(uuid, uuid);
drop function matricula_priv.es_docente_asignado(uuid, uuid);
drop table public.matricula_docentes_asignados;
drop function matricula_priv.validar_asignacion_docente();

do $post$
begin
  if (select md5(qual) from pg_policies where schemaname = 'public' and tablename = 'matriculas'
        and policyname = 'matriculas_gestion_lectura') is distinct from '6dcafc406a1a148771b55c0c15d4218d' then
    raise exception 'matriculas_gestion_lectura no quedó como antes: se cancela la reversión';
  end if;
end
$post$;
commit;
