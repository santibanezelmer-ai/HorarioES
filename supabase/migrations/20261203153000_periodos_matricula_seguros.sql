-- supabase/migrations/20261203153000_periodos_matricula_seguros.sql
-- Endurecimiento de Períodos de Matrícula:
--   1. Garantiza a nivel de BD que solo exista 1 período activo por colegio (índice único parcial).
--   2. Protege matrículas históricas exigiendo ON DELETE RESTRICT en la FK matriculas -> periodos_matricula.
--   3. Agrega RPCs atómicas con bloqueo transaccional de 64 bits por colegio (pg_advisory_xact_lock + hashtextextended)
--      ejecutables únicamente por service_role:
--      - public.guardar_periodo_matricula_atomico(...)
--      - public.activar_periodo_matricula_atomico(...)
--   4. Verifica permisos y objetos al cierre de la transacción (si algo falla, revierte todo).
--
-- NO ejecutar sin revisar primero las 4 consultas de diagnóstico en producción.
-- Rollback: supabase/rollback/periodos_matricula_seguros_down.sql

begin;

-- 0. Comprobación previa: abortar si algún colegio ya tiene más de 1 período activo
do $$
declare
  v_duplicados int;
begin
  if to_regclass('public.periodos_matricula') is null then
    raise exception 'No existe la tabla public.periodos_matricula';
  end if;

  select count(*) into v_duplicados
    from (
      select colegio_id
        from public.periodos_matricula
       where activo = true
       group by colegio_id
      having count(*) > 1
    ) t;

  if v_duplicados > 0 then
    raise exception 'Hay % colegio(s) con más de un período activo. Unifica los períodos activos antes de aplicar esta migración.', v_duplicados;
  end if;
end $$;

-- 1. Índice único parcial: impide 2 períodos activos simultáneos por colegio incluso bajo concurrencia
create unique index if not exists periodos_matricula_un_activo_por_colegio_idx
  on public.periodos_matricula (colegio_id)
  where activo;

-- 2. Proteger matrículas históricas: detectar cualquier FK matriculas -> periodos_matricula
--    por tablas relacionadas (sin depender del nombre de la restricción) y exigir ON DELETE RESTRICT
do $$
declare
  r record;
  v_cols text;
begin
  if to_regclass('public.matriculas') is null then
    raise exception 'No existe la tabla public.matriculas';
  end if;

  for r in
    select c.oid, c.conname, c.confdeltype, c.conkey
      from pg_constraint c
     where c.conrelid = 'public.matriculas'::regclass
       and c.confrelid = 'public.periodos_matricula'::regclass
       and c.contype = 'f'
  loop
    if r.confdeltype not in ('a', 'r') then
      select string_agg(quote_ident(a.attname), ', ' order by u.ord)
        into v_cols
        from unnest(r.conkey) with ordinality as u(attnum, ord)
        join pg_attribute a
          on a.attrelid = 'public.matriculas'::regclass
         and a.attnum = u.attnum;

      execute format('alter table public.matriculas drop constraint %I', r.conname);
      execute format(
        'alter table public.matriculas add constraint %I foreign key (%s) references public.periodos_matricula(id) on delete restrict',
        r.conname,
        v_cols
      );
      raise notice 'FK % sobre public.matriculas (%) actualizada a ON DELETE RESTRICT', r.conname, v_cols;
    end if;
  end loop;
end $$;

-- 3. RPC atómica para crear o actualizar un período (solo service_role)
create or replace function public.guardar_periodo_matricula_atomico(
  p_colegio_id uuid,
  p_periodo_id uuid,
  p_anio int,
  p_nombre text,
  p_fecha_inicio date,
  p_fecha_fin date,
  p_activo boolean,
  p_instrucciones text,
  p_requiere_documentos boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.periodos_matricula%rowtype;
  v_nombre text;
begin
  if p_colegio_id is null then
    raise exception 'colegio_id es obligatorio';
  end if;
  if p_anio is null or p_anio not between 2020 and 2040 then
    raise exception 'El año escolar debe estar entre 2020 y 2040';
  end if;
  v_nombre := btrim(coalesce(p_nombre, ''));
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 120 then
    raise exception 'El nombre del período debe tener entre 2 y 120 caracteres';
  end if;
  if p_fecha_inicio is null then
    raise exception 'La fecha de inicio es obligatoria';
  end if;
  if p_activo is null then
    raise exception 'El estado activo es obligatorio';
  end if;
  if p_fecha_fin is not null and p_fecha_fin < p_fecha_inicio then
    raise exception 'La fecha de término no puede ser anterior a la fecha de inicio';
  end if;

  -- Serializar cambios de períodos activos dentro del mismo establecimiento (lock 64-bit)
  perform pg_advisory_xact_lock(hashtextextended('periodo_matricula:' || p_colegio_id::text, 0));

  if p_periodo_id is not null then
    if not exists (
      select 1 from public.periodos_matricula
       where id = p_periodo_id and colegio_id = p_colegio_id
    ) then
      raise exception 'El período indicado no existe en este establecimiento';
    end if;
  end if;

  -- Diferenciar explícitamente la restricción UNIQUE (colegio_id, anio) de conflictos de activación
  if exists (
    select 1 from public.periodos_matricula
     where colegio_id = p_colegio_id
       and anio = p_anio
       and (p_periodo_id is null or id <> p_periodo_id)
  ) then
    raise exception 'Ya existe un período de matrícula para el año % en este establecimiento. Edítalo en lugar de crear uno duplicado.', p_anio
      using errcode = 'P0001';
  end if;

  if p_activo then
    update public.periodos_matricula
       set activo = false, updated_at = now()
     where colegio_id = p_colegio_id
       and activo = true
       and (p_periodo_id is null or id <> p_periodo_id);
  end if;

  if p_periodo_id is not null then
    update public.periodos_matricula
       set anio = p_anio,
           nombre = v_nombre,
           fecha_inicio = p_fecha_inicio,
           fecha_fin = p_fecha_fin,
           activo = p_activo,
           instrucciones = nullif(btrim(coalesce(p_instrucciones, '')), ''),
           requiere_documentos = coalesce(p_requiere_documentos, false),
           updated_at = now()
     where id = p_periodo_id
       and colegio_id = p_colegio_id
    returning * into v_row;
  else
    insert into public.periodos_matricula (
      colegio_id, anio, nombre, fecha_inicio, fecha_fin,
      activo, instrucciones, requiere_documentos
    ) values (
      p_colegio_id, p_anio, v_nombre, p_fecha_inicio, p_fecha_fin,
      p_activo, nullif(btrim(coalesce(p_instrucciones, '')), ''), coalesce(p_requiere_documentos, false)
    )
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.guardar_periodo_matricula_atomico(uuid, uuid, int, text, date, date, boolean, text, boolean)
  from public, anon, authenticated;
grant execute on function public.guardar_periodo_matricula_atomico(uuid, uuid, int, text, date, date, boolean, text, boolean)
  to service_role;

-- 4. RPC atómica para activar o cerrar un período existente (solo service_role)
create or replace function public.activar_periodo_matricula_atomico(
  p_colegio_id uuid,
  p_periodo_id uuid,
  p_activo boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.periodos_matricula%rowtype;
begin
  if p_colegio_id is null then
    raise exception 'colegio_id es obligatorio';
  end if;
  if p_periodo_id is null then
    raise exception 'periodo_id es obligatorio';
  end if;
  if p_activo is null then
    raise exception 'El estado activo es obligatorio';
  end if;

  -- Serializar cambios de períodos activos dentro del mismo establecimiento (lock 64-bit)
  perform pg_advisory_xact_lock(hashtextextended('periodo_matricula:' || p_colegio_id::text, 0));

  if not exists (
    select 1 from public.periodos_matricula
     where id = p_periodo_id and colegio_id = p_colegio_id
  ) then
    raise exception 'El período indicado no existe en este establecimiento';
  end if;

  if p_activo then
    update public.periodos_matricula
       set activo = false, updated_at = now()
     where colegio_id = p_colegio_id
       and activo = true
       and id <> p_periodo_id;
  end if;

  update public.periodos_matricula
     set activo = p_activo, updated_at = now()
   where id = p_periodo_id
     and colegio_id = p_colegio_id
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.activar_periodo_matricula_atomico(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.activar_periodo_matricula_atomico(uuid, uuid, boolean)
  to service_role;

-- 5. Revocar escritura y TRUNCATE de public, anon y authenticated sobre periodos_matricula
--    Se conserva únicamente SELECT para que el portal público (/c/$slug/matricula) y RLS sigan funcionando.
revoke insert, update, delete, truncate, references, trigger
  on public.periodos_matricula
  from public, anon, authenticated;

-- 6. Verificación final de permisos, índice y FK ON DELETE RESTRICT dentro de la misma transacción
do $$
declare
  f1 regprocedure := 'public.guardar_periodo_matricula_atomico(uuid, uuid, int, text, date, date, boolean, text, boolean)'::regprocedure;
  f2 regprocedure := 'public.activar_periodo_matricula_atomico(uuid, uuid, boolean)'::regprocedure;
  fn regprocedure;
  v_deltype "char";
begin
  if not exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and tablename = 'periodos_matricula'
       and indexname = 'periodos_matricula_un_activo_por_colegio_idx'
  ) then
    raise exception 'No se creó el índice único parcial periodos_matricula_un_activo_por_colegio_idx';
  end if;

  select c.confdeltype into v_deltype
    from pg_constraint c
   where c.conrelid = 'public.matriculas'::regclass
     and c.confrelid = 'public.periodos_matricula'::regclass
     and c.contype = 'f'
     and c.conname = 'matriculas_periodo_id_fkey';

  if v_deltype is distinct from 'r' then
    raise exception 'La FK matriculas_periodo_id_fkey no quedó con ON DELETE RESTRICT (confdeltype actual: %)', coalesce(v_deltype::text, 'inexistente');
  end if;

  if exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.matriculas'::regclass
       and c.confrelid = 'public.periodos_matricula'::regclass
       and c.contype = 'f'
       and c.confdeltype not in ('a', 'r')
  ) then
    raise exception 'Persiste una FK de matriculas hacia periodos_matricula sin ON DELETE RESTRICT/NO ACTION';
  end if;

  if has_table_privilege('anon', 'public.periodos_matricula', 'INSERT, UPDATE, DELETE, TRUNCATE')
     or has_table_privilege('authenticated', 'public.periodos_matricula', 'INSERT, UPDATE, DELETE, TRUNCATE') then
    raise exception 'anon o authenticated conserva privilegios de escritura/TRUNCATE sobre public.periodos_matricula';
  end if;

  if not has_table_privilege('anon', 'public.periodos_matricula', 'SELECT')
     or not has_table_privilege('authenticated', 'public.periodos_matricula', 'SELECT')
     or not has_table_privilege('service_role', 'public.periodos_matricula', 'SELECT')
     or not has_table_privilege('service_role', 'public.periodos_matricula', 'INSERT')
     or not has_table_privilege('service_role', 'public.periodos_matricula', 'UPDATE')
     or not has_table_privilege('service_role', 'public.periodos_matricula', 'DELETE') then
    raise exception 'Faltan privilegios requeridos (SELECT anon/authenticated o CRUD service_role) en public.periodos_matricula';
  end if;

  foreach fn in array array[f1, f2] loop
    if exists (
      select 1
        from pg_proc p
        cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as a
       where p.oid = fn::oid
         and a.grantee = 0
         and a.privilege_type = 'EXECUTE'
    ) then
      raise exception 'Permiso indebido: PUBLIC conserva EXECUTE sobre %', fn;
    end if;

    if has_function_privilege('anon', fn::oid, 'EXECUTE')
       or has_function_privilege('authenticated', fn::oid, 'EXECUTE') then
      raise exception 'Permiso indebido: anon o authenticated conserva EXECUTE sobre %', fn;
    end if;

    if not has_function_privilege('service_role', fn::oid, 'EXECUTE') then
      raise exception 'service_role no tiene EXECUTE sobre %', fn;
    end if;
  end loop;
end $$;

commit;
