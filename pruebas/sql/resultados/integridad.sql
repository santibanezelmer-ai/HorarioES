-- Pruebas de integridad (ejecutar después de prueba.sql, como postgres). Cada caso debe fallar salvo 8, 10, 12.
\set ON_ERROR_STOP 0
\echo '-- 1 duplicado (mismo colegio, año, alumno)'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, 'x', 'basica_regular', 'x', 'x' from public.resultados_anuales where alumno_id is not null limit 1;
\echo '-- 1b duplicado de estudiante histórico'
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2026, '00000000-0000-4000-8000-00000000a002', 'x', 'adultos', 'x', 'x');
\echo '-- 1c estudiante histórico repetido (mismo nombre con mayúsculas, tildes y espacios distintos)'
insert into public.estudiantes_historicos (colegio_id, nombres, apellidos, modalidad) values (pc.c('a'), ' HÍST', 'adulto   á', 'adultos');
\echo '-- 1d mismo nombre en OTRO colegio: permitido (aislado por colegio)'
begin;
insert into public.estudiantes_historicos (colegio_id, nombres, apellidos, modalidad) values (pc.c('b'), 'Hist', 'Adulto A', 'adultos');
select 'permitido' as otro_colegio;
rollback;
\echo '-- 1e varios años: el mismo estudiante histórico y el mismo alumno con resultados 2025, 2026 y 2027 (permitido)'
begin;
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2025, '00000000-0000-4000-8000-00000000a002', 'x', 'adultos', 'x', 'x'),
       (pc.c('a'), 2027, '00000000-0000-4000-8000-00000000a002', 'x', 'adultos', 'x', 'x');
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, 2027, alumno_id, curso_actual_id, curso_acta_id, 'x', 'basica_regular', 'x', 'x' from public.resultados_anuales where alumno_id is not null order by alumno_id limit 1;
select count(*) as anios_del_historico from public.resultados_anuales where estudiante_historico_id = '00000000-0000-4000-8000-00000000a002';
select count(*) as historicos_sin_duplicar from public.estudiantes_historicos where apellidos = 'Adulto A';
\echo '-- 1f ... pero el mismo año dos veces se rechaza'
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2027, '00000000-0000-4000-8000-00000000a002', 'x', 'adultos', 'x', 'x');
rollback;
\echo '-- 2 alumno de otro colegio'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select pc.c('a'), 2025, a.id, (select id from cursos where nombre='A1'), (select id from cursos where nombre='A1'), 'x', 'basica_regular', 'x', 'x' from alumnos a join cursos c on c.id=a.curso_id where c.nombre='B1' limit 1;
\echo '-- 2b estudiante histórico de otro colegio'
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2025, '00000000-0000-4000-8000-00000000b001', 'x', 'adultos', 'x', 'x');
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
\echo '-- 6b alumno y estudiante histórico a la vez'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, estudiante_historico_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, 2025, id, '00000000-0000-4000-8000-00000000a001', curso_id, curso_id, 'x', 'pie_opcion_4', 'x', 'x' from alumnos where colegio_id = pc.c('a') limit 1;
\echo '-- 6c ningún estudiante'
insert into public.resultados_anuales (colegio_id, anio_escolar, nivel_acta, modalidad, nombre_acta, documento_origen) values (pc.c('a'), 2025, 'x', 'adultos', 'x', 'x');
\echo '-- 6d adultos con curso del sistema'
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2025, '00000000-0000-4000-8000-00000000a002', (select id from cursos where nombre='A1'), 'x', 'adultos', 'x', 'x');
\echo '-- 6e básica regular sin curso del acta'
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, nivel_acta, modalidad, nombre_acta, documento_origen)
select colegio_id, 2025, id, curso_id, 'x', 'basica_regular', 'x', 'x' from alumnos limit 1;
\echo '-- 6f estudiante histórico con curso actual'
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
values (pc.c('a'), 2025, '00000000-0000-4000-8000-00000000a001', (select id from cursos where nombre='A1'), (select id from cursos where nombre='A2'), 'x', 'pie_opcion_4', 'x', 'x');
\echo '-- 7 borrar un alumno con resultado (sin notas, para que bloquee solo esta tabla)'
begin;
delete from calificaciones where alumno_id = (select alumno_id from resultados_anuales where alumno_id is not null order by alumno_id limit 1);
delete from alumnos where id = (select alumno_id from resultados_anuales where alumno_id is not null order by alumno_id limit 1);
rollback;
\echo '-- 7b borrar un estudiante histórico con resultado'
delete from estudiantes_historicos where id = '00000000-0000-4000-8000-00000000a001';
\echo '-- 8 aplicar la migración dos veces (en transacción, como apply_migration)'
begin;
\i supabase/migrations/20261217120000_resultados_anuales.sql
rollback;
select count(*) as filas_siguen from resultados_anuales;
\echo '-- 9 rollback con filas'
\i supabase/rollback/resultados_anuales_down.sql
\echo '-- 10 NULL permitidos (filas con nulos)'
select count(*) filter (where promedio_final is null), count(*) filter (where asistencia_pct is null) from resultados_anuales;
\echo '-- 11/12 rollback sin filas y reaplicación'
delete from resultados_anuales; delete from estudiantes_historicos;
\i supabase/rollback/resultados_anuales_down.sql
select to_regclass('public.resultados_anuales') is null and to_regclass('public.estudiantes_historicos') is null as tablas_eliminadas,
       to_regprocedure('private.resultados_anuales_coherencia()') is null as funcion_eliminada;
\i supabase/migrations/20261217120000_resultados_anuales.sql
select to_regclass('public.resultados_anuales') is not null as reaplicada;
