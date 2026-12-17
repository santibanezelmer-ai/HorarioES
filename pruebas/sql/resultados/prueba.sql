-- Prueba local de 20261217120000_resultados_anuales (réplica calif_prueba, datos ficticios).
-- Cursos: A1, A2 (prof. jefe = cuenta 04), A3 en colegio A; B1 en colegio B. Cuenta 20 = familia de un alumno de A1.
\set ON_ERROR_STOP 1
\i supabase/migrations/20261217120000_resultados_anuales.sql

-- Un resultado por alumno ficticio (2 por curso). Un alumno de A1 tiene acta de A2 (curso distinto).
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, promedio_final, asistencia_pct, documento_origen)
select a.colegio_id, 2026, a.id, a.curso_id,
       case when c.nombre = 'A1' and a.id = (select min(x.id::text)::uuid from alumnos x where x.curso_id = c.id)
            then (select id from cursos where nombre = 'A2') else a.curso_id end,
       c.nombre, 'basica_regular', a.apellidos || ' ' || a.nombres,
       case when row_number() over (order by a.id) % 4 = 0 then null else 5.5 end,
       case when row_number() over (order by a.id) % 4 = 0 then null else 90 end, 'prueba.pdf'
from public.alumnos a join public.cursos c on c.id = a.curso_id;

-- Estudiantes históricos: PIE con acta en A2, adulto en A (sin curso) y adulto en B.
insert into public.estudiantes_historicos (id, colegio_id, nombres, apellidos, modalidad) values
  ('00000000-0000-4000-8000-00000000a001', pc.c('a'), 'Hist', 'Pie A', 'pie_opcion_4'),
  ('00000000-0000-4000-8000-00000000a002', pc.c('a'), 'Hist', 'Adulto A', 'adultos'),
  ('00000000-0000-4000-8000-00000000b001', pc.c('b'), 'Hist', 'Adulto B', 'adultos');
insert into public.resultados_anuales (colegio_id, anio_escolar, estudiante_historico_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, promedio_final, asistencia_pct, documento_origen) values
  (pc.c('a'), 2026, '00000000-0000-4000-8000-00000000a001', (select id from cursos where nombre = 'A2'), 'A2', 'pie_opcion_4', 'PIE A', 6.0, 95, 'prueba.pdf'),
  (pc.c('a'), 2026, '00000000-0000-4000-8000-00000000a002', null, '1er nivel', 'adultos', 'ADULTO A', 5.0, 80, 'prueba.pdf'),
  (pc.c('b'), 2026, '00000000-0000-4000-8000-00000000b001', null, '1er nivel', 'adultos', 'ADULTO B', 5.0, 80, 'prueba.pdf');

create temp table matriz (cuenta int, inserta text, actualiza int, borra int);
create temp table filas (cuenta int, resultado_id uuid);
create temp table hist (cuenta int, historico_id uuid);
grant all on matriz, filas, hist to authenticated;
do $$
declare n int; k int; ins text; upd int; del int;
begin
  for n in 1..27 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pc.u(n), 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into filas select n, id from public.resultados_anuales;
    insert into hist select n, id from public.estudiantes_historicos;
    begin
      insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
      select colegio_id, 2025, id, curso_id, curso_id, 'x', 'basica_regular', 'x', 'x' from public.alumnos limit 1;
      ins := 'PERMITIDO';
    exception when others then ins := 'denegado';
    end;
    begin
      insert into public.estudiantes_historicos (colegio_id, nombres, apellidos, modalidad) values (pc.c('a'), 'x', 'x', 'adultos');
      ins := ins || '/PERMITIDO';
    exception when others then ins := ins || '/denegado';
    end;
    begin
      update public.resultados_anuales set promedio_final = 7.0; get diagnostics upd = row_count;
      update public.estudiantes_historicos set nombres = 'x'; get diagnostics k = row_count; upd := upd + k;
    exception when others then upd := -1; end;
    begin
      delete from public.resultados_anuales; get diagnostics del = row_count;
      delete from public.estudiantes_historicos; get diagnostics k = row_count; del := del + k;
    exception when others then del := -1; end;
    reset role;
    insert into matriz values (n, ins, upd, del);
  end loop;
end $$;
-- Etiquetas resueltas como postgres: curso actual/curso del acta (H = estudiante histórico, AD = adultos sin curso).
select format('%s | ve: %s | históricos: %s | insert: %s | update: %s | delete: %s', m.cuenta,
  coalesce((select string_agg(et || ':' || cnt, ' ' order by et) from (
     select coalesce(ca.nombre, 'H') || '/' || coalesce(ct.nombre, 'AD') et, count(*) cnt
       from filas f join public.resultados_anuales r on r.id = f.resultado_id
       left join public.cursos ca on ca.id = r.curso_actual_id
       left join public.cursos ct on ct.id = r.curso_acta_id
      where f.cuenta = m.cuenta group by 1) x), '(nada)'),
  coalesce((select string_agg(h.apellidos, ',' order by h.apellidos) from hist x join public.estudiantes_historicos h on h.id = x.historico_id where x.cuenta = m.cuenta), '(nada)'),
  m.inserta,
  case m.actualiza when -1 then 'denegado' else m.actualiza::text end,
  case m.borra when -1 then 'denegado' else m.borra::text end)
from matriz m order by m.cuenta;

-- Escenarios adicionales (en transacción y revertidos): qué ve una cuenta «viewer» que no es personal
-- invitado ni familia reconocida. Debe ver NADA (en calificaciones vería todo el colegio).
create or replace function pg_temp.mirar(_nombre text, _n int) returns void language plpgsql as $$
declare r int; h int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pc.u(_n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into r from public.resultados_anuales;
  select count(*) into h from public.estudiantes_historicos;
  reset role;
  raise notice 'ESCENARIO % | cuenta % | resultados visibles: % | históricos visibles: %', _nombre, _n, r, h;
end $$;
begin;
select pg_temp.mirar('viewer invitado (antes)', 9);
delete from public.invitaciones where role::text = 'viewer';
select pg_temp.mirar('viewer SIN invitación', 9);
rollback;
begin;
select pg_temp.mirar('familia reconocida (antes)', 20);
update public.alumnos set apoderado = null
 where apoderado ilike '%' || (select email from auth.users where id = pc.u(20)) || '%';
select pg_temp.mirar('familia con vínculo eliminado', 20);
rollback;
