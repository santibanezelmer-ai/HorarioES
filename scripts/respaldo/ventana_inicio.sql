-- scripts/respaldo/ventana_inicio.sql — abre la ventana de mantenimiento de Matrícula.
--
-- Durante la transición (migraciones → despliegue → pruebas) nadie debe registrar, verificar ni
-- oficializar matrículas. Este script:
--   1. Pone el portal público en modo «mantenimiento» (interruptor existente, fase 1a): el
--      formulario público deja de aceptar postulaciones y muestra el mensaje.
--   2. Agrega un candado temporal en public.matriculas: rechaza INSERT, UPDATE y DELETE hechos con
--      una sesión de la aplicación (anon o authenticated), también a través de funciones como
--      aprobar_matricula. No afecta a postgres (migraciones, scripts) ni a service_role.
-- No desactiva RLS ni modifica ninguna fila de matrículas o alumnos. Se revierte con ventana_fin.sql.
\set ON_ERROR_STOP on
begin;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'ventana_matricula') then
    raise exception 'La ventana ya está abierta (existe el esquema ventana_matricula)';
  end if;
end $$;

create schema ventana_matricula;
revoke all on schema ventana_matricula from public;

-- Estado previo del portal, para devolverlo igual al cerrar la ventana.
create table ventana_matricula.estado_previo as
  select modo, mensaje, now() as abierta_en from public.portal_matricula_control where id = 1;

update public.portal_matricula_control
   set modo = 'mantenimiento',
       mensaje = 'Estamos actualizando el sistema de matrícula. Vuelve a intentarlo en unos minutos.',
       actualizado_en = now()
 where id = 1;

create function ventana_matricula.bloquear() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     or current_user in ('anon', 'authenticated') then
    raise exception 'Matrícula en mantenimiento: intente nuevamente en unos minutos'
      using errcode = '55000';
  end if;
  return coalesce(new, old);
end $$;
grant usage on schema ventana_matricula to anon, authenticated;
grant execute on function ventana_matricula.bloquear() to anon, authenticated;

create trigger trg_ventana_mantenimiento
  before insert or update or delete on public.matriculas
  for each row execute function ventana_matricula.bloquear();

commit;

select 'Ventana abierta. Portal: ' || modo as estado from public.portal_matricula_control where id = 1;
