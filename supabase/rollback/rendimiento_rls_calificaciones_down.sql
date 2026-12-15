-- Rollback de 20261215150000_rendimiento_rls_calificaciones.sql
-- Restaura el texto exacto que tenían members_select_calificaciones y write_calificaciones en
-- producción (después de 20261215140000), comprueba con md5 que el catálogo muestra ese mismo texto
-- y elimina las funciones y el esquema calif_rls (sin CASCADE: si algo más dependiera de ellas, el
-- rollback falla y no cambia nada). No toca datos ni otras políticas.
--
-- Orden: si también hubiera que revertir 20261215140000, revertir PRIMERO este archivo.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regnamespace('calif_rls') is null then
    raise exception 'calif_rls no existe: la migración no está aplicada o ya se revirtió';
  end if;
  -- Solo se revierte si las 2 políticas son las que dejó la migración (nadie las cambió después).
  -- Se compara la estructura y no el md5 del texto, para que una diferencia de formato entre
  -- versiones de PostgreSQL no impida revertir (los md5 de la réplica PG16 están en
  -- pruebas/sql/calificaciones/LEEME.md).
  if (select count(*) from pg_policies
       where schemaname = 'public' and tablename = 'calificaciones'
         and ((policyname = 'members_select_calificaciones' and cmd = 'SELECT' and with_check is null
               and qual like '%calif_rls.colegios_lectura_total()%' and qual like '%calif_rls.claves_slot_curso_cruzado()%')
           or (policyname = 'write_calificaciones' and cmd = 'ALL' and qual = with_check
               and qual like '%calif_rls.colegios_edicion()%' and qual like '%calif_rls.claves_slot_propio()%'
               and qual like '%calif_rls.colegios_con_rol()%'))) <> 2 then
    raise exception 'las políticas de calificaciones no son las que instaló la migración: no se revierte nada';
  end if;
end $$;

alter policy members_select_calificaciones on public.calificaciones
  using ((private.has_any_role(( SELECT auth.uid() AS uid), colegio_id) AND ((NOT private.is_docente_only(( SELECT auth.uid() AS uid), colegio_id)) OR (EXISTS ( SELECT 1
   FROM cursos c
  WHERE ((c.id = calificaciones.curso_id) AND (c.colegio_id = calificaciones.colegio_id) AND ((c.prof_jefe_id = private.my_docente_id(( SELECT auth.uid() AS uid), c.colegio_id)) OR (EXISTS ( SELECT 1
           FROM schedule_slots s
          WHERE ((s.curso_id = c.id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))))))));

alter policy write_calificaciones on public.calificaciones
  using ((private.can_edit(( SELECT auth.uid() AS uid), colegio_id) OR ((colegio_id = private.user_colegio_id(( SELECT auth.uid() AS uid))) AND (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.colegio_id = calificaciones.colegio_id) AND (s.curso_id = calificaciones.curso_id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))))
  with check ((private.can_edit(( SELECT auth.uid() AS uid), colegio_id) OR ((colegio_id = private.user_colegio_id(( SELECT auth.uid() AS uid))) AND (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.colegio_id = calificaciones.colegio_id) AND (s.curso_id = calificaciones.curso_id) AND (s.asignatura_id = calificaciones.asignatura_id) AND ((s.docente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(( SELECT auth.uid() AS uid), s.colegio_id)))))))));

do $$
begin
  -- El catálogo debe mostrar exactamente el texto de producción previo a la migración.
  if (select count(*) from pg_policies
       where schemaname = 'public' and tablename = 'calificaciones'
         and ((policyname = 'members_select_calificaciones' and permissive = 'PERMISSIVE' and cmd = 'SELECT'
               and md5(qual) = '3cd34dc3480b5adb1825596caaf26a50' and with_check is null)
           or (policyname = 'write_calificaciones' and permissive = 'PERMISSIVE' and cmd = 'ALL'
               and md5(qual) = '59cf856647805bbbcd27437a5a49b07e' and md5(with_check) = '59cf856647805bbbcd27437a5a49b07e'))) <> 2 then
    raise exception 'las políticas no quedaron idénticas al original: no se revierte nada';
  end if;
  if exists (select 1 from pg_policies where coalesce(qual, '') || coalesce(with_check, '') like '%calif_rls.%') then
    raise exception 'todavía hay políticas que usan calif_rls: no se revierte nada';
  end if;
end $$;

drop function calif_rls.claves_slot_propio();
drop function calif_rls.claves_slot_curso_cruzado();
drop function calif_rls.tiene_bloques_cruzados();
drop function calif_rls.claves_slot_curso();
drop function calif_rls.claves_jefatura();
drop function calif_rls.colegios_edicion();
drop function calif_rls.colegios_lectura_total();
drop function calif_rls.colegios_con_rol();
drop function calif_rls.mis_docentes();
drop schema calif_rls;

commit;
