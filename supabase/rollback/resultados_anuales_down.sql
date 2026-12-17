-- Revierte 20261217120000_resultados_anuales. Se niega si quedan filas (revertir antes la carga).
do $$
begin
  if to_regclass('public.resultados_anuales') is null or to_regclass('public.estudiantes_historicos') is null then
    raise exception 'resultados_anuales / estudiantes_historicos no existen: nada que revertir';
  end if;
  if exists (select 1 from public.resultados_anuales) or exists (select 1 from public.estudiantes_historicos) then
    raise exception 'resultados_anuales o estudiantes_historicos tienen filas: revierte primero la carga de datos';
  end if;
  -- La política del registro histórico consulta resultados_anuales: se quita antes.
  drop policy members_select_estudiantes_historicos on public.estudiantes_historicos;
  drop table public.resultados_anuales;
  drop table public.estudiantes_historicos;
  drop function private.resultados_anuales_coherencia();
  drop function private.resultados_colegios_lectura();
end $$;
