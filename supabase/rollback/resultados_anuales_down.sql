-- Rollback de 20261217120000_resultados_anuales.sql
-- Elimina la tabla de resultados anuales, sus políticas, índices, trigger y función.
-- Se niega a correr si la tabla tiene filas: primero hay que revertir la carga de datos
-- (de lo contrario se perderían resultados históricos sin aviso).
-- Todo ocurre en un único bloque: si una comprobación falla, no se elimina nada.
do $$
begin
  if to_regclass('public.resultados_anuales') is null then
    raise exception 'public.resultados_anuales no existe: nada que revertir';
  end if;
  if exists (select 1 from public.resultados_anuales) then
    raise exception 'resultados_anuales tiene filas: revierte primero la carga de datos';
  end if;
  drop table public.resultados_anuales;
  drop function private.resultados_anuales_coherencia();
end $$;
