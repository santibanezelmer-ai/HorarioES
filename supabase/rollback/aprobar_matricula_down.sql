-- supabase/rollback/aprobar_matricula_down.sql
-- Revierte 20261201120050_aprobar_matricula_autorizada.sql: elimina el envoltorio y devuelve a la
-- función original su nombre. NO restaura EXECUTE para anon (esa concesión era la vulnerabilidad);
-- restaura authenticated y service_role para que el flujo actual de secretaría siga funcionando.
begin;
do $$
begin
  if to_regprocedure('public.aprobar_matricula_nucleo(uuid, uuid, uuid)') is null then
    raise exception 'No existe aprobar_matricula_nucleo: la migración no está aplicada o ya se revirtió';
  end if;
  if to_regprocedure('public.aprobar_matricula(uuid, uuid, uuid)') is not null
     and coalesce(obj_description(to_regprocedure('public.aprobar_matricula(uuid, uuid, uuid)')::oid, 'pg_proc'), '')
         not like 'Aprobación de matrícula con validación%' then
    raise exception 'aprobar_matricula existe y no es el envoltorio: revisar antes de revertir';
  end if;
end $$;
drop function if exists public.aprobar_matricula(uuid, uuid, uuid);
alter function public.aprobar_matricula_nucleo(uuid, uuid, uuid) rename to aprobar_matricula;
comment on function public.aprobar_matricula(uuid, uuid, uuid) is null;
revoke all on function public.aprobar_matricula(uuid, uuid, uuid) from public, anon;
grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to authenticated, service_role;
commit;
