-- Verificación de equivalencia EN PRODUCCIÓN, SOLO LECTURA (transacción read only, sin crear nada).
-- Para cada cuenta de auth.users y cada destino colegio|curso|asignatura (los de calificaciones y los
-- de bloques con asignatura) compara:
--   * las expresiones ORIGINALES de members_select_calificaciones y write_calificaciones, literales,
--     evaluadas COMO EL USUARIO (rol authenticated + JWT: incluye el RLS de cursos y bloques), con
--   * las expresiones NUEVAS de la migración 20261215150000, con el contexto calculado con los mismos
--     cuerpos que las funciones calif_rls (sin bloques cruzados: si una cuenta los tuviera, se marca
--     CRUZADO y esa cuenta debe verificarse aparte).
-- Se ejecuta por tandas para no cargar la base: reemplazar __OFF__ / __LIM__ (p. ej. 0/5, 5/5, ...).
-- Resultado del 2026-12-15 en resultados/equivalencia-produccion.txt.
begin; set transaction read only; set local statement_timeout = '40s';
do $$
declare
  usuarios uuid[];
  t_col uuid[]; t_cur uuid[]; t_asig uuid[]; t_filas int[];
  u uuid; i int;
  v_super boolean; v_ucid uuid;
  a_total uuid[]; a_rol uuid[]; a_edit uuid[]; k_jef text[]; k_slot text[]; k_prop text[]; v_cruz boolean;
  o_sel boolean; o_wr boolean; n_sel boolean; n_wr boolean;
  res text := ''; mal int; filas_sel int; tri_wr int;
begin
  select array_agg(id order by id) into usuarios from (
    select id from auth.users order by id offset __OFF__ limit __LIM__) x;
  -- Destinos: los de calificaciones (con su cantidad de filas) y los de bloques con asignatura.
  select array_agg(col order by col, cur, asig), array_agg(cur order by col, cur, asig),
         array_agg(asig order by col, cur, asig), array_agg(n order by col, cur, asig)
    into t_col, t_cur, t_asig, t_filas
    from (select col, cur, asig, sum(n)::int n from (
            select colegio_id col, curso_id cur, asignatura_id asig, count(*) n from public.calificaciones group by 1,2,3
            union all
            select distinct colegio_id, curso_id, asignatura_id, 0 from public.schedule_slots where asignatura_id is not null) z
          group by 1,2,3) y;
  foreach u in array usuarios loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    -- Contexto nuevo: cuerpos idénticos a las funciones de la migración (se evalúan como postgres = DEFINER).
    v_super := private.is_superadmin(u);
    v_ucid := private.user_colegio_id(u);
    select coalesce(array_agg(distinct ur.colegio_id), '{}') into a_rol from public.user_roles ur
     where ur.user_id = u and ur.colegio_id is not null and private.has_any_role(u, ur.colegio_id);
    select coalesce(array_agg(distinct ur.colegio_id), '{}') into a_total from public.user_roles ur
     where ur.user_id = u and ur.colegio_id is not null and private.has_any_role(u, ur.colegio_id)
       and not private.is_docente_only(u, ur.colegio_id);
    select coalesce(array_agg(distinct ur.colegio_id), '{}') into a_edit from public.user_roles ur
     where ur.user_id = u and ur.colegio_id is not null and private.can_edit(u, ur.colegio_id);
    select coalesce(array_agg(distinct c.id::text || '|' || c.colegio_id::text), '{}') into k_jef
      from public.docentes d join public.cursos c on c.colegio_id = d.colegio_id and c.prof_jefe_id = d.id
     where d.user_id = u;
    select coalesce(array_agg(distinct c.id::text || '|' || s.asignatura_id::text || '|' || c.colegio_id::text), '{}') into k_slot
      from public.docentes d join public.schedule_slots s on s.colegio_id = d.colegio_id and (s.docente_id = d.id or s.asistente_id = d.id)
      join public.cursos c on c.id = s.curso_id and c.colegio_id = s.colegio_id
     where d.user_id = u and s.asignatura_id is not null;
    select exists (select 1 from public.docentes d join public.schedule_slots s on s.colegio_id = d.colegio_id and (s.docente_id = d.id or s.asistente_id = d.id)
      join public.cursos c on c.id = s.curso_id and c.colegio_id <> s.colegio_id where d.user_id = u and s.asignatura_id is not null) into v_cruz;
    select coalesce(array_agg(distinct s.colegio_id::text || '|' || s.curso_id::text || '|' || s.asignatura_id::text), '{}') into k_prop
      from public.docentes d join public.schedule_slots s on s.colegio_id = d.colegio_id and (s.docente_id = d.id or s.asistente_id = d.id)
     where d.user_id = u and s.asignatura_id is not null;

    execute 'set local role authenticated';
    mal := 0; filas_sel := 0; tri_wr := 0;
    for i in 1 .. array_length(t_col, 1) loop
      -- Expresiones ORIGINALES, literales, evaluadas como el usuario (RLS de cursos/bloques incluido).
      execute $q$ select private.has_any_role((select auth.uid()), $1) and ((not private.is_docente_only((select auth.uid()), $1)) or exists (
          select 1 from public.cursos c where c.id = $2 and c.colegio_id = $1 and (c.prof_jefe_id = private.my_docente_id((select auth.uid()), c.colegio_id)
            or exists (select 1 from public.schedule_slots s where s.curso_id = c.id and s.asignatura_id = $3
                         and (s.docente_id = private.my_docente_id((select auth.uid()), s.colegio_id) or s.asistente_id = private.my_docente_id((select auth.uid()), s.colegio_id)))))) $q$
        into o_sel using t_col[i], t_cur[i], t_asig[i];
      execute $q$ select private.can_edit((select auth.uid()), $1) or (($1 = private.user_colegio_id((select auth.uid()))) and exists (
          select 1 from public.schedule_slots s where s.colegio_id = $1 and s.curso_id = $2 and s.asignatura_id = $3
            and (s.docente_id = private.my_docente_id((select auth.uid()), s.colegio_id) or s.asistente_id = private.my_docente_id((select auth.uid()), s.colegio_id)))) $q$
        into o_wr using t_col[i], t_cur[i], t_asig[i];
      -- Expresiones NUEVAS con el contexto calculado una vez (sin bloques cruzados en producción).
      n_sel := v_super or t_col[i] = any (a_total) or (t_col[i] = any (a_rol) and (
                 (t_cur[i]::text || '|' || t_col[i]::text) = any (k_jef)
              or (t_cur[i]::text || '|' || t_asig[i]::text || '|' || t_col[i]::text) = any (k_slot)));
      n_wr := v_super or t_col[i] = any (a_edit) or (t_col[i] = v_ucid and t_col[i] = any (a_rol)
              and (t_col[i]::text || '|' || t_cur[i]::text || '|' || t_asig[i]::text) = any (k_prop));
      if coalesce(o_sel, false) <> coalesce(n_sel, false) or coalesce(o_wr, false) <> coalesce(n_wr, false) then mal := mal + 1; end if;
      if coalesce(o_sel, false) then filas_sel := filas_sel + t_filas[i]; end if;
      if coalesce(o_wr, false) then tri_wr := tri_wr + 1; end if;
    end loop;
    execute 'reset role';
    res := res || left(u::text, 8) || ' filas_lectura=' || filas_sel || ' destinos_escritura=' || tri_wr
               || case when v_cruz then ' CRUZADO' else '' end || ' diferencias=' || mal || '; ';
  end loop;
  perform set_config('prueba.res', array_length(t_col, 1) || ' destinos | ' || res, true);
end $$;
select current_setting('prueba.res');
commit;
