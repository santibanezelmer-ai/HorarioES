-- supabase/rollback/periodos_matricula_seguros_down.sql
-- Revierte supabase/migrations/20261203153000_periodos_matricula_seguros.sql:
--   - Elimina las RPCs atómicas de períodos de matrícula.
--   - Elimina el índice único parcial periodos_matricula_un_activo_por_colegio_idx.
--   - Conserva ON DELETE RESTRICT en matriculas_periodo_id_fkey por seguridad de datos históricos.

begin;

drop function if exists public.activar_periodo_matricula_atomico(uuid, uuid, boolean);
drop function if exists public.guardar_periodo_matricula_atomico(uuid, uuid, int, text, date, date, boolean, text, boolean);
drop index if exists public.periodos_matricula_un_activo_por_colegio_idx;

commit;
