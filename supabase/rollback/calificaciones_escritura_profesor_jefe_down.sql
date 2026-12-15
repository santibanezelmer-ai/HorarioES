-- Revierte 20261215160000_calificaciones_escritura_profesor_jefe: devuelve write_calificaciones al
-- texto exacto de 20261215150000 (verificado por md5) y elimina calif_rls.claves_jefatura_escritura().
-- No toca datos ni otras políticas. Notas creadas por profesores jefe mientras estuvo vigente quedan.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regprocedure('calif_rls.claves_jefatura_escritura()') is null then
    raise exception 'calif_rls.claves_jefatura_escritura no existe: la migración no está aplicada o ya se revirtió';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones'
        and policyname = 'write_calificaciones' and qual = with_check
        and qual like '%calif_rls.claves_jefatura_escritura()%') <> 1 then
    raise exception 'write_calificaciones no es la que instaló la migración: no se revierte nada';
  end if;
end $$;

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


drop function calif_rls.claves_jefatura_escritura();

do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'calificaciones'
        and policyname = 'write_calificaciones'
        and md5(qual) = '9896e845abddc12c9fb38fa628fe197c' and md5(with_check) = '9896e845abddc12c9fb38fa628fe197c') <> 1 then
    raise exception 'write_calificaciones no quedó igual a 20261215150000';
  end if;
  raise notice 'write_calificaciones restaurada (md5 9896e845…)';
end $$;

commit;
