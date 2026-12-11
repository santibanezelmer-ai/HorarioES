-- 20261211120200_matricula_correcciones.sql   (Matrícula · paso 4 de 4)
-- Corrección auditada de antecedentes de una matrícula ya oficializada.
--
-- Problema: tras 20261211120100 una matrícula «aprobada» queda bloqueada (solo cambian sus
-- observaciones internas, el retiro y los antecedentes complementarios). Eso protege el registro
-- histórico, pero impide corregir errores administrativos legítimos (RUN mal digitado, apellido
-- con error, teléfono del apoderado, etc.).
--
-- Solución: la ficha oficializada NO se vuelve editable. Se agrega una acción explícita:
--   public.corregir_matricula_oficializada(matricula, cambios jsonb, motivo)
-- que:
--   - solo pueden usar quienes pueden oficializar (Administración, Dirección o autorizados);
--   - exige un motivo (10 a 500 caracteres);
--   - solo admite una lista cerrada de campos de datos personales y del apoderado. Nunca cambia
--     número de matrícula, colegio, período, estudiante vinculado, estado, curso, fechas ni
--     quién oficializó;
--   - valida el RUN y que no quede duplicado en el período ni en la nómina del colegio;
--   - propaga a la ficha del estudiante (alumnos) solo los campos corregidos que la oficialización
--     copió allí (nombres, apellidos, RUN, fecha de nacimiento, apoderado y teléfono);
--   - guarda el antes y el después en public.matricula_correcciones (solo inserción: no se puede
--     editar ni borrar desde la API ni con el rol de la aplicación) y una línea en change_log.
--
-- También acepta fichas aún no oficializadas (solicitada, en revisión, observada, verificada), para
-- que una corrección de RUN u otro dato quede con el mismo registro de antes, después, motivo y
-- responsable. En ese caso la usan quienes pueden verificar; una ficha «verificada» vuelve a
-- «en revisión»; no se toca la nómina (aún no hay estudiante vinculado).
--
-- No modifica datos existentes. Rollback: supabase/rollback/matricula_correcciones_down.sql
-- Requiere 20261211120100_matricula_oficializacion.sql.
begin;

do $$
begin
  if to_regprocedure('matricula_priv.puede_aprobar_usuario(uuid, uuid)') is null
     or to_regprocedure('matricula_priv.puede_verificar(uuid)') is null then
    raise exception 'Falta 20261211120100_matricula_oficializacion.sql';
  end if;
  if to_regprocedure('public.normalizar_rut(text)') is null then
    raise exception 'Falta public.normalizar_rut(text)';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Historial de correcciones (solo inserción)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.matricula_correcciones (
  id              uuid primary key default gen_random_uuid(),
  matricula_id    uuid not null references public.matriculas(id) on delete restrict,
  colegio_id      uuid not null,
  campos          text[] not null,
  antes           jsonb not null,
  despues         jsonb not null,
  alumno_id       uuid,
  alumno_antes    jsonb,
  alumno_despues  jsonb,
  motivo          text not null check (char_length(btrim(motivo)) between 10 and 500),
  corregido_por   uuid not null,
  corregido_en    timestamptz not null default now()
);
create index if not exists idx_matricula_correcciones_matricula
  on public.matricula_correcciones (matricula_id, corregido_en desc);

comment on table public.matricula_correcciones is
  'Correcciones auditadas de matrículas oficializadas (antes/después, motivo, autor). Solo inserción.';

alter table public.matricula_correcciones enable row level security;
revoke all on public.matricula_correcciones from anon, authenticated;
grant select on public.matricula_correcciones to authenticated;

drop policy if exists matricula_correcciones_lectura on public.matricula_correcciones;
create policy matricula_correcciones_lectura on public.matricula_correcciones
  for select to authenticated
  using (matricula_priv.puede_verificar(colegio_id));

-- Inmutable: ni la aplicación ni una función mal escrita pueden reescribir el historial.
create or replace function matricula_priv.historial_inmutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'El historial de correcciones de matrícula no se modifica ni se elimina'
    using errcode = '42501';
end $$;
drop trigger if exists trg_matricula_correcciones_inmutable on public.matricula_correcciones;
create trigger trg_matricula_correcciones_inmutable
  before update or delete on public.matricula_correcciones
  for each row execute function matricula_priv.historial_inmutable();

-- ---------------------------------------------------------------------------------------------
-- 2. Campos corregibles
-- ---------------------------------------------------------------------------------------------
create or replace function matricula_priv.campos_corregibles()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'estudiante_nombres', 'estudiante_apellidos', 'estudiante_rut', 'estudiante_fecha_nacimiento',
    'estudiante_genero', 'estudiante_nacionalidad', 'estudiante_direccion', 'estudiante_comuna',
    'estudiante_region', 'estudiante_vive_con', 'es_pie', 'diagnostico_pie', 'prevision_salud',
    'alergias_enfermedades', 'medicamentos',
    'apoderado_titular_nombres', 'apoderado_titular_apellidos', 'apoderado_titular_rut',
    'apoderado_titular_parentesco', 'apoderado_titular_telefono', 'apoderado_titular_email',
    'apoderado_titular_direccion', 'apoderado_titular_nivel_estudios', 'apoderado_titular_ocupacion',
    'apoderado_suplente_nombres', 'apoderado_suplente_rut', 'apoderado_suplente_telefono',
    'apoderado_suplente_parentesco', 'apoderado_suplente_email',
    'colegio_procedencia', 'repite_grado', 'prioritario_preferente', 'observaciones_apoderado'
  ]::text[];
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. RPC de corrección
-- ---------------------------------------------------------------------------------------------
create or replace function public.corregir_matricula_oficializada(
  p_matricula_id uuid, p_cambios jsonb, p_motivo text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_motivo   text := btrim(coalesce(p_motivo, ''));
  m          public.matriculas%rowtype;
  n          public.matriculas%rowtype;
  v_limpios  jsonb := '{}'::jsonb;
  v_desc     text[];
  v_campos   text[] := '{}';
  v_antes    jsonb := '{}'::jsonb;
  v_despues  jsonb := '{}'::jsonb;
  v_k        text;
  v_v        jsonb;
  v_run      text;
  v_dup      text;
  a          public.alumnos%rowtype;
  v_a_antes  jsonb;
  v_a_desp   jsonb;
  v_id       uuid;
  v_oficial  boolean;
begin
  if v_uid is null then
    raise exception 'No autorizado para corregir matrículas' using errcode = '42501';
  end if;
  if p_matricula_id is null or p_cambios is null or jsonb_typeof(p_cambios) <> 'object'
     or p_cambios = '{}'::jsonb then
    raise exception 'Indique los datos a corregir' using errcode = '22023';
  end if;

  select * into m from public.matriculas where id = p_matricula_id for update;
  if not found then
    raise exception 'Matrícula no encontrada' using errcode = 'P0002';
  end if;
  v_oficial := m.estado::text in ('aprobada', 'retirada');
  if v_oficial then
    if not matricula_priv.puede_aprobar_usuario(v_uid, m.colegio_id) then
      raise exception 'No autorizado para corregir matrículas oficializadas. Solo pueden hacerlo Administración, Dirección o usuarios autorizados para oficializar.'
        using errcode = '42501';
    end if;
  elsif m.estado::text in ('solicitada', 'en_revision', 'observada', 'verificada') then
    -- Ficha aún no oficializada: la corrigen quienes pueden verificarla, con el mismo registro.
    if not matricula_priv.puede_verificar_usuario(v_uid, m.colegio_id) then
      raise exception 'No autorizado para corregir esta ficha. Solo pueden hacerlo quienes verifican u oficializan matrículas.'
        using errcode = '42501';
    end if;
  else
    raise exception 'Esta ficha no admite correcciones en su estado actual (%)', m.estado using errcode = '22023';
  end if;
  if char_length(v_motivo) < 10 or char_length(v_motivo) > 500 then
    raise exception 'Indique el motivo de la corrección (entre 10 y 500 caracteres)' using errcode = '22023';
  end if;

  select array_agg(k order by k) into v_desc
    from jsonb_object_keys(p_cambios) k
   where k <> all (matricula_priv.campos_corregibles());
  if v_desc is not null then
    raise exception 'Estos datos no se pueden corregir en una matrícula oficializada: %', array_to_string(v_desc, ', ')
      using errcode = '42501';
  end if;

  -- Textos sin espacios sobrantes; vacío = sin dato.
  for v_k, v_v in select * from jsonb_each(p_cambios) loop
    if jsonb_typeof(v_v) = 'string' then
      v_v := coalesce(to_jsonb(nullif(btrim(v_v #>> '{}'), '')), 'null'::jsonb);
    end if;
    v_limpios := v_limpios || jsonb_build_object(v_k, v_v);
  end loop;

  begin
    n := jsonb_populate_record(m, v_limpios);
  exception when others then
    raise exception 'Hay un valor con formato inválido: %', sqlerrm using errcode = '22023';
  end;

  -- Solo lo que realmente cambia
  for v_k in select jsonb_object_keys(v_limpios) loop
    if (to_jsonb(n) -> v_k) is distinct from (to_jsonb(m) -> v_k) then
      v_campos := v_campos || v_k;
      v_antes := v_antes || jsonb_build_object(v_k, to_jsonb(m) -> v_k);
      v_despues := v_despues || jsonb_build_object(v_k, to_jsonb(n) -> v_k);
    end if;
  end loop;
  if cardinality(v_campos) = 0 then
    raise exception 'Los datos indicados son iguales a los registrados: no hay nada que corregir' using errcode = '22023';
  end if;

  if n.estudiante_nombres is null or n.estudiante_apellidos is null then
    raise exception 'El nombre y los apellidos del estudiante son obligatorios' using errcode = '22023';
  end if;

  -- RUN del estudiante: válido y sin duplicados
  if 'estudiante_rut' = any (v_campos) then
    v_run := public.normalizar_rut(n.estudiante_rut);
    if v_run is null then
      raise exception 'El RUN del estudiante no es válido' using errcode = '22023';
    end if;
    select x.codigo_seguimiento into v_dup
      from public.matriculas x
     where x.colegio_id = m.colegio_id and x.periodo_id = m.periodo_id and x.id <> m.id
       and x.estado::text not in ('rechazada', 'retirada')
       and public.normalizar_rut(x.estudiante_rut) = v_run
     limit 1;
    if found then
      raise exception 'Ya existe otra ficha del período con ese RUN (%)', v_dup using errcode = '23505';
    end if;
    -- En una ficha pendiente, un RUN que ya está en la nómina es un estudiante que se rematricula:
    -- la oficialización lo reutiliza sin duplicarlo. Solo se rechaza en una matrícula oficializada.
    select a2.apellidos || ', ' || a2.nombres into v_dup
      from public.alumnos a2
     where v_oficial and a2.colegio_id = m.colegio_id and public.normalizar_rut(a2.rut) = v_run
       and a2.id is distinct from m.alumno_id
     limit 1;
    if found then
      raise exception 'Ese RUN ya pertenece a otro estudiante de la nómina (%)', v_dup using errcode = '23505';
    end if;
  end if;
  if 'apoderado_titular_rut' = any (v_campos) and n.apoderado_titular_rut is not null
     and public.normalizar_rut(n.apoderado_titular_rut) is null then
    raise exception 'El RUN del apoderado no es válido' using errcode = '22023';
  end if;
  if 'apoderado_suplente_rut' = any (v_campos) and n.apoderado_suplente_rut is not null
     and public.normalizar_rut(n.apoderado_suplente_rut) is null then
    raise exception 'El RUN del apoderado suplente no es válido' using errcode = '22023';
  end if;

  -- Ficha de matrícula (la función es SECURITY DEFINER: el trigger de protección no la bloquea,
  -- porque solo restringe a anon/authenticated; los campos están acotados arriba).
  update public.matriculas set
    estudiante_nombres = n.estudiante_nombres, estudiante_apellidos = n.estudiante_apellidos,
    estudiante_rut = n.estudiante_rut, estudiante_fecha_nacimiento = n.estudiante_fecha_nacimiento,
    estudiante_genero = n.estudiante_genero, estudiante_nacionalidad = n.estudiante_nacionalidad,
    estudiante_direccion = n.estudiante_direccion, estudiante_comuna = n.estudiante_comuna,
    estudiante_region = n.estudiante_region, estudiante_vive_con = n.estudiante_vive_con,
    es_pie = n.es_pie, diagnostico_pie = n.diagnostico_pie, prevision_salud = n.prevision_salud,
    alergias_enfermedades = n.alergias_enfermedades, medicamentos = n.medicamentos,
    apoderado_titular_nombres = n.apoderado_titular_nombres,
    apoderado_titular_apellidos = n.apoderado_titular_apellidos,
    apoderado_titular_rut = n.apoderado_titular_rut,
    apoderado_titular_parentesco = n.apoderado_titular_parentesco,
    apoderado_titular_telefono = n.apoderado_titular_telefono,
    apoderado_titular_email = n.apoderado_titular_email,
    apoderado_titular_direccion = n.apoderado_titular_direccion,
    apoderado_titular_nivel_estudios = n.apoderado_titular_nivel_estudios,
    apoderado_titular_ocupacion = n.apoderado_titular_ocupacion,
    apoderado_suplente_nombres = n.apoderado_suplente_nombres,
    apoderado_suplente_rut = n.apoderado_suplente_rut,
    apoderado_suplente_telefono = n.apoderado_suplente_telefono,
    apoderado_suplente_parentesco = n.apoderado_suplente_parentesco,
    apoderado_suplente_email = n.apoderado_suplente_email,
    colegio_procedencia = n.colegio_procedencia, repite_grado = n.repite_grado,
    prioritario_preferente = n.prioritario_preferente, observaciones_apoderado = n.observaciones_apoderado,
    -- Una ficha verificada con datos corregidos debe volver a verificarse (igual que al editarla).
    estado = case when m.estado::text = 'verificada' then 'en_revision'::public.matricula_estado else estado end,
    updated_at = now()
  where id = m.id;

  -- Ficha del estudiante: solo los campos que la oficialización copió y que se corrigieron.
  if m.alumno_id is not null and v_campos && array['estudiante_nombres', 'estudiante_apellidos',
       'estudiante_rut', 'estudiante_fecha_nacimiento', 'apoderado_titular_nombres',
       'apoderado_titular_apellidos', 'apoderado_titular_telefono'] then
    select * into a from public.alumnos where id = m.alumno_id for update;
    if found then
      v_a_antes := jsonb_build_object('nombres', a.nombres, 'apellidos', a.apellidos, 'rut', a.rut,
        'fecha_nacimiento', a.fecha_nacimiento, 'apoderado', a.apoderado, 'telefono', a.telefono);
      update public.alumnos set
        nombres = case when 'estudiante_nombres' = any (v_campos) then n.estudiante_nombres else nombres end,
        apellidos = case when 'estudiante_apellidos' = any (v_campos) then n.estudiante_apellidos else apellidos end,
        rut = case when 'estudiante_rut' = any (v_campos) then n.estudiante_rut else rut end,
        fecha_nacimiento = case when 'estudiante_fecha_nacimiento' = any (v_campos)
                                then n.estudiante_fecha_nacimiento else fecha_nacimiento end,
        apoderado = case when v_campos && array['apoderado_titular_nombres', 'apoderado_titular_apellidos']
                         then nullif(btrim(coalesce(n.apoderado_titular_nombres, '') || ' '
                                           || coalesce(n.apoderado_titular_apellidos, '')), '')
                         else apoderado end,
        telefono = case when 'apoderado_titular_telefono' = any (v_campos) then n.apoderado_titular_telefono else telefono end,
        updated_at = now()
      where id = a.id
      returning jsonb_build_object('nombres', nombres, 'apellidos', apellidos, 'rut', rut,
        'fecha_nacimiento', fecha_nacimiento, 'apoderado', apoderado, 'telefono', telefono) into v_a_desp;
    end if;
  end if;

  insert into public.matricula_correcciones
    (matricula_id, colegio_id, campos, antes, despues, alumno_id, alumno_antes, alumno_despues, motivo, corregido_por)
  values (m.id, m.colegio_id, v_campos, v_antes, v_despues, m.alumno_id, v_a_antes, v_a_desp, v_motivo, v_uid)
  returning id into v_id;

  insert into public.change_log (colegio_id, user_id, descripcion)
  values (m.colegio_id, v_uid, format('Corrección de %s N° %s (%s): %s. Motivo: %s',
          case when v_oficial then 'matrícula' else 'ficha pendiente' end,
          coalesce(m.numero_matricula::text, 's/n'), m.codigo_seguimiento, array_to_string(v_campos, ', '), v_motivo));

  return jsonb_build_object('ok', true, 'correccion_id', v_id, 'campos', to_jsonb(v_campos),
                            'alumno_actualizado', v_a_desp is not null,
                            'volvio_a_revision', m.estado::text = 'verificada');
end $$;

comment on function public.corregir_matricula_oficializada(uuid, jsonb, text) is
  'Corrección auditada de una matrícula oficializada o de una ficha pendiente (20261211120200).';
revoke all on function public.corregir_matricula_oficializada(uuid, jsonb, text) from public, anon;
grant execute on function public.corregir_matricula_oficializada(uuid, jsonb, text) to authenticated;
revoke all on function matricula_priv.campos_corregibles(), matricula_priv.historial_inmutable()
  from public, anon, authenticated;

commit;
