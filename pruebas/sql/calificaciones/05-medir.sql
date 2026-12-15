-- Medición reproducible y comparación de acceso sobre los datos a escala (04-escala.sql).

-- Mediana (ms) de p_reps ejecuciones de la consulta, como la cuenta p_user (rol authenticated + JWT).
-- Se descarta 1 ejecución de calentamiento. EXECUTE en cada vuelta: sin planes en caché.
create function pc.medir(p_user uuid, p_consulta text, p_reps int default 7, out mediana_ms numeric, out filas bigint)
language plpgsql as $$
declare
  t0 timestamptz;
  tiempos numeric[] := '{}';
  i int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute 'select count(*) from (' || p_consulta || ') x' into filas;          -- calentamiento
  for i in 1 .. p_reps loop
    t0 := clock_timestamp();
    execute 'select count(*) from (' || p_consulta || ') x' into filas;
    tiempos := tiempos || (extract(epoch from clock_timestamp() - t0) * 1000)::numeric;
  end loop;
  execute 'reset role';
  select round(percentile_cont(0.5) within group (order by t)::numeric, 1) into mediana_ms from unnest(tiempos) t;
end $$;

-- Cuentas medidas: los 18 docentes de P, admin, UTP, editor, viewer, superadmin y admin de otro colegio.
create view pc.cuentas_escala as
  select 'docente ' || lpad(k::text, 2, '0') as cuenta, pc.e('doc', k) as id from generate_series(1, 18) k
  union all select 'admin P', pc.e('admin', 1)
  union all select 'utp P', pc.e('utp', 1)
  union all select 'editor P', pc.e('editor', 1)
  union all select 'viewer P', pc.e('viewer', 1)
  union all select 'superadmin', pc.e('super', 1)
  union all select 'admin Q', pc.e('adminq', 1);

-- Consultas de la aplicación: lista completa (ResumenAcademicoDocente / informes) y la pantalla de
-- calificaciones (curso + asignatura, índice idx_calif_curso_asig).
create function pc.consulta(p_tipo text) returns text language sql immutable as $$
  select case p_tipo
    when 'lista' then 'select id, alumno_id, nota, descripcion, fecha, ponderacion from public.calificaciones order by fecha'
    when 'pantalla' then format('select id, alumno_id, nota, descripcion, fecha, ponderacion from public.calificaciones '
                                'where curso_id = %L and asignatura_id = %L order by fecha',
                                pc.e('cursoP', 1), pc.e('asigP', 8))
  end
$$;

-- Huella de acceso a escala por cuenta: filas visibles, filas que UPDATE/DELETE alcanzan y destinos
-- (colegio P × sus cursos × sus asignaturas, 637) donde INSERT se permite. Todo se deshace.
create function pc.foto_escala(p_user uuid) returns text language plpgsql as $$
declare
  dest uuid[][];
  d uuid[];
  vis text; upd text; del text; ins text := '';
  n int;
begin
  select array_agg(array[cu.colegio_id, cu.id, a.id, (select min(al.id::text)::uuid from public.alumnos al where al.curso_id = cu.id)]
                   order by cu.id, a.id)
    into dest from public.cursos cu join public.asignaturas a on a.colegio_id = cu.colegio_id
   where cu.colegio_id = pc.e('colegioP', 1);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) || ':' || coalesce(md5(string_agg(id::text, ',' order by id)), '-') into vis from public.calificaciones;
  begin
    with x as (update public.calificaciones set nota = nota returning id)
    select count(*) || ':' || coalesce(md5(string_agg(id::text, ',' order by id)), '-') into upd from x;
    raise exception using errcode = 'PC001';
  exception when sqlstate 'PC001' then null; when others then upd := 'err:' || sqlstate;
  end;
  begin
    with x as (delete from public.calificaciones returning id)
    select count(*) || ':' || coalesce(md5(string_agg(id::text, ',' order by id)), '-') into del from x;
    raise exception using errcode = 'PC001';
  exception when sqlstate 'PC001' then null; when others then del := 'err:' || sqlstate;
  end;
  foreach d slice 1 in array dest loop
    begin
      insert into public.calificaciones (colegio_id, curso_id, alumno_id, asignatura_id, nota) values (d[1], d[2], d[4], d[3], 5.0);
      ins := ins || '1';
      raise exception using errcode = 'PC001';
    exception when sqlstate 'PC001' then null; when others then ins := ins || '0';
    end;
  end loop;
  execute 'reset role';
  return 'S=' || vis || ' U=' || upd || ' D=' || del || ' I=' || length(replace(ins, '0', '')) || ':' || md5(ins);
end $$;
