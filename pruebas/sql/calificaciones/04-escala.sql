-- Datos ficticios con el VOLUMEN y la FORMA de producción (conteos leídos el 2026-12-15 con SELECT de
-- solo lectura; no se copió ningún dato real). Determinista: md5 de claves fijas.
--   Colegio P (producción): 13 cursos, 49 asignaturas, 32 fichas docentes (17 con cuenta), ~415 bloques
--     (~65 con asistente), 176 alumnos, ~1.330 notas en 20 pares curso/asignatura, profesor jefe en
--     los 13 cursos; roles: 4 admin, 2 UTP, 2 editor, 1 viewer, 18 docente.
--   Colegios Q, R, S (prueba): 22/9/20 cursos, 24/15/24 asignaturas, 57/27/37 fichas sin cuenta,
--     ~627/284/464 bloques, sin notas, 1 admin cada uno.
-- Cuentas: pc.e('doc', n) docentes 1..18 de P (18 sin ficha), pc.e('admin', n) 1..4, pc.e('utp', n),
-- pc.e('editor', n), pc.e('viewer', 1), pc.e('adminq'|'adminr'|'admins', 1), pc.e('super', 1).

create function pc.e(tipo text, n int) returns uuid language sql immutable as
  $$ select md5('escala:' || tipo || ':' || n)::uuid $$;

do $$
declare
  col record;
  -- (sin variables: los índices son columnas de generate_series)
begin
  for col in select * from (values
      ('P', 13, 49, 32, 32, 'produccion'), ('Q', 22, 24, 57, 29, 'prueba'),
      ('R', 9, 15, 27, 32, 'prueba'), ('S', 20, 24, 37, 23, 'prueba')
    ) as t(c, ncursos, nasig, ndoc, nslots, tipo)
  loop
    insert into public.colegios (id, nombre, slug, owner_id, tipo)
    values (pc.e('colegio' || col.c, 1), 'Escala ' || col.c, 'escala-' || lower(col.c), pc.e('admin', 1), col.tipo);
    insert into public.asignaturas (id, colegio_id, nombre)
    select pc.e('asig' || col.c, k), pc.e('colegio' || col.c, 1), 'Asig ' || col.c || k from generate_series(1, col.nasig) k;
    insert into public.docentes (id, colegio_id, nombre, user_id)
    select pc.e('ficha' || col.c, k), pc.e('colegio' || col.c, 1), 'Ficha ' || col.c || k,
           case when col.c = 'P' and k <= 17 then pc.e('doc', k) end
      from generate_series(1, col.ndoc) k;
    insert into public.cursos (id, colegio_id, nombre, prof_jefe_id)
    select pc.e('curso' || col.c, i), pc.e('colegio' || col.c, 1), 'Curso ' || col.c || i,
           case when col.c in ('P', 'R') and i <= col.ndoc then pc.e('ficha' || col.c, i) end
      from generate_series(1, col.ncursos) i;
    -- Bloques: cada curso usa 8 asignaturas; el docente depende de (curso, asignatura).
    insert into public.schedule_slots (colegio_id, curso_id, dia, slot, asignatura_id, docente_id, asistente_id)
    select pc.e('colegio' || col.c, 1), pc.e('curso' || col.c, i), 1 + p / 7, p % 7,
           pc.e('asig' || col.c, 1 + (i * 7 + p % 8) % col.nasig),
           pc.e('ficha' || col.c, 1 + (i * 3 + p % 8) % col.ndoc),
           case when col.c = 'P' and (i + p) % 6 = 0 then pc.e('ficha' || col.c, 1 + (i * 3 + p % 8 + 5) % col.ndoc) end
      from generate_series(1, col.ncursos) i, generate_series(0, col.nslots - 1) p;
  end loop;

  -- Alumnos de P: 176 repartidos en 13 cursos.
  insert into public.alumnos (id, colegio_id, curso_id, nombres, apellidos)
  select pc.e('alumno', a), pc.e('colegioP', 1), pc.e('cursoP', 1 + (a - 1) % 13), 'Alumno', 'E' || a
    from generate_series(1, 176) a;

  -- Notas de P: 20 pares (cursos 1..10 × las asignaturas de las posiciones 0 y 1), 5 evaluaciones.
  insert into public.calificaciones (colegio_id, curso_id, alumno_id, asignatura_id, nota, descripcion, fecha)
  select pc.e('colegioP', 1), pc.e('cursoP', i), al.id, pc.e('asigP', 1 + (i * 7 + p) % 49),
         4.0 + ((ev + p) % 3), 'Evaluación ' || ev, date '2026-03-01' + ev * 20
    from generate_series(1, 10) i, generate_series(0, 1) p, generate_series(1, 5) ev,
         lateral (select id from public.alumnos where curso_id = pc.e('cursoP', i)) al;

  -- Cuentas y roles
  insert into auth.users (id, email, email_confirmed_at)
  select u, 'escala' || row_number() over () || '@x.cl', now() from (
    select pc.e('doc', k) u from generate_series(1, 18) k
    union all select pc.e('admin', k) from generate_series(1, 4) k
    union all select pc.e('utp', k) from generate_series(1, 2) k
    union all select pc.e('editor', k) from generate_series(1, 2) k
    union all select pc.e('viewer', 1) union all select pc.e('super', 1)
    union all select pc.e('adminq', 1) union all select pc.e('adminr', 1) union all select pc.e('admins', 1)) x;
  insert into public.profiles (user_id, email, colegio_id)
  select id, email, case when id = pc.e('super', 1) then null
                         when id = pc.e('adminq', 1) then pc.e('colegioQ', 1)
                         when id = pc.e('adminr', 1) then pc.e('colegioR', 1)
                         when id = pc.e('admins', 1) then pc.e('colegioS', 1)
                         else pc.e('colegioP', 1) end
    from auth.users where email like 'escala%';
  insert into public.user_roles (user_id, colegio_id, role)
  select pc.e('doc', k), pc.e('colegioP', 1), 'docente'::public.app_role from generate_series(1, 18) k
  union all select pc.e('admin', k), pc.e('colegioP', 1), 'admin' from generate_series(1, 4) k
  union all select pc.e('utp', k), pc.e('colegioP', 1), 'utp' from generate_series(1, 2) k
  union all select pc.e('editor', k), pc.e('colegioP', 1), 'editor' from generate_series(1, 2) k
  union all select pc.e('viewer', 1), pc.e('colegioP', 1), 'viewer'
  union all select pc.e('super', 1), null, 'superadmin'
  union all select pc.e('adminq', 1), pc.e('colegioQ', 1), 'admin'
  union all select pc.e('adminr', 1), pc.e('colegioR', 1), 'admin'
  union all select pc.e('admins', 1), pc.e('colegioS', 1), 'admin';
  insert into public.invitaciones (colegio_id, email, role, accepted_at)
  select pc.e('colegioP', 1), email, 'viewer', now() from auth.users where id = pc.e('viewer', 1);
end $$;

analyze;
