-- scripts/respaldo/ventana_fin.sql — cierra la ventana de mantenimiento de Matrícula.
-- Quita el candado y devuelve el portal al modo y mensaje que tenía antes de ventana_inicio.sql.
\set ON_ERROR_STOP on
begin;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'ventana_matricula') then
    raise exception 'La ventana no está abierta (no existe el esquema ventana_matricula)';
  end if;
end $$;

drop trigger if exists trg_ventana_mantenimiento on public.matriculas;

update public.portal_matricula_control c
   set modo = p.modo, mensaje = p.mensaje, actualizado_en = now()
  from ventana_matricula.estado_previo p
 where c.id = 1;

drop schema ventana_matricula cascade;

commit;

select 'Ventana cerrada. Portal: ' || modo as estado from public.portal_matricula_control where id = 1;
