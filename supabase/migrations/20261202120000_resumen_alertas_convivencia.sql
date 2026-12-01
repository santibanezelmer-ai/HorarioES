-- supabase/migrations/20261202120000_resumen_alertas_convivencia.sql
-- Alertas de convivencia agregadas en la base de datos (notificaciones de HorarioES).
--
-- ESTADO: pendiente de autorización de ejecución. No aplicar en producción ni en entornos
-- compartidos sin revisión. Base: docs/propuestas/notificaciones-agregadas.md.
--
-- Problema que resuelve: la campana de notificaciones descargaba todas las filas de asistencia,
-- atrasos y retiros de 30 días y calculaba en el navegador; PostgREST corta en max_rows (1.000 por
-- defecto) sin orden ni aviso, por lo que las alertas se calculaban con muestras parciales.
--
-- Esta función devuelve solo cuatro conteos. Reproduce EXACTAMENTE las reglas de
-- src/lib/alertas-convivencia.ts (y del cálculo anterior en use-notificaciones.ts):
--   · riesgo:   estudiantes con total >= p_min_registros y (presentes / total) * 100 <  p_min_pct
--   · crítico:  estudiantes con total >= p_min_registros y (presentes / total) * 100 <  p_critico_pct
--   · atrasos:  estudiantes con número de atrasos  >= p_atrasos_alerta
--   · retiros:  estudiantes con número de retiros  >= p_retiros_alerta
-- «Presente» es solo estado = 'presente' (atrasado y justificado NO cuentan como asistencia en esta
-- alerta; el dashboard usa presente + atrasado: diferencia documentada, no se cambia aquí).
-- Los cocientes y comparaciones se hacen en double precision (IEEE 754), la misma aritmética que
-- JavaScript, para que los casos límite (p. ej. 84,99999… frente a 85) den idéntico resultado.
--
-- Seguridad:
--   · SECURITY INVOKER: se ejecuta con los permisos de quien llama, así que las políticas RLS de
--     asistencias, atrasos y retiros siguen aplicando. Un usuario que pida otro colegio no ve filas
--     de ese colegio y obtiene ceros. No amplía permisos ni mezcla colegios.
--   · STABLE y solo lectura: no modifica datos. search_path vacío y nombres calificados.
--   · EXECUTE solo para authenticated (se revoca a PUBLIC y anon).
-- No modifica tablas, datos, políticas RLS ni otras funciones.

begin;

create function public.resumen_alertas_convivencia(
  p_colegio_id      uuid,
  p_desde           date,
  p_min_pct         double precision,
  p_critico_pct     double precision,
  p_atrasos_alerta  double precision,
  p_retiros_alerta  double precision,
  p_min_registros   integer default 5
)
returns table (
  estudiantes_en_riesgo  integer,
  estudiantes_criticos   integer,
  atrasos_reiterados     integer,
  retiros_frecuentes     integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with asis as (
    select a.alumno_id,
           count(*)::double precision                                  as total,
           (count(*) filter (where a.estado = 'presente'))::double precision as presentes
    from public.asistencias a
    where a.colegio_id = p_colegio_id
      and a.fecha >= p_desde
    group by a.alumno_id
    having count(*) >= p_min_registros
  ),
  atr as (
    select t.alumno_id
    from public.atrasos t
    where t.colegio_id = p_colegio_id
      and t.fecha >= p_desde
    group by t.alumno_id
    having count(*)::double precision >= p_atrasos_alerta
  ),
  ret as (
    select r.alumno_id
    from public.retiros r
    where r.colegio_id = p_colegio_id
      and r.fecha >= p_desde
    group by r.alumno_id
    having count(*)::double precision >= p_retiros_alerta
  )
  select
    (select count(*) from asis where (presentes / total) * 100 < p_min_pct)::integer,
    (select count(*) from asis where (presentes / total) * 100 < p_critico_pct)::integer,
    (select count(*) from atr)::integer,
    (select count(*) from ret)::integer;
$$;

comment on function public.resumen_alertas_convivencia(uuid, date, double precision, double precision, double precision, double precision, integer) is
  'Conteos agregados de las alertas de convivencia (riesgo/crítico de asistencia, atrasos reiterados, retiros frecuentes). SECURITY INVOKER: respeta RLS.';

revoke all on function public.resumen_alertas_convivencia(uuid, date, double precision, double precision, double precision, double precision, integer) from public;
revoke all on function public.resumen_alertas_convivencia(uuid, date, double precision, double precision, double precision, double precision, integer) from anon;
grant execute on function public.resumen_alertas_convivencia(uuid, date, double precision, double precision, double precision, double precision, integer) to authenticated;

commit;
