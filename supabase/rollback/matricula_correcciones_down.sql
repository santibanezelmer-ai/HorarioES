-- supabase/rollback/matricula_correcciones_down.sql
-- Revierte 20261211120200_matricula_correcciones.sql.
--
-- Qué hace: quita la función de corrección y la política de lectura del historial.
-- Qué NO hace, a propósito:
--   - No deshace las correcciones ya hechas (son correcciones legítimas, auditadas).
--   - No borra el historial: public.matricula_correcciones se renombra a
--     matricula_correcciones_rollback y queda sin acceso desde la API.
-- Debe ejecutarse ANTES de matricula_oficializacion_down.sql si se revierten ambas.
begin;
do $$
begin
  if to_regprocedure('public.corregir_matricula_oficializada(uuid, jsonb, text)') is null then
    raise exception 'La migración 20261211120200 no está aplicada o ya se revirtió';
  end if;
  if to_regclass('public.matricula_correcciones_rollback') is not null then
    raise exception 'Ya existe matricula_correcciones_rollback: revisar antes de revertir otra vez';
  end if;
end $$;

drop function if exists public.corregir_matricula_oficializada(uuid, jsonb, text);
drop policy if exists matricula_correcciones_lectura on public.matricula_correcciones;
-- El trigger de inmutabilidad se quita: depende de matricula_priv, que el rollback de
-- 20261211120100 elimina. La tabla queda sin permisos para anon/authenticated.
drop trigger if exists trg_matricula_correcciones_inmutable on public.matricula_correcciones;
alter table public.matricula_correcciones rename to matricula_correcciones_rollback;
alter index if exists public.idx_matricula_correcciones_matricula rename to idx_matricula_correcciones_rollback_matricula;
revoke all on public.matricula_correcciones_rollback from anon, authenticated;
drop function if exists matricula_priv.historial_inmutable();
drop function if exists matricula_priv.campos_corregibles();
commit;
