-- supabase/rollback/ficha_matricula_extendida_down.sql
-- Revierte 20261210120000_ficha_matricula_extendida.sql (Ficha Admisión 2026, paso 1 de 4).
-- Aplicar solo después de revertir los pasos 4, 3 y 2 (matricula_correcciones_down.sql,
-- matricula_oficializacion_down.sql); el paso 3 exige la columna datos_ficha.
--
-- Qué restaura:
--   - public.crear_postulacion_publica vuelve a la definición vigente antes del paso 1, copiada
--     de 20261201120000_fase1a_esquema.sql (huella md5 de pg_get_functiondef en producción el
--     11-12-2026: 5fa438a5fb5799e47e1a5d5b0675ce49). CREATE OR REPLACE conserva los permisos
--     (solo postgres y service_role).
-- Qué NO pierde:
--   - Antes de quitar datos_ficha, las filas con antecedentes se copian a
--     public.matriculas_datos_ficha_rollback (sin acceso para anon/authenticated).
begin;
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'matriculas' and column_name = 'datos_ficha') then
    raise exception 'La migración 20261210120000 no está aplicada o ya se revirtió';
  end if;
  if to_regprocedure('public.corregir_matricula_oficializada(uuid, jsonb, text)') is not null
     or exists (select 1 from pg_trigger where tgname = 'trg_proteger_matricula') then
    raise exception 'Revertir antes los pasos 4 y 3 (matricula_correcciones_down.sql y matricula_oficializacion_down.sql)';
  end if;
end $$;

create table if not exists public.matriculas_datos_ficha_rollback (
  matricula_id uuid primary key,
  datos_ficha  jsonb not null,
  respaldado_en timestamptz not null default now()
);
revoke all on public.matriculas_datos_ficha_rollback from public, anon, authenticated;
alter table public.matriculas_datos_ficha_rollback enable row level security;
insert into public.matriculas_datos_ficha_rollback (matricula_id, datos_ficha)
select id, datos_ficha from public.matriculas where datos_ficha <> '{}'::jsonb
on conflict (matricula_id) do update set datos_ficha = excluded.datos_ficha, respaldado_en = now();

create or replace function public.crear_postulacion_publica(
  p_slug text, p_clave_envio text, p_ticket_hash text, p_datos jsonb, p_documentos jsonb)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_docs     jsonb := coalesce(p_documentos, '[]'::jsonb);
  v_invalido constant jsonb := '{"resultado":"documentos_invalidos"}';
  d jsonb; v_tipos text[] := '{}';
  v_colegio uuid; v_periodo uuid; v_curso uuid; v_fecha date; v_mat uuid; v_codigo text;
  v_id uuid; v_ext text; v_ruta text; v_subidas jsonb := '[]'::jsonb;
  v_intento int; v_constraint text;
begin
  -- v7: sin fila de control, NULL → mantenimiento (antes: NULL <> 'activo' era falso y seguía)
  if (select c.modo from public.portal_matricula_control c where c.id = 1) is distinct from 'activo' then
    return '{"resultado":"mantenimiento"}';
  end if;
  -- v7: documentos solo si el bucket es privado (guarda contra R2 desplegado sin M1b)
  if jsonb_typeof(coalesce(p_documentos, '[]'::jsonb)) = 'array'
     and jsonb_array_length(coalesce(p_documentos, '[]'::jsonb)) > 0
     and not public.bucket_matriculas_privado() then
    return '{"resultado":"documentos_no_disponibles"}';
  end if;

  -- a) Documentos declarados
  if jsonb_typeof(v_docs) <> 'array' then return v_invalido; end if;
  if jsonb_array_length(v_docs) > 3 then return v_invalido; end if;
  for d in select value from jsonb_array_elements(v_docs) loop
    if jsonb_typeof(d) <> 'object' then return v_invalido; end if;
    if coalesce(d->>'tipo', '') not in ('nacimiento','notas','salud') then return v_invalido; end if;
    if (d->>'tipo') = any (v_tipos) then return v_invalido; end if;
    v_tipos := v_tipos || (d->>'tipo');
    if coalesce(d->>'mime', '') not in
       ('application/pdf','image/jpeg','image/png','image/webp','image/heic') then return v_invalido; end if;
    if coalesce(d->>'tamano', '') !~ '^[1-9][0-9]{0,7}$' then return v_invalido; end if;
    if (d->>'tamano')::bigint > 10485760 then return v_invalido; end if;
    if char_length(btrim(regexp_replace(coalesce(d->>'nombre', ''), '[[:cntrl:]]', '', 'g')))
       not between 1 and 150 then return v_invalido; end if;
  end loop;
  if coalesce(p_ticket_hash, '') !~ '^[0-9a-f]{64}$' then return v_invalido; end if;

  -- b) Colegio, período y curso (solo lectura)
  select c.id into v_colegio from public.colegios c
   where lower(c.slug) = lower(btrim(coalesce(p_slug, ''))) and c.activo;
  if v_colegio is null then return '{"resultado":"colegio_no_disponible"}'; end if;
  select p.id into v_periodo from public.periodos_matricula p
   where p.colegio_id = v_colegio and p.activo order by p.anio desc limit 1;
  if v_periodo is null then return '{"resultado":"sin_periodo"}'; end if;
  if nullif(btrim(p_datos->>'curso_postula_id'), '') is not null then
    if (p_datos->>'curso_postula_id') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return '{"resultado":"curso_invalido"}';
    end if;
    select k.id into v_curso from public.cursos k
     where k.id = (p_datos->>'curso_postula_id')::uuid and k.colegio_id = v_colegio;
    if v_curso is null then return '{"resultado":"curso_invalido"}'; end if;
  end if;

  -- c) Datos mínimos y fecha real (v6)
  if nullif(btrim(p_datos->>'estudiante_nombres'), '') is null
     or nullif(btrim(p_datos->>'estudiante_apellidos'), '') is null
     or nullif(btrim(p_datos->>'apoderado_titular_nombres'), '') is null
     or nullif(btrim(p_datos->>'apoderado_titular_telefono'), '') is null
     or public.normalizar_rut(p_datos->>'apoderado_titular_rut') is null then
    return '{"resultado":"datos_invalidos"}';
  end if;
  if nullif(btrim(p_datos->>'estudiante_rut'), '') is not null
     and public.normalizar_rut(p_datos->>'estudiante_rut') is null then
    return '{"resultado":"datos_invalidos"}';
  end if;
  if nullif(btrim(p_datos->>'estudiante_fecha_nacimiento'), '') is not null then
    v_fecha := public.fecha_iso_valida(btrim(p_datos->>'estudiante_fecha_nacimiento'),
                                       (current_date - interval '30 years')::date, current_date);   -- v7: date, no timestamp
    if v_fecha is null then return '{"resultado":"datos_invalidos"}'; end if;
  end if;

  -- d) Límite: se consume solo cuando la solicitud es válida
  if not public.consumir_limite(p_clave_envio, 5, interval '1 hour') then
    return '{"resultado":"limitado"}';
  end if;

  -- e) Inserción con lista blanca y reintento ante colisión del código (V31, D12)
  for v_intento in 1..3 loop
    begin
      insert into public.matriculas (
        colegio_id, periodo_id, curso_postula_id, estado,
        estudiante_nombres, estudiante_apellidos, estudiante_rut, estudiante_fecha_nacimiento,
        estudiante_genero, estudiante_nacionalidad, estudiante_direccion, estudiante_comuna,
        estudiante_region, estudiante_vive_con,
        prevision_salud, es_pie, diagnostico_pie, alergias_enfermedades, medicamentos,
        apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_rut,
        apoderado_titular_parentesco, apoderado_titular_telefono, apoderado_titular_email,
        apoderado_titular_direccion, apoderado_titular_nivel_estudios, apoderado_titular_ocupacion,
        apoderado_suplente_nombres, apoderado_suplente_rut, apoderado_suplente_telefono,
        apoderado_suplente_parentesco, apoderado_suplente_email,
        colegio_procedencia, repite_grado, prioritario_preferente, observaciones_apoderado)
      select v_colegio, v_periodo, v_curso, 'solicitada',
        btrim(j->>'estudiante_nombres'), btrim(j->>'estudiante_apellidos'),
        nullif(btrim(j->>'estudiante_rut'), ''), v_fecha,          -- v_fecha ya es una fecha real
        btrim(j->>'estudiante_genero'), btrim(j->>'estudiante_nacionalidad'),
        nullif(btrim(j->>'estudiante_direccion'), ''), nullif(btrim(j->>'estudiante_comuna'), ''),
        btrim(j->>'estudiante_region'), btrim(j->>'estudiante_vive_con'),
        btrim(j->>'prevision_salud'),
        coalesce(j->>'es_pie', 'false') = 'true',
        case when coalesce(j->>'es_pie', 'false') = 'true' then nullif(btrim(j->>'diagnostico_pie'), '') end,
        nullif(btrim(j->>'alergias_enfermedades'), ''), nullif(btrim(j->>'medicamentos'), ''),
        btrim(j->>'apoderado_titular_nombres'), btrim(j->>'apoderado_titular_apellidos'),
        btrim(j->>'apoderado_titular_rut'), btrim(j->>'apoderado_titular_parentesco'),
        btrim(j->>'apoderado_titular_telefono'), nullif(btrim(j->>'apoderado_titular_email'), ''),
        nullif(btrim(j->>'apoderado_titular_direccion'), ''), btrim(j->>'apoderado_titular_nivel_estudios'),
        nullif(btrim(j->>'apoderado_titular_ocupacion'), ''),
        nullif(btrim(j->>'apoderado_suplente_nombres'), ''), nullif(btrim(j->>'apoderado_suplente_rut'), ''),
        nullif(btrim(j->>'apoderado_suplente_telefono'), ''), nullif(btrim(j->>'apoderado_suplente_parentesco'), ''),
        nullif(btrim(j->>'apoderado_suplente_email'), ''),
        nullif(btrim(j->>'colegio_procedencia'), ''),
        coalesce(j->>'repite_grado', 'false') = 'true',
        coalesce(j->>'prioritario_preferente', 'false') = 'true',
        nullif(btrim(j->>'observaciones_apoderado'), '')
      from (select p_datos as j) s
      returning id, codigo_seguimiento into v_mat, v_codigo;
      exit;                                                  -- insertado
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'matriculas_colegio_codigo_uidx' or v_intento = 3 then
        raise;                                               -- otra unicidad, o 3 colisiones seguidas
      end if;                                                -- el valor por defecto genera otro código
    end;
  end loop;

  -- f) Autorizaciones
  for d in select value from jsonb_array_elements(v_docs) loop
    v_id   := gen_random_uuid();
    v_ext  := case d->>'mime' when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg'
                when 'image/png' then 'png' when 'image/webp' then 'webp' else 'heic' end;
    v_ruta := v_colegio::text || '/entrantes/' || v_id::text || '.' || v_ext;
    insert into public.matricula_subidas_autorizadas
      (id, colegio_id, matricula_id, origen, tipo, ruta_subida, mime_esperado, tamano_declarado,
       nombre_original, ticket_hash, expira_en)
    values (v_id, v_colegio, v_mat, 'postulacion_publica', d->>'tipo', v_ruta, d->>'mime', (d->>'tamano')::bigint,
            btrim(regexp_replace(d->>'nombre', '[[:cntrl:]]', '', 'g')),
            p_ticket_hash, now() + interval '2 hours');
    v_subidas := v_subidas || jsonb_build_object('tipo', d->>'tipo', 'ruta', v_ruta);
  end loop;

  return jsonb_build_object('resultado', 'ok', 'codigo_seguimiento', v_codigo, 'subidas', v_subidas);
end $$;

alter table public.matriculas drop column datos_ficha;

commit;
