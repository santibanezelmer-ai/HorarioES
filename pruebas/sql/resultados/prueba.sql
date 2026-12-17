-- Prueba local de 20261217120000_resultados_anuales (réplica calif_prueba, datos ficticios).
\set ON_ERROR_STOP 1
\i supabase/migrations/20261217120000_resultados_anuales.sql

-- Un resultado por alumno ficticio (2 por curso), como postgres.
insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, promedio_final, asistencia_pct, documento_origen)
select a.colegio_id, 2026, a.id, a.curso_id, a.curso_id, c.nombre, 'basica_regular', a.apellidos || ' ' || a.nombres,
       case when row_number() over (order by a.id) % 4 = 0 then null else 5.5 end,
       case when row_number() over (order by a.id) % 4 = 0 then null else 90 end, 'prueba.pdf'
from public.alumnos a join public.cursos c on c.id = a.curso_id;

create temp table matriz (cuenta int, visibles text, inserta text, actualiza int, borra int);
grant all on matriz to authenticated;
do $$
declare n int; vis text; ins text; upd int; del int;
begin
  for n in 1..27 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pc.u(n), 'role', 'authenticated')::text, true);
    set local role authenticated;
    select coalesce(string_agg(c.nombre || ':' || cnt, ' ' order by c.nombre), '(nada)') into vis
      from (select curso_actual_id, count(*) cnt from public.resultados_anuales group by 1) r
      join public.cursos c on c.id = r.curso_actual_id;
    begin
      insert into public.resultados_anuales (colegio_id, anio_escolar, alumno_id, curso_actual_id, curso_acta_id, nivel_acta, modalidad, nombre_acta, documento_origen)
      select colegio_id, 2025, id, curso_id, curso_id, 'x', 'basica_regular', 'x', 'x' from public.alumnos limit 1;
      ins := 'PERMITIDO';
    exception when others then ins := 'denegado';
    end;
    begin update public.resultados_anuales set promedio_final = 7.0; get diagnostics upd = row_count;
    exception when others then upd := -1; end;
    begin delete from public.resultados_anuales; get diagnostics del = row_count;
    exception when others then del := -1; end;
    reset role;
    insert into matriz values (n, vis, ins, upd, del);
  end loop;
end $$;
select format('%s | ve: %s | insert: %s | update: %s | delete: %s', cuenta, visibles, inserta,
              case actualiza when -1 then 'denegado' else actualiza::text end,
              case borra when -1 then 'denegado' else borra::text end) from matriz order by cuenta;
