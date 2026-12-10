-- Funciones de prueba (esquema prueba). Ejecutan cada operación como authenticated con el JWT del usuario
-- y revierten los cambios: no dejan datos.
create schema if not exists prueba;
create schema if not exists prueba;
create or replace function prueba.op(_sql text) returns text language plpgsql as $f$
declare n int;
begin
  begin
    execute _sql; get diagnostics n = row_count;
    raise exception using errcode = 'P0001', message = 'rb:' || n;
  exception when others then
    if sqlerrm like 'rb:%' then
      return case when _sql like 'insert%' then case when substr(sqlerrm, 4) = '1' then 'OK' else 'NO' end else substr(sqlerrm, 4) end;
    end if;
    return case when sqlstate = '42501' then 'RLS' else 'ERR:' || sqlstate end;
  end;
end $f$;
create or replace function prueba.perfil(_n text, _u uuid, _activo uuid, _propio uuid, _curso uuid, _ajeno uuid, _esperado text) returns text
language plpgsql as $f$
declare r text; c text := _activo::text; u text := _u::text;
begin
  update public.profiles set colegio_id = _activo where user_id = _u;
  perform set_config('request.jwt.claim.sub', u, true);
  set local role authenticated;
  r := concat_ws(' ',
    'veA=' || (select count(*) from public.anotaciones where colegio_id = 'c0000000-0000-0000-0000-00000000000a'),
    'veB=' || (select count(*) from public.anotaciones where colegio_id = 'c0000000-0000-0000-0000-00000000000b'),
    'propio=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (%L,%L,%L,%L,''t'')', c, _propio, _curso, u)),
    'cursoNulo=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (%L,%L,null,%L,''t'')', c, _propio, u)),
    'ajeno=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (%L,%L,null,%L,''t'')', c, _ajeno, u)),
    'cursoFalso=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (%L,%L,%L,%L,''t'')', c, _propio, case when _curso = 'f0000000-0000-0000-0000-000000000004' then 'f0000000-0000-0000-0000-000000000001' else 'f0000000-0000-0000-0000-000000000004' end, u)),
    'otroAutor=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (%L,%L,%L,''a0000000-0000-0000-0000-000000000002'',''t'')', c, _propio, _curso)),
    'upd=' || prueba.op('update public.anotaciones set valor = valor'),
    'del=' || prueba.op('delete from public.anotaciones'));
  reset role;
  return format('%-38s %s  %s', _n, case when _esperado is null then '' when r = _esperado then 'OK   ' else 'FALLO' end,
                r || case when _esperado is not null and r <> _esperado then E'\n        esperado: ' || _esperado else '' end);
end $f$;

create or replace function prueba.reemp(_n text, _u uuid, _esperado text) returns text language plpgsql as $f$
declare r text; u text := _u::text;
begin
  perform set_config('request.jwt.claim.sub', u, true);
  set local role authenticated;
  r := concat_ws(' ',
    'alumnos=' || coalesce((select string_agg(nombres, ',' order by nombres) from public.alumnos where nombres in ('x1a','x2a','x3a','x4a','y1a')), '-'),
    'cursos=' || coalesce((select string_agg(nombre, ',' order by nombre) from public.cursos where nombre in ('X1','X2','X3','X4','Y1')), '-'),
    'bloquesTitular=' || (select count(*) from public.schedule_slots where 'e0000000-0000-0000-0000-0000000000a1' in (docente_id, asistente_id) or docente_id = 'e0000000-0000-0000-0000-0000000000b1'),
    'anot=' || coalesce((select string_agg(al.nombres, ',' order by al.nombres) from public.anotaciones a join public.alumnos al on al.id = a.alumno_id where al.nombres in ('x1a','x2a','x3a','x4a','y1a')), '-'),
    'altaX1=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (''c0000000-0000-0000-0000-00000000000a'',''b1000000-0000-0000-0000-000000000001'',''f1000000-0000-0000-0000-000000000001'',%L,''t'')', u)),
    'altaX4=' || prueba.op(format('insert into public.anotaciones(colegio_id,alumno_id,curso_id,registrado_por,valor) values (''c0000000-0000-0000-0000-00000000000a'',''b1000000-0000-0000-0000-000000000004'',''f1000000-0000-0000-0000-000000000004'',%L,''t'')', u)),
    'upd=' || prueba.op('update public.anotaciones set valor = valor where valor = ''hist'''),
    'del=' || prueba.op('delete from public.anotaciones where valor = ''hist'''));
  reset role;
  return format('%-34s %s  %s', _n, case when _esperado is null then '     ' when r = _esperado then 'OK   ' else 'FALLO' end,
                r || case when _esperado is not null and r <> _esperado then E'\n        esperado: ' || _esperado else '' end);
end $f$;
grant execute on all functions in schema prueba to authenticated;

create or replace function prueba.app(_n int) returns text language plpgsql as $f$
declare yo uuid := ('e0000000-0000-0000-0000-0000000000'||_n)::uuid; col uuid := 'c0000000-0000-0000-0000-00000000000a';
 hoy date := (now() at time zone 'America/Santiago')::date; tit uuid[]; r text;
begin
  perform set_config('request.jwt.claim.sub', ('a0000000-0000-0000-0000-0000000000'||_n), true);
  set local role authenticated;
  -- 1) reemplazantes .eq(colegio).eq(docente).lte(fecha_inicio,hoy).gte(fecha_fin,hoy)
  select array_agg(titular_id) into tit from public.reemplazantes
   where colegio_id = col and docente_id = yo and fecha_inicio <= hoy and fecha_fin >= hoy;
  r := 'reemplazos=' || coalesce(array_length(tit,1),0);
  -- 2) schedule_slots .eq(colegio).or(docente_id.in.(yo,tit),asistente_id.in.(yo,tit))
  r := r || ' bloques=' || coalesce((select string_agg(c.nombre||':'||s.asignatura_id::text,',' order by c.nombre)
     from public.schedule_slots s join public.cursos c on c.id = s.curso_id
     where s.colegio_id = col and (s.docente_id = any (yo || coalesce(tit,'{}')) or s.asistente_id = any (yo || coalesce(tit,'{}')))),'-');
  -- 3) cursos .eq(colegio)  4) alumnos .eq(colegio).is(retirado_en,null)
  r := r || ' cursos=' || coalesce((select string_agg(nombre||'(jefe '||coalesce(left(prof_jefe_id::text,2)||right(prof_jefe_id::text,2),'-')||')',',' order by nombre) from public.cursos where colegio_id = col),'-');
  r := r || ' alumnos=' || coalesce((select string_agg(nombres,',' order by nombres) from public.alumnos where colegio_id = col and retirado_en is null),'-');
  return _n || ' ' || r;
end $f$;
grant execute on function prueba.app(int) to authenticated;

grant usage on schema prueba to authenticated; grant execute on all functions in schema prueba to authenticated;
