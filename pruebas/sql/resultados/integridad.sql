\set ON_ERROR_STOP 0
\echo '-- 1 duplicado (mismo colegio, año, alumno)'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, 'x', 'basica_regular', 'x', 'x' from public.resultados_anuales limit 1;
\echo '-- 2 alumno de otro colegio'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select pc.c('a'), 2025, a.id, (select id from cursos where nombre='A1'), (select id from cursos where nombre='A1'), 'x', 'basica_regular', 'x', 'x' from alumnos a join cursos c on c.id=a.curso_id where c.nombre='B1' limit 1;
\echo '-- 3 curso de otro colegio'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select pc.c('a'), 2025, a.id, a.curso_id, (select id from cursos where nombre='B1'), 'x', 'basica_regular', 'x', 'x' from alumnos a join cursos c on c.id=a.curso_id where c.nombre='A1' limit 1;
\echo '-- 4 promedio fuera de rango'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen, promedio_final)
select colegio_id, 2025, id, curso_id, curso_id, 'x', 'basica_regular', 'x', 'x', 7.5 from alumnos limit 1;
\echo '-- 5 asistencia fuera de rango'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen, asistencia_pct)
select colegio_id, 2025, id, curso_id, curso_id, 'x', 'basica_regular', 'x', 'x', 101 from alumnos limit 1;
\echo '-- 6 modalidad inválida'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, 2025, id, curso_id, curso_id, 'x', 'otra', 'x', 'x' from alumnos limit 1;
\echo '-- 7 borrar un alumno con resultado (sin notas, para que bloquee solo esta tabla)'
begin;
delete from calificaciones where alumno_id = (select alumno_id from resultados_anuales order by alumno_id limit 1);
delete from alumnos where id = (select alumno_id from resultados_anuales order by alumno_id limit 1);
rollback;
\echo '-- 8 aplicar la migración dos veces (en transacción, como apply_migration)'
begin;
\i supabase/migrations/20261217120000_resultados_anuales.sql
rollback;
select count(*) as filas_siguen from resultados_anuales;
\echo '-- 9 rollback con filas'
\i supabase/rollback/resultados_anuales_down.sql
\echo '-- 10 NULL permitidos (se cuentan filas con nulos)'
select count(*) filter (where promedio_final is null), count(*) filter (where asistencia_pct is null) from resultados_anuales;
\echo '-- 11 rollback sin filas y reaplicación'
delete from resultados_anuales;
\i supabase/rollback/resultados_anuales_down.sql
select to_regclass('public.resultados_anuales') is null as tabla_eliminada, to_regprocedure('private.resultados_anuales_coherencia()') is null as funcion_eliminada;
\i supabase/migrations/20261217120000_resultados_anuales.sql
select to_regclass('public.resultados_anuales') is not null as reaplicada;
