-- =============================================================================================
-- Cierre de seguridad — matrículas observadas y colegio activo del perfil
--
-- ESTADO: PREPARADA. NO aplicada en producción. Probada en una réplica local de PostgreSQL
-- (pruebas/sql/matricula/correr.sh), sin ramas de Supabase.
-- Requiere autorización expresa antes de aplicarse en producción.
--
-- 1. public.corregir_matricula_docente(p_matricula_id, p_cambios, p_respuesta)
--    El docente que ingresó una ficha puede corregirla SOLO mientras está «observada»:
--      - campos acotados a matricula_priv.campos_corregibles() (datos del estudiante y apoderados);
--      - la ficha vuelve a «en_revision» (pendiente de revisión);
--      - el motivo de la observación se conserva como historial;
--      - queda registro en matricula_correcciones y change_log.
--    El docente no verifica, no aprueba ni oficializa: eso sigue en verificar_matricula /
--    aprobar_matricula (Administración, Dirección o usuarios autorizados).
--
-- 2. public.user_colegio_id / private.user_colegio_id
--    Devuelven el colegio del perfil SOLO si el usuario tiene un rol en ese colegio (o es
--    superadmin). Antes bastaba profiles.colegio_id: una cuenta sin rol, pero con colegio en su
--    perfil, pasaba las políticas «*_own_colegio» que no exigen rol (anotaciones, atrasos,
--    retiros, etc.). En producción no hay hoy perfiles en esa situación (consulta de solo
--    lectura), así que el cambio no quita acceso a nadie que lo tenga legítimamente.
--
-- ROLLBACK: supabase/rollback/cierre_seguridad_matricula_down.sql (restaura los cuerpos de
-- producción byte a byte; probado en la réplica local pruebas/sql/matricula/correr.sh).
-- =============================================================================================
begin;

-- 0. Comprobaciones previas: si algo no es lo esperado, no se aplica nada.
do $previo$
declare v_n int;
begin
  if to_regprocedure('public.corregir_matricula_docente(uuid, jsonb, text)') is not null then
    raise exception 'corregir_matricula_docente ya existe: la migración parece aplicada';
  end if;
  if to_regprocedure('matricula_priv.campos_corregibles()') is null
     or to_regprocedure('matricula_priv.tiene_rol(uuid, uuid, text[])') is null
     or to_regclass('public.matricula_correcciones') is null then
    raise exception 'Faltan 20261211120100/20261211120200: aplicarlas antes';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'matriculas' and column_name = 'ingresada_por') then
    raise exception 'Falta matriculas.ingresada_por: aplicar antes 20261214174847';
  end if;
  if md5((select prosrc from pg_proc where oid = 'public.user_colegio_id(uuid)'::regprocedure)) <> 'af41f7c760771094413aaaf98399faa9'
     or md5((select prosrc from pg_proc where oid = 'private.user_colegio_id(uuid)'::regprocedure)) <> '692c1b6387dd4b68f82c4758062fe74b' then
    raise exception 'user_colegio_id no es la versión esperada (producción al 2026-12-14): revisar antes de continuar';
  end if;
  -- Quien tenga colegio en su perfil pero ningún rol ahí perdería ese acceso: se revisa antes.
  select count(*) into v_n from public.profiles p
   where p.colegio_id is not null
     and not exists (select 1 from public.user_roles r where r.user_id = p.user_id and r.colegio_id = p.colegio_id)
     and not exists (select 1 from public.user_roles s where s.user_id = p.user_id and s.role::text = 'superadmin');
  if v_n > 0 then
    raise exception 'Hay % perfil(es) con colegio sin rol en él: revisar (asignar rol o limpiar) antes de aplicar', v_n;
  end if;
end
$previo$;

-- 1. Corrección de ficha observada por el docente que la ingresó ------------------------------
create or replace function public.corregir_matricula_docente(
  p_matricula_id uuid,
  p_cambios jsonb,
  p_respuesta text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid       uuid := auth.uid();
  v_resp      text := btrim(coalesce(p_respuesta, ''));
  v_cambios   jsonb := coalesce(p_cambios, '{}'::jsonb);
  m           public.matriculas%rowtype;
  n           public.matriculas%rowtype;
  v_limpios   jsonb := '{}'::jsonb;
  v_desc      text[];
  v_campos    text[] := '{}';
  v_antes     jsonb := '{}'::jsonb;
  v_despues   jsonb := '{}'::jsonb;
  v_k         text;
  v_v         jsonb;
  v_run       text;
  v_dup       text;
  v_id        uuid;
begin
  if v_uid is null then
    raise exception 'No autorizado para corregir matrículas' using errcode = '42501';
  end if;
  if p_matricula_id is null or jsonb_typeof(v_cambios) <> 'object' then
    raise exception 'Indique los datos a corregir' using errcode = '22023';
  end if;
  if char_length(v_resp) < 10 or char_length(v_resp) > 500 then
    raise exception 'Describa la corrección realizada (entre 10 y 500 caracteres)' using errcode = '22023';
  end if;

  select * into m from public.matriculas where id = p_matricula_id for update;
  if not found then
    raise exception 'Matrícula no encontrada' using errcode = 'P0002';
  end if;
  -- Solo el docente que ingresó la ficha, con rol docente vigente en ese colegio.
  if m.ingresada_por is distinct from v_uid
     or not matricula_priv.tiene_rol(v_uid, m.colegio_id, array['docente']) then
    raise exception 'No autorizado: solo el docente que ingresó la ficha puede corregirla' using errcode = '42501';
  end if;
  if m.estado::text <> 'observada' then
    raise exception 'Solo se puede corregir una ficha observada (estado actual: %)', m.estado using errcode = '22023';
  end if;

  select array_agg(k order by k) into v_desc
    from jsonb_object_keys(v_cambios) k
   where k <> all (matricula_priv.campos_corregibles());
  if v_desc is not null then
    raise exception 'Estos datos no se pueden corregir: %', array_to_string(v_desc, ', ')
      using errcode = '42501';
  end if;

  for v_k, v_v in select * from jsonb_each(v_cambios) loop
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

  for v_k in select jsonb_object_keys(v_limpios) loop
    if (to_jsonb(n) -> v_k) is distinct from (to_jsonb(m) -> v_k) then
      v_campos := v_campos || v_k;
      v_antes := v_antes || jsonb_build_object(v_k, to_jsonb(m) -> v_k);
      v_despues := v_despues || jsonb_build_object(v_k, to_jsonb(n) -> v_k);
    end if;
  end loop;

  if n.estudiante_nombres is null or n.estudiante_apellidos is null then
    raise exception 'El nombre y los apellidos del estudiante son obligatorios' using errcode = '22023';
  end if;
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
  end if;
  if 'apoderado_titular_rut' = any (v_campos) and n.apoderado_titular_rut is not null
     and public.normalizar_rut(n.apoderado_titular_rut) is null then
    raise exception 'El RUN del apoderado no es válido' using errcode = '22023';
  end if;
  if 'apoderado_suplente_rut' = any (v_campos) and n.apoderado_suplente_rut is not null
     and public.normalizar_rut(n.apoderado_suplente_rut) is null then
    raise exception 'El RUN del apoderado suplente no es válido' using errcode = '22023';
  end if;

  -- SECURITY DEFINER: el trigger de protección solo restringe a anon/authenticated; los campos
  -- están acotados arriba. motivo_observacion_publico NO se toca (queda como historial).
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
    estado = 'en_revision'::public.matricula_estado,
    updated_at = now()
  where id = m.id;

  insert into public.matricula_correcciones
    (matricula_id, colegio_id, campos, antes, despues, alumno_id, alumno_antes, alumno_despues, motivo, corregido_por)
  values (m.id, m.colegio_id, v_campos, v_antes, v_despues, m.alumno_id, null, null,
          'Respuesta a observación: ' || v_resp, v_uid)
  returning id into v_id;

  insert into public.change_log (colegio_id, user_id, descripcion)
  values (m.colegio_id, v_uid, format('Ficha observada %s corregida por el docente y reenviada a revisión. Campos: %s. Respuesta: %s',
          m.codigo_seguimiento,
          coalesce(nullif(array_to_string(v_campos, ', '), ''), 'ninguno'), v_resp));

  return jsonb_build_object('ok', true, 'correccion_id', v_id, 'campos', to_jsonb(v_campos),
                            'estado', 'en_revision');
end $function$;

revoke all on function public.corregir_matricula_docente(uuid, jsonb, text) from public, anon;
grant execute on function public.corregir_matricula_docente(uuid, jsonb, text) to authenticated, service_role;

comment on function public.corregir_matricula_docente(uuid, jsonb, text) is
  'El docente que ingresó una ficha observada corrige sus antecedentes y la reenvía a revisión. No verifica ni oficializa.';

-- 2. Colegio del perfil solo con rol en ese colegio -----------------------------------------
create or replace function public.user_colegio_id(_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $function$
  select p.colegio_id
    from public.profiles p
   where p.user_id = _user_id
     and p.colegio_id is not null
     and (exists (select 1 from public.user_roles r
                   where r.user_id = _user_id and r.colegio_id = p.colegio_id)
          or exists (select 1 from public.user_roles s
                      where s.user_id = _user_id and s.role::text = 'superadmin'))
   limit 1
$function$;

create or replace function private.user_colegio_id(_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.user_colegio_id(_user_id)
$function$;

commit;
