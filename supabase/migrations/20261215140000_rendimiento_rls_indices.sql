-- Rendimiento de RLS e índices de claves foráneas. NO cambia quién puede ver o modificar qué.
--
-- 1) Políticas RLS del esquema public: cada aparición de auth.uid() / auth.jwt() / auth.role()
--    se reescribe como ( SELECT auth.uid() AS uid ), la forma que recomienda Supabase
--    (asesor «auth_rls_initplan»). El valor es exactamente el mismo; la diferencia es que
--    PostgreSQL lo evalúa UNA vez por consulta (InitPlan) en lugar de una vez por fila.
--    Solo se toca el texto de USING / WITH CHECK: nombre, tabla, comando, roles y tipo
--    (permissive/restrictive) no cambian. El texto original queda respaldado para el rollback.
-- 2) Índices sobre claves foráneas usadas en filtros y uniones (asesor «unindexed_foreign_keys»).
--    Solo se crean si la columna existe y ningún índice la tiene ya como primera columna.
--
-- Rollback: supabase/rollback/rendimiento_rls_indices_down.sql (restaura cada política con su
-- texto original exacto y elimina solo los índices que creó esta migración).

do $$
declare
  r record;
  v_qual text;
  v_check text;
  v_sql text;
  v_antes int;
  v_despues int;
  v_resto int;
  v_cambiadas int := 0;
  v_indices int := 0;
  v_idx text;
  -- (tabla, columna): FKs que el asesor marca sin índice y que la aplicación usa al filtrar,
  -- unir o borrar en cascada. Se excluyen las de auditoría (registrado_por, asignado_por).
  v_fk text[][] := array[
    ['anotaciones','curso_id'], ['anotaciones','asignatura_id'],
    ['asistencias','colegio_id'],
    ['atrasos','curso_id'],
    ['calificaciones','colegio_id'], ['calificaciones','asignatura_id'],
    ['cursos','prof_jefe_id'],
    ['eventos_bloque','colegio_id'], ['eventos_bloque','docente_id'], ['eventos_bloque','asignatura_id'],
    ['libro_clases','colegio_id'], ['libro_clases','docente_id'], ['libro_clases','asignatura_id'],
    ['matricula_docentes_asignados','colegio_id'],
    ['matriculas','alumno_id'], ['matriculas','curso_asignado_id'], ['matriculas','curso_postula_id'],
    ['objetivos_aprendizaje','colegio_id'], ['objetivos_aprendizaje','asignatura_id'], ['objetivos_aprendizaje','unidad_id'],
    ['pie_plan','curso_id'], ['pie_plan','asignatura_id'], ['pie_plan','docente_titular_id'],
    ['planificaciones','asignatura_id'],
    ['reemplazantes','docente_id'], ['reemplazantes','titular_id'],
    ['retiros','alumno_id'], ['retiros','curso_id'],
    ['schedule_slots','asignatura_id'], ['schedule_slots','espacio_id'], ['schedule_slots','asistente_id'],
    ['solicitudes_docente','docente_id'], ['solicitudes_docente','enlace_id'],
    ['unidades_curriculares','colegio_id'], ['unidades_curriculares','asignatura_id']
  ];
  i int;
begin
  if to_regnamespace('rendimiento_priv') is not null then
    raise exception 'rendimiento_priv ya existe: la migración parece aplicada';
  end if;

  create schema rendimiento_priv;
  revoke all on schema rendimiento_priv from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema rendimiento_priv from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on schema rendimiento_priv from authenticated';
  end if;

  create table rendimiento_priv.politicas_originales (
    tablename text not null,
    policyname text not null,
    qual text,
    with_check text,
    primary key (tablename, policyname)
  );
  create table rendimiento_priv.indices_creados (nombre text primary key);

  select count(*) into v_antes from pg_policies where schemaname = 'public';

  -- 1) Políticas
  for r in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and coalesce(qual, '') || coalesce(with_check, '') ~ 'auth\.(uid|jwt|role)\(\)'
  loop
    v_qual := r.qual;
    v_check := r.with_check;
    -- Proteger las apariciones ya envueltas, envolver el resto y restaurar las protegidas.
    if v_qual is not null then
      v_qual := regexp_replace(v_qual, '\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)', '<<AUTH:\1>>', 'g');
      v_qual := regexp_replace(v_qual, 'auth\.(uid|jwt|role)\(\)', '( SELECT auth.\1() AS \1)', 'g');
      v_qual := regexp_replace(v_qual, '<<AUTH:(uid|jwt|role)>>', '( SELECT auth.\1() AS \1)', 'g');
    end if;
    if v_check is not null then
      v_check := regexp_replace(v_check, '\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)', '<<AUTH:\1>>', 'g');
      v_check := regexp_replace(v_check, 'auth\.(uid|jwt|role)\(\)', '( SELECT auth.\1() AS \1)', 'g');
      v_check := regexp_replace(v_check, '<<AUTH:(uid|jwt|role)>>', '( SELECT auth.\1() AS \1)', 'g');
    end if;
    if v_qual is not distinct from r.qual and v_check is not distinct from r.with_check then
      continue; -- ya estaba envuelta por completo
    end if;

    insert into rendimiento_priv.politicas_originales values (r.tablename, r.policyname, r.qual, r.with_check);

    v_sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
    if v_qual is distinct from r.qual then v_sql := v_sql || format(' using (%s)', v_qual); end if;
    if v_check is distinct from r.with_check then v_sql := v_sql || format(' with check (%s)', v_check); end if;
    execute v_sql;
    v_cambiadas := v_cambiadas + 1;
  end loop;

  select count(*) into v_despues from pg_policies where schemaname = 'public';
  if v_despues <> v_antes then
    raise exception 'el número de políticas cambió (% → %)', v_antes, v_despues;
  end if;
  -- Ninguna aparición sin envolver: se quitan las envueltas y no debe quedar ninguna.
  select count(*) into v_resto
    from pg_policies
   where schemaname = 'public'
     and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                        '\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)', '', 'g')
         ~ 'auth\.(uid|jwt|role)\(\)';
  if v_resto <> 0 then
    raise exception 'quedaron % políticas con auth.*() sin envolver', v_resto;
  end if;

  -- 2) Índices de claves foráneas
  for i in 1 .. array_length(v_fk, 1) loop
    continue when to_regclass('public.' || quote_ident(v_fk[i][1])) is null;
    continue when not exists (
      select 1 from pg_attribute
       where attrelid = ('public.' || quote_ident(v_fk[i][1]))::regclass
         and attname = v_fk[i][2] and not attisdropped);
    continue when exists (
      select 1 from pg_index x
        join pg_attribute a on a.attrelid = x.indrelid and a.attnum = x.indkey[0]
       where x.indrelid = ('public.' || quote_ident(v_fk[i][1]))::regclass
         and a.attname = v_fk[i][2]);
    v_idx := left('idx_' || v_fk[i][1] || '_' || v_fk[i][2], 63);
    execute format('create index %I on public.%I (%I)', v_idx, v_fk[i][1], v_fk[i][2]);
    insert into rendimiento_priv.indices_creados values (v_idx);
    v_indices := v_indices + 1;
  end loop;

  raise notice 'rendimiento: % políticas reescritas, % índices creados', v_cambiadas, v_indices;
end $$;
