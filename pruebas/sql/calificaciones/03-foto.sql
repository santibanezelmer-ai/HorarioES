-- pc.foto(usuario): fotografía COMPLETA de lo que una cuenta puede hacer con calificaciones, tal como
-- la decide PostgreSQL con las políticas vigentes. Se compara antes / después de la migración /
-- después del rollback: deben ser idénticas línea por línea.
--
--   S <fila>              la fila es visible con SELECT
--   U <fila> <r>          UPDATE sin cambios (set nota = nota) sobre la fila: ok | 0 (filtrada) | err
--   D <fila> <r>          DELETE de la fila: ok | 0 | err
--   M <fila> <destino> <r> UPDATE que mueve la fila a otro colegio|curso|asignatura (WITH CHECK)
--   I <destino> <r>       INSERT de una nota en colegio|curso|asignatura
--
-- Todo se deshace: cada intento corre en un subbloque que termina lanzando una excepción propia.
-- Las filas y destinos se nombran por su clave legible (pc.nombre) para que el diff se entienda.

create function pc.nombre(p uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'calif:' || c.nombre || '/' || a.nombre || '/' || k.descripcion || '/' || al.apellidos
       from public.calificaciones k join public.cursos c on c.id = k.curso_id
       join public.asignaturas a on a.id = k.asignatura_id join public.alumnos al on al.id = k.alumno_id where k.id = p),
    (select 'colegio:' || nombre from public.colegios where id = p),
    (select 'curso:' || nombre from public.cursos where id = p),
    (select 'asig:' || nombre from public.asignaturas where id = p),
    p::text)
$$;

create function pc.foto(p_user uuid, p_movimientos boolean default true) returns setof text
language plpgsql as $$
declare
  filas uuid[];
  destinos uuid[][];
  r uuid;
  d uuid[];
  n int;
  res text;
  alumno uuid;
begin
  -- Como postgres (sin RLS): todas las filas y todos los destinos candidatos.
  select array_agg(id order by id) into filas from public.calificaciones;
  select array_agg(array[co.id, cu.id, a.id, (select min(al.id::text)::uuid from public.alumnos al where al.curso_id = cu.id)]
                   order by co.nombre, cu.nombre, a.nombre) into destinos
    from public.colegios co cross join public.cursos cu cross join public.asignaturas a
   where co.id in (pc.c('a'), pc.c('b'));

  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  return query select 'S ' || pc.nombre(k.id) from public.calificaciones k order by 1;

  foreach r in array filas loop
    begin
      update public.calificaciones set nota = nota where id = r;
      get diagnostics n = row_count; res := case when n > 0 then 'ok' else '0' end;
      raise exception using errcode = 'PC001';
    exception when sqlstate 'PC001' then null; when others then res := 'err:' || sqlstate;
    end;
    return next 'U ' || pc.nombre(r) || ' ' || res;
    begin
      delete from public.calificaciones where id = r;
      get diagnostics n = row_count; res := case when n > 0 then 'ok' else '0' end;
      raise exception using errcode = 'PC001';
    exception when sqlstate 'PC001' then null; when others then res := 'err:' || sqlstate;
    end;
    return next 'D ' || pc.nombre(r) || ' ' || res;
    if p_movimientos then
      foreach d slice 1 in array destinos loop
        begin
          update public.calificaciones set colegio_id = d[1], curso_id = d[2], asignatura_id = d[3] where id = r;
          get diagnostics n = row_count; res := case when n > 0 then 'ok' else '0' end;
          raise exception using errcode = 'PC001';
        exception when sqlstate 'PC001' then null; when others then res := 'err:' || sqlstate;
        end;
        return next 'M ' || pc.nombre(r) || ' ' || pc.nombre(d[1]) || '|' || pc.nombre(d[2]) || '|' || pc.nombre(d[3]) || ' ' || res;
      end loop;
    end if;
  end loop;

  foreach d slice 1 in array destinos loop
    begin
      insert into public.calificaciones (colegio_id, curso_id, alumno_id, asignatura_id, nota)
      values (d[1], d[2], d[4], d[3], 5.0);
      res := 'ok';
      raise exception using errcode = 'PC001';
    exception when sqlstate 'PC001' then null; when others then res := 'err:' || sqlstate;
    end;
    return next 'I ' || pc.nombre(d[1]) || '|' || pc.nombre(d[2]) || '|' || pc.nombre(d[3]) || ' ' || res;
  end loop;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Foto de todas las cuentas de prueba (01..27).
create function pc.foto_todas(p_movimientos boolean default true) returns setof text language sql as $$
  select lpad(n::text, 2, '0') || ' ' || f
    from generate_series(1, 27) n, lateral pc.foto(pc.u(n), p_movimientos) f
$$;

grant usage on schema pc to authenticated;
grant execute on function pc.nombre(uuid) to authenticated;
