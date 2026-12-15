-- Profesor jefe: puede crear, modificar y borrar calificaciones de TODAS las asignaturas de su curso.
--
-- Antes (20261215150000) la escritura exigía can_edit (admin, editor, UTP…) o un bloque propio en el
-- horario para ese curso + asignatura. El profesor jefe veía todas las notas de su curso, pero solo
-- podía escribir en las asignaturas que él mismo dicta.
--
-- Cambio: write_calificaciones (FOR ALL, USING = WITH CHECK) suma una rama nueva, con las MISMAS
-- condiciones que la rama de bloque propio:
--   colegio_id = user_colegio_id(uid)              (el colegio del perfil)
--   AND colegio_id ∈ colegios_con_rol()            (rol vigente en ese colegio)
--   AND «colegio|curso|asignatura» ∈ calif_rls.claves_jefatura_escritura()
-- claves_jefatura_escritura() = cursos donde mi ficha docente es prof_jefe_id × asignaturas DEL MISMO
-- colegio del curso. No permite: cursos de otros, otros colegios, asignaturas de otro colegio, ni a
-- cuentas sin rol (ex docentes). Las 4 políticas restrictivas c1_* (viewer y familia) no se tocan.
-- members_select_calificaciones no cambia (el profesor jefe ya leía todo su curso).
--
-- Guardas: aborta sin cambios si calif_rls no existe, si write_calificaciones no es exactamente la
-- que dejó 20261215150000 (md5 9896e845…) o si la función nueva ya existe.
-- Rollback: supabase/rollback/calificaciones_escritura_profesor_jefe_down.sql

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regnamespace('calif_rls') is null then
    raise exception 'calif_rls no existe: falta 20261215150000';
  end if;
  if to_regprocedure('calif_rls.claves_jefatura_escritura()') is not null then
    raise exception 'calif_rls.claves_jefatura_escritura ya existe: la migración parece aplicada';
  end if;
  if (select count(*) from pg_policies
       where schemaname = 'public' and tablename = 'calificaciones' and policyname = 'write_calificaciones'
         and cmd = 'ALL' and permissive = 'PERMISSIVE' and roles = array['authenticated']::name[]
         and md5(qual) = '9896e845abddc12c9fb38fa628fe197c'
         and md5(with_check) = '9896e845abddc12c9fb38fa628fe197c') <> 1 then
    raise exception 'write_calificaciones no es la versión esperada (20261215150000): no se cambia nada';
  end if;
end $$;

-- «colegio|curso|asignatura» para cada curso donde la cuenta es profesor jefe (según su ficha en el
-- colegio del curso) y cada asignatura de ese mismo colegio. DEFINER: la cuenta no necesita leer
-- docentes; solo devuelve claves, no datos.
create function calif_rls.claves_jefatura_escritura()
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct c.colegio_id::text || '|' || c.id::text || '|' || a.id::text), '{}'::text[])
  from calif_rls.mis_docentes() d
  join public.cursos c on c.colegio_id = d.colegio_id and c.prof_jefe_id = d.docente_id
  join public.asignaturas a on a.colegio_id = c.colegio_id
$$;

revoke all on function calif_rls.claves_jefatura_escritura() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function calif_rls.claves_jefatura_escritura() from anon';
  end if;
end $$;
grant execute on function calif_rls.claves_jefatura_escritura() to authenticated;

alter policy write_calificaciones on public.calificaciones
  using (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[])
    or (colegio_id = (select private.user_colegio_id((select auth.uid())))
        and colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
        and ((colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
               = any ((select calif_rls.claves_slot_propio())::text[])
             or (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
               = any ((select calif_rls.claves_jefatura_escritura())::text[])))
  )
  with check (
    (select private.is_superadmin((select auth.uid())))
    or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[])
    or (colegio_id = (select private.user_colegio_id((select auth.uid())))
        and colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[])
        and ((colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
               = any ((select calif_rls.claves_slot_propio())::text[])
             or (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text)
               = any ((select calif_rls.claves_jefatura_escritura())::text[])))
  );

do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones') <> 6 then
    raise exception 'calificaciones no quedó con 6 políticas';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones'
        and policyname = 'write_calificaciones' and qual = with_check
        and qual like '%calif_rls.claves_jefatura_escritura()%' and qual like '%calif_rls.claves_slot_propio()%') <> 1 then
    raise exception 'write_calificaciones no quedó como se esperaba';
  end if;
  raise notice 'write_calificaciones: profesor jefe puede escribir en todas las asignaturas de su curso';
end $$;

commit;
