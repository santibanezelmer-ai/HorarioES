-- supabase/rollback/cierre_seguridad_matricula_down.sql
-- Revierte 20261215120000_cierre_seguridad_matricula.sql.
--
-- Qué hace: elimina public.corregir_matricula_docente y restaura public.user_colegio_id y
-- private.user_colegio_id con el cuerpo EXACTO que tenían en producción (incluidos sus saltos de
-- línea \r\n: md5(prosrc) af41f7c7… y 692c1b63…). Los permisos de las funciones no cambian
-- (CREATE OR REPLACE los conserva).
-- Qué NO hace, a propósito: no borra las correcciones registradas por docentes en
-- matricula_correcciones ni change_log (son historial auditado), ni devuelve a «observada» las
-- fichas que el docente reenvió a revisión (la revisión sigue su curso normal).
begin;
do $$
begin
  if to_regprocedure('public.corregir_matricula_docente(uuid, jsonb, text)') is null then
    raise exception 'La migración 20261215120000 no está aplicada o ya se revirtió';
  end if;
end $$;

drop function public.corregir_matricula_docente(uuid, jsonb, text);

create or replace function public.user_colegio_id(_user_id uuid)
returns uuid language sql stable security definer set search_path to 'public'
as E'\r\n  SELECT colegio_id FROM public.profiles WHERE user_id = _user_id LIMIT 1\r\n';

create or replace function private.user_colegio_id(_user_id uuid)
returns uuid language sql stable security definer set search_path to 'public'
as E'\r\n  SELECT colegio_id\r\n  FROM public.profiles\r\n  WHERE user_id = _user_id\r\n  LIMIT 1\r\n';

do $$
begin
  if md5((select prosrc from pg_proc where oid = 'public.user_colegio_id(uuid)'::regprocedure)) <> 'af41f7c760771094413aaaf98399faa9'
     or md5((select prosrc from pg_proc where oid = 'private.user_colegio_id(uuid)'::regprocedure)) <> '692c1b6387dd4b68f82c4758062fe74b' then
    raise exception 'La restauración de user_colegio_id no quedó idéntica a producción';
  end if;
end $$;
commit;
