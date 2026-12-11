-- supabase/migrations/20261211120100_matricula_oficializacion.sql   (Matrícula · paso 3 de 4)
--
-- Requiere: 20261210120000_ficha_matricula_extendida.sql (columna datos_ficha, Ficha Admisión 2026)
--           20261211120000_matricula_estado_verificada.sql (estado «verificada»).
-- Rollback:  supabase/rollback/matricula_oficializacion_down.sql
--
-- DIAGNÓSTICO (producción, solo lectura, 10-12-2026)
--   El error «No autorizado para aprobar matrículas de este colegio» lo produjo una cuenta cuyo
--   único rol es «docente» en el colegio de la matrícula. El envoltorio aprobar_matricula lo
--   rechazó correctamente. Las causas reales eran:
--   1. La interfaz mostraba «Aprobar» y «Matricular y oficializar» a cualquier usuario, sin
--      consultar sus permisos.
--   2. No había forma de que la Dirección autorizara a otras personas a oficializar.
--   3. La matrícula presencial se insertaba y después se aprobaba en otra llamada: al fallar la
--      aprobación la ficha quedaba a medias en «en_revision».
--   4. La política «Staff can update matriculas» deja a cualquier usuario del colegio (también a
--      un docente) cambiar estado, número de matrícula, alumno vinculado, revisor y fecha de
--      aprobación con un UPDATE directo: es posible «aprobar» sin pasar por la función.
--   5. «Public can insert matriculas» permite a anon insertar fichas directamente, en cualquier
--      estado y con número de matrícula. El portal público ya usa el servidor (service_role).
--   6. consultar_seguimiento_matricula (SECURITY DEFINER, anon) devuelve nombre, RUN, apoderado y
--      observaciones internas con solo el RUN. La aplicación no la usa (usa
--      consultar_estado_postulacion, que exige slug + código + RUN).
--   7. El correlativo se calculaba con MAX()+1 sin bloqueo: dos aprobaciones simultáneas podían
--      repetir número. La búsqueda de duplicados comparaba el RUN como texto (12.345.678-5 ≠
--      12345678-5).
--
-- QUÉ HACE ESTA MIGRACIÓN
--   A. Permisos de matrícula (esquema matricula_priv, no expuesto por la API):
--      - Aprobar y oficializar: superadmin, admin o direccion del colegio, y usuarios autorizados
--        expresamente por Dirección o Administración (tabla matricula_aprobadores).
--      - Verificar: quien puede aprobar, más utp y editor (secretaría).
--      - Autorizar a otros: superadmin, admin o direccion del colegio.
--      - Docentes: consultan y editan datos de la ficha (como hoy), sin verificar ni oficializar.
--      UTP deja de aprobar automáticamente (antes podía): Dirección puede autorizarlo.
--   B. Verificación (verificar_matricula): RUN y dígito verificador, duplicados, año escolar,
--      curso y cupos, campos obligatorios, antecedentes del apoderado e inconsistencias. Guarda el
--      resultado en la ficha y, si no hay errores, la deja en «verificada».
--   C. Oficialización (aprobar_matricula, misma firma): vuelve a verificar dentro de la
--      transacción, crea o actualiza al estudiante sin duplicarlo (RUN normalizado), asigna el
--      correlativo con bloqueo por colegio y año, lo incorpora a la nómina del curso con número de
--      lista y registra quién aprobó y cuándo. Todo en una sola transacción.
--   D. Protección de la tabla matriculas para llamadas directas de la API (trigger):
--      - Nadie puede poner «aprobada» o «verificada», ni tocar número, alumno, revisor, fechas de
--        aprobación o verificación, colegio, período o código, fuera de las funciones.
--      - Una matrícula oficializada no se modifica (solo observaciones internas); retirarla exige
--        permiso de aprobación.
--      - Si se editan datos de una ficha verificada, vuelve a «en_revision».
--      - Rechazar o retirar exige permiso de verificación.
--   E. Inserción directa solo para personal autenticado del colegio y en estados iniciales.
--   F. consultar_seguimiento_matricula deja de ser ejecutable por anon y authenticated.
--   G. Auditoría en change_log de verificaciones y autorizaciones (la aprobación ya la registra
--      trg_auditoria_matriculas).
--
-- No modifica datos existentes: no cambia el estado, número ni alumno de ninguna matrícula, ni
-- toca alumnos. La función original aprobar_matricula_nucleo se conserva sin cambios (sin EXECUTE)
-- para que el rollback pueda restaurar el envoltorio anterior.
begin;

-- ---------------------------------------------------------------------------------------------
-- 0. Comprobaciones previas: si algo no coincide con lo esperado no se aplica nada.
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_dup int;
begin
  if to_regprocedure('public.aprobar_matricula_nucleo(uuid, uuid, uuid)') is null then
    raise exception 'Falta aprobar_matricula_nucleo: aplicar antes 20261201120050_aprobar_matricula_autorizada.sql';
  end if;
  if coalesce(obj_description('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure, 'pg_proc'), '')
       not like 'Aprobación de matrícula con validación%'
     and coalesce(obj_description('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure, 'pg_proc'), '')
       not like 'Oficialización de matrícula%' then
    raise exception 'aprobar_matricula no es el envoltorio esperado: revisar antes de continuar';
  end if;
  if not exists (select 1 from pg_enum where enumtypid = 'public.matricula_estado'::regtype and enumlabel = 'verificada') then
    raise exception 'Falta el estado verificada: aplicar antes 20261211120000_matricula_estado_verificada.sql';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'matriculas' and column_name = 'datos_ficha') then
    raise exception 'Falta la columna datos_ficha: aplicar antes 20261210120000_ficha_matricula_extendida.sql';
  end if;
  if to_regprocedure('public.normalizar_rut(text)') is null then
    raise exception 'Falta public.normalizar_rut(text) (fase 1a)';
  end if;
  -- El índice único de correlativo no debe chocar con datos existentes.
  select count(*) into v_dup from (
    select m.colegio_id, p.anio, m.numero_matricula
      from public.matriculas m join public.periodos_matricula p on p.id = m.periodo_id
     where m.numero_matricula is not null
     group by 1, 2, 3 having count(*) > 1) d;
  if v_dup > 0 then
    raise exception 'Hay % números de matrícula repetidos en un mismo colegio y año: revisar antes de continuar', v_dup;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Columnas nuevas en matriculas (todas opcionales; no cambian filas existentes)
-- ---------------------------------------------------------------------------------------------
alter table public.matriculas
  add column if not exists verificacion jsonb,
  add column if not exists verificado_por uuid,
  add column if not exists verificado_en timestamptz;

comment on column public.matriculas.verificacion is
  'Resultado de la última verificación (verificar_matricula): ok, errores, advertencias, fecha.';

-- Antecedentes de la Ficha Admisión 2026: única fuente en datos_ficha (20261210120000).
-- Versiones publicadas antes de esa columna guardaban una copia estructurada al final de
-- observaciones_apoderado (marcador ---FICHA_MATRICULA_V2---). Se copia a datos_ficha cuando esta
-- está vacía; observaciones_apoderado no se modifica (la aplicación separa el comentario libre).
do $$
declare
  r record; v_ini int; v_txt text; v_fin int; v_json jsonb; v_ok int := 0; v_mal int := 0;
begin
  for r in select id, observaciones_apoderado as o from public.matriculas
            where datos_ficha = '{}'::jsonb
              and observaciones_apoderado like '%---FICHA_MATRICULA_V2---%' loop
    v_ini := strpos(r.o, E'---FICHA_MATRICULA_V2---\n');
    v_txt := substr(r.o, v_ini + length(E'---FICHA_MATRICULA_V2---\n'));
    v_fin := strpos(v_txt, E'\n---FIN_FICHA_MATRICULA_V2---');
    if v_fin > 0 then v_txt := substr(v_txt, 1, v_fin - 1); end if;
    begin
      v_json := btrim(v_txt)::jsonb;
      if jsonb_typeof(v_json) = 'object' then
        update public.matriculas set datos_ficha = v_json where id = r.id;
        v_ok := v_ok + 1;
      else
        v_mal := v_mal + 1;
      end if;
    exception when others then
      v_mal := v_mal + 1;   -- bloque incompleto: queda solo en observaciones_apoderado
    end;
  end loop;
  raise notice 'datos_ficha desde respaldo en observaciones: % copiadas, % sin JSON válido', v_ok, v_mal;
end $$;

-- Correlativo único por matrícula vigente dentro de un mismo período.
create unique index if not exists uq_matriculas_numero_periodo
  on public.matriculas (colegio_id, periodo_id, numero_matricula)
  where numero_matricula is not null;

-- ---------------------------------------------------------------------------------------------
-- 2. Autorizaciones expresas para oficializar
-- ---------------------------------------------------------------------------------------------
create table if not exists public.matricula_aprobadores (
  id           uuid primary key default gen_random_uuid(),
  colegio_id   uuid not null references public.colegios(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  otorgado_por uuid not null,
  otorgado_en  timestamptz not null default now(),
  motivo       text,
  revocado_por uuid,
  revocado_en  timestamptz
);
create unique index if not exists uq_matricula_aprobadores_vigente
  on public.matricula_aprobadores (colegio_id, user_id) where revocado_en is null;
comment on table public.matricula_aprobadores is
  'Usuarios autorizados expresamente por Dirección o Administración para oficializar matrículas. Solo se escribe con otorgar_aprobador_matricula / revocar_aprobador_matricula; el historial se conserva.';

alter table public.matricula_aprobadores enable row level security;
revoke all on public.matricula_aprobadores from anon, authenticated;
grant select on public.matricula_aprobadores to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Funciones internas de permisos (esquema no expuesto por PostgREST)
-- ---------------------------------------------------------------------------------------------
create schema if not exists matricula_priv;
revoke all on schema matricula_priv from public;
grant usage on schema matricula_priv to authenticated, service_role;

-- Superadmin de plataforma: rol superadmin con colegio_id nulo (misma regla que tenant.server.ts).
create or replace function matricula_priv.es_superadmin(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r
                  where r.user_id = p_user and r.colegio_id is null and r.role::text = 'superadmin');
$$;

create or replace function matricula_priv.tiene_rol(p_user uuid, p_colegio uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r
                  where r.user_id = p_user and r.colegio_id = p_colegio and r.role::text = any (p_roles));
$$;

-- Autorización expresa vigente; exige además que la persona siga perteneciendo al colegio.
create or replace function matricula_priv.autorizado_expresamente(p_user uuid, p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.matricula_aprobadores a
                  where a.user_id = p_user and a.colegio_id = p_colegio and a.revocado_en is null)
     and exists (select 1 from public.user_roles r where r.user_id = p_user and r.colegio_id = p_colegio);
$$;

create or replace function matricula_priv.puede_aprobar_usuario(p_user uuid, p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_colegio is not null and (
         matricula_priv.es_superadmin(p_user)
      or matricula_priv.tiene_rol(p_user, p_colegio, array['admin', 'direccion'])
      or matricula_priv.autorizado_expresamente(p_user, p_colegio));
$$;

create or replace function matricula_priv.puede_verificar_usuario(p_user uuid, p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select matricula_priv.puede_aprobar_usuario(p_user, p_colegio)
      or (p_user is not null and matricula_priv.tiene_rol(p_user, p_colegio, array['utp', 'editor']));
$$;

create or replace function matricula_priv.puede_delegar_usuario(p_user uuid, p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_colegio is not null and (
         matricula_priv.es_superadmin(p_user)
      or matricula_priv.tiene_rol(p_user, p_colegio, array['admin', 'direccion']));
$$;

-- Versiones para el usuario de la sesión (las usan el trigger y la política RLS).
create or replace function matricula_priv.puede_aprobar(p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select matricula_priv.puede_aprobar_usuario(auth.uid(), p_colegio);
$$;
create or replace function matricula_priv.puede_verificar(p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select matricula_priv.puede_verificar_usuario(auth.uid(), p_colegio);
$$;
create or replace function matricula_priv.puede_delegar(p_colegio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select matricula_priv.puede_delegar_usuario(auth.uid(), p_colegio);
$$;

revoke all on all functions in schema matricula_priv from public, anon, authenticated;
grant execute on function matricula_priv.puede_aprobar(uuid), matricula_priv.puede_verificar(uuid),
  matricula_priv.puede_delegar(uuid) to authenticated, service_role;

drop policy if exists matricula_aprobadores_lectura on public.matricula_aprobadores;
create policy matricula_aprobadores_lectura on public.matricula_aprobadores
  for select to authenticated
  using (user_id = auth.uid() or matricula_priv.puede_delegar(colegio_id));

-- ---------------------------------------------------------------------------------------------
-- 4. Revisión de una ficha (sin efectos; la usan verificar_matricula y aprobar_matricula)
-- ---------------------------------------------------------------------------------------------
create or replace function matricula_priv.revisar(p_matricula_id uuid, p_curso_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  m            public.matriculas%rowtype;
  v_periodo    public.periodos_matricula%rowtype;
  v_curso      public.cursos%rowtype;
  v_curso_id   uuid := p_curso_id;
  v_errores    jsonb := '[]'::jsonb;
  v_avisos     jsonb := '[]'::jsonb;
  v_hoy        date := (now() at time zone 'America/Santiago')::date;
  v_anio_hoy   int := extract(year from (now() at time zone 'America/Santiago'))::int;
  v_run        text;
  v_run_apo    text;
  v_edad       int;
  v_cupo       int;
  v_ocupados   int;
  v_n          int;
  v_alumno     record;
  v_alumno_id  uuid;
  v_dup        record;
begin
  select * into m from public.matriculas where id = p_matricula_id;
  if not found then
    return jsonb_build_object('ok', false, 'errores',
      jsonb_build_array(jsonb_build_object('codigo', 'no_existe', 'campo', null, 'mensaje', 'Matrícula no encontrada')));
  end if;

  -- Período (se usa también para la edad al 31 de marzo del año escolar)
  select * into v_periodo from public.periodos_matricula where id = m.periodo_id;

  if m.estado::text in ('aprobada', 'rechazada', 'retirada', 'borrador') then
    v_errores := v_errores || jsonb_build_object('codigo', 'estado', 'campo', 'estado',
      'mensaje', format('La ficha está en estado «%s» y no se puede verificar ni oficializar', m.estado));
  end if;

  -- Campos obligatorios
  declare
    v_req constant text[][] := array[
      ['estudiante_nombres', 'Nombres del estudiante'],
      ['estudiante_apellidos', 'Apellidos del estudiante'],
      ['estudiante_genero', 'Sexo del estudiante'],
      ['estudiante_direccion', 'Domicilio del estudiante'],
      ['estudiante_comuna', 'Comuna del estudiante'],
      ['apoderado_titular_nombres', 'Nombres del apoderado titular'],
      ['apoderado_titular_apellidos', 'Apellidos del apoderado titular'],
      ['apoderado_titular_rut', 'RUN del apoderado titular'],
      ['apoderado_titular_parentesco', 'Parentesco del apoderado titular'],
      ['apoderado_titular_telefono', 'Teléfono del apoderado titular']];
    v_fila  jsonb := to_jsonb(m);
    i int;
  begin
    for i in 1..array_length(v_req, 1) loop
      if nullif(btrim(coalesce(v_fila ->> v_req[i][1], '')), '') is null then
        v_errores := v_errores || jsonb_build_object('codigo', 'obligatorio', 'campo', v_req[i][1],
          'mensaje', v_req[i][2] || ': falta el dato');
      end if;
    end loop;
  end;
  if m.estudiante_fecha_nacimiento is null then
    v_errores := v_errores || jsonb_build_object('codigo', 'obligatorio', 'campo', 'estudiante_fecha_nacimiento',
      'mensaje', 'Fecha de nacimiento del estudiante: falta el dato');
  end if;

  -- RUN del estudiante
  if nullif(btrim(coalesce(m.estudiante_rut, '')), '') is null then
    v_avisos := v_avisos || jsonb_build_object('codigo', 'sin_run', 'campo', 'estudiante_rut',
      'mensaje', 'El estudiante no tiene RUN registrado (IPE o trámite pendiente): la detección de duplicados se hará por nombre y fecha de nacimiento');
  else
    v_run := public.normalizar_rut(m.estudiante_rut);
    if v_run is null then
      v_errores := v_errores || jsonb_build_object('codigo', 'run_invalido', 'campo', 'estudiante_rut',
        'mensaje', format('RUN del estudiante inválido (%s): revise el número y el dígito verificador', m.estudiante_rut));
    end if;
  end if;

  -- Apoderado titular
  if nullif(btrim(coalesce(m.apoderado_titular_rut, '')), '') is not null then
    v_run_apo := public.normalizar_rut(m.apoderado_titular_rut);
    if v_run_apo is null then
      v_errores := v_errores || jsonb_build_object('codigo', 'run_invalido', 'campo', 'apoderado_titular_rut',
        'mensaje', format('RUN del apoderado titular inválido (%s)', m.apoderado_titular_rut));
    elsif v_run is not null and v_run_apo = v_run then
      v_errores := v_errores || jsonb_build_object('codigo', 'inconsistente', 'campo', 'apoderado_titular_rut',
        'mensaje', 'El RUN del apoderado titular es igual al del estudiante');
    end if;
  end if;
  if nullif(btrim(coalesce(m.apoderado_titular_telefono, '')), '') is not null
     and length(regexp_replace(m.apoderado_titular_telefono, '[^0-9]', '', 'g')) not between 8 and 12 then
    v_errores := v_errores || jsonb_build_object('codigo', 'telefono', 'campo', 'apoderado_titular_telefono',
      'mensaje', 'Teléfono del apoderado titular con formato no válido (se esperan 8 a 12 dígitos)');
  end if;
  if nullif(btrim(coalesce(m.apoderado_titular_email, '')), '') is not null
     and m.apoderado_titular_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_errores := v_errores || jsonb_build_object('codigo', 'email', 'campo', 'apoderado_titular_email',
      'mensaje', 'Correo del apoderado titular con formato no válido');
  end if;
  if nullif(btrim(coalesce(m.apoderado_titular_email, '')), '') is null then
    v_avisos := v_avisos || jsonb_build_object('codigo', 'sin_email', 'campo', 'apoderado_titular_email',
      'mensaje', 'El apoderado titular no tiene correo: no podrá acceder al portal de familias');
  end if;
  if nullif(btrim(coalesce(m.apoderado_suplente_rut, '')), '') is not null
     and public.normalizar_rut(m.apoderado_suplente_rut) is null then
    v_errores := v_errores || jsonb_build_object('codigo', 'run_invalido', 'campo', 'apoderado_suplente_rut',
      'mensaje', format('RUN del apoderado suplente inválido (%s)', m.apoderado_suplente_rut));
  end if;

  -- Fecha de nacimiento
  if m.estudiante_fecha_nacimiento is not null then
    if m.estudiante_fecha_nacimiento > v_hoy then
      v_errores := v_errores || jsonb_build_object('codigo', 'inconsistente', 'campo', 'estudiante_fecha_nacimiento',
        'mensaje', 'La fecha de nacimiento es posterior a hoy');
    else
      v_edad := extract(year from age(make_date(coalesce(v_periodo.anio, v_anio_hoy), 3, 31), m.estudiante_fecha_nacimiento))::int;
      if v_edad < 3 or v_edad > 21 then
        v_avisos := v_avisos || jsonb_build_object('codigo', 'edad', 'campo', 'estudiante_fecha_nacimiento',
          'mensaje', format('Edad poco habitual para enseñanza escolar (%s años al 31 de marzo): confirme la fecha', v_edad));
      end if;
    end if;
  end if;

  -- PIE
  if m.es_pie and nullif(btrim(coalesce(m.diagnostico_pie, '')), '') is null then
    v_avisos := v_avisos || jsonb_build_object('codigo', 'pie', 'campo', 'diagnostico_pie',
      'mensaje', 'Marcado como PIE sin diagnóstico registrado');
  end if;

  -- Período y año escolar
  if v_periodo.id is null or v_periodo.colegio_id is distinct from m.colegio_id then
    v_errores := v_errores || jsonb_build_object('codigo', 'periodo', 'campo', 'periodo_id',
      'mensaje', 'El período de matrícula no existe o no pertenece al establecimiento');
  elsif v_periodo.anio < v_anio_hoy or v_periodo.anio > v_anio_hoy + 1 then
    v_errores := v_errores || jsonb_build_object('codigo', 'anio', 'campo', 'periodo_id',
      'mensaje', format('El período corresponde al año escolar %s; solo se oficializan matrículas de %s o %s',
                        v_periodo.anio, v_anio_hoy, v_anio_hoy + 1));
  end if;

  -- Curso
  v_curso_id := coalesce(p_curso_id, m.curso_asignado_id, m.curso_postula_id);
  if v_curso_id is null then
    v_errores := v_errores || jsonb_build_object('codigo', 'curso', 'campo', 'curso_asignado_id',
      'mensaje', 'Falta el curso al que se matricula');
  else
    select * into v_curso from public.cursos where id = v_curso_id;
    if not found or v_curso.colegio_id is distinct from m.colegio_id then
      v_errores := v_errores || jsonb_build_object('codigo', 'curso', 'campo', 'curso_asignado_id',
        'mensaje', 'El curso no existe o no pertenece al establecimiento');
      v_curso_id := null;
    elsif v_periodo.id is not null then
      v_cupo := case when jsonb_typeof(v_periodo.cupos_por_curso -> v_curso_id::text) = 'number'
                     then (v_periodo.cupos_por_curso ->> v_curso_id::text)::int end;
      if v_cupo is not null then
        select count(*) into v_ocupados from public.matriculas x
         where x.periodo_id = m.periodo_id and x.curso_asignado_id = v_curso_id
           and x.estado = 'aprobada' and x.id <> m.id;
        if v_ocupados >= v_cupo then
          v_errores := v_errores || jsonb_build_object('codigo', 'cupo', 'campo', 'curso_asignado_id',
            'mensaje', format('El curso %s no tiene cupos (%s de %s ocupados)', v_curso.nombre, v_ocupados, v_cupo));
        end if;
      end if;
    end if;
  end if;

  -- Duplicados: otra ficha vigente del mismo estudiante en el mismo período
  if v_run is not null then
    select x.codigo_seguimiento, x.estado::text as estado into v_dup
      from public.matriculas x
     where x.colegio_id = m.colegio_id and x.periodo_id = m.periodo_id and x.id <> m.id
       and x.estado::text not in ('rechazada', 'retirada')
       and public.normalizar_rut(x.estudiante_rut) = v_run
     limit 1;
    if found then
      v_errores := v_errores || jsonb_build_object('codigo', 'duplicado', 'campo', 'estudiante_rut',
        'mensaje', format('Ya existe otra ficha de este estudiante en el período (%s, %s)', v_dup.codigo_seguimiento, v_dup.estado));
    end if;
  end if;

  -- Duplicados: estudiante ya existente en la nómina del colegio
  if v_run is not null then
    select count(*) into v_n from public.alumnos a
     where a.colegio_id = m.colegio_id and public.normalizar_rut(a.rut) = v_run;
    if v_n > 1 then
      v_errores := v_errores || jsonb_build_object('codigo', 'duplicado', 'campo', 'estudiante_rut',
        'mensaje', format('Hay %s estudiantes con este RUN en la nómina del colegio: corrija la nómina antes de oficializar', v_n));
    elsif v_n = 1 then
      select a.id, a.nombres, a.apellidos, a.retirado_en, k.nombre as curso into v_alumno
        from public.alumnos a left join public.cursos k on k.id = a.curso_id
       where a.colegio_id = m.colegio_id and public.normalizar_rut(a.rut) = v_run;
      v_alumno_id := v_alumno.id;
    end if;
  elsif m.alumno_id is null and m.estudiante_fecha_nacimiento is not null then
    select count(*) into v_n from public.alumnos a
     where a.colegio_id = m.colegio_id and a.fecha_nacimiento = m.estudiante_fecha_nacimiento
       and lower(public.unaccent_simple(a.nombres || ' ' || a.apellidos))
         = lower(public.unaccent_simple(m.estudiante_nombres || ' ' || m.estudiante_apellidos));
    if v_n > 0 then
      v_errores := v_errores || jsonb_build_object('codigo', 'posible_duplicado', 'campo', 'estudiante_rut',
        'mensaje', 'Ya existe en la nómina un estudiante con el mismo nombre y fecha de nacimiento: registre el RUN o IPE para vincularlo');
    end if;
  end if;
  if m.alumno_id is not null and v_alumno_id is not null and m.alumno_id <> v_alumno_id then
    v_errores := v_errores || jsonb_build_object('codigo', 'inconsistente', 'campo', 'alumno_id',
      'mensaje', 'La ficha está vinculada a un estudiante distinto del que tiene ese RUN en la nómina');
  end if;
  v_alumno_id := coalesce(m.alumno_id, v_alumno_id);
  if v_alumno_id is not null then
    select a.id, a.nombres, a.apellidos, a.retirado_en, k.nombre as curso into v_alumno
      from public.alumnos a left join public.cursos k on k.id = a.curso_id where a.id = v_alumno_id;
    if found then
      v_avisos := v_avisos || jsonb_build_object('codigo', 'alumno_existente', 'campo', null,
        'mensaje', format('El estudiante ya está en la nómina (%s %s, curso actual: %s%s): se actualizará, no se creará otro',
                          v_alumno.nombres, v_alumno.apellidos, coalesce(v_alumno.curso, 'sin curso'),
                          case when v_alumno.retirado_en is not null then ', retirado' else '' end));
      -- Ya oficializado en el mismo año escolar con otra ficha
      if exists (select 1 from public.matriculas x join public.periodos_matricula p on p.id = x.periodo_id
                  where x.alumno_id = v_alumno_id and x.id <> m.id and x.estado = 'aprobada'
                    and p.anio = v_periodo.anio) then
        v_errores := v_errores || jsonb_build_object('codigo', 'duplicado', 'campo', 'alumno_id',
          'mensaje', format('El estudiante ya tiene una matrícula oficializada en %s', v_periodo.anio));
      end if;
    else
      v_alumno_id := null;
    end if;
  end if;

  return jsonb_build_object(
    'ok', jsonb_array_length(v_errores) = 0,
    'errores', v_errores,
    'advertencias', v_avisos,
    'curso_id', v_curso_id,
    'alumno_existente_id', v_alumno_id,
    'run_normalizado', v_run,
    'anio', v_periodo.anio,
    'revisado_en', now());
end $$;

-- Comparación de nombres sin tildes (sin depender de la extensión unaccent).
create or replace function public.unaccent_simple(p text)
returns text language sql immutable set search_path = '' as $$
  select translate(coalesce(p, ''), 'áéíóúüñÁÉÍÓÚÜÑàèìòùÀÈÌÒÙ', 'aeiouunAEIOUUNaeiouAEIOU');
$$;
revoke all on function matricula_priv.revisar(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. RPC: permisos de la sesión
-- ---------------------------------------------------------------------------------------------
create or replace function public.mis_permisos_matricula(p_colegio_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'aprobar',  matricula_priv.puede_aprobar_usuario(auth.uid(), p_colegio_id),
    'verificar', matricula_priv.puede_verificar_usuario(auth.uid(), p_colegio_id),
    'delegar',  matricula_priv.puede_delegar_usuario(auth.uid(), p_colegio_id),
    'autorizado_expresamente', matricula_priv.autorizado_expresamente(auth.uid(), p_colegio_id));
$$;
revoke all on function public.mis_permisos_matricula(uuid) from public, anon;
grant execute on function public.mis_permisos_matricula(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. RPC: verificar una ficha
-- ---------------------------------------------------------------------------------------------
create or replace function public.verificar_matricula(
  p_matricula_id uuid, p_curso_id uuid default null, p_registrar boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_colegio uuid;
  v_estado  text;
  v_res     jsonb;
begin
  if v_uid is null then
    raise exception 'No autorizado para verificar matrículas' using errcode = '42501';
  end if;
  select colegio_id, estado::text into v_colegio, v_estado
    from public.matriculas where id = p_matricula_id for update;
  if v_colegio is null then
    raise exception 'Matrícula no encontrada' using errcode = 'P0002';
  end if;
  if not matricula_priv.puede_verificar_usuario(v_uid, v_colegio) then
    raise exception 'No autorizado para verificar matrículas de este colegio' using errcode = '42501';
  end if;
  if p_curso_id is not null and not exists (select 1 from public.cursos where id = p_curso_id and colegio_id = v_colegio) then
    raise exception 'El curso no pertenece al colegio de la matrícula' using errcode = '22023';
  end if;

  v_res := matricula_priv.revisar(p_matricula_id, p_curso_id);

  if p_registrar and v_estado in ('solicitada', 'en_revision', 'observada', 'verificada') then
    update public.matriculas set
      verificacion   = v_res || jsonb_build_object('revisado_por', v_uid),
      curso_asignado_id = coalesce(p_curso_id, curso_asignado_id),
      estado         = case when (v_res ->> 'ok')::boolean then 'verificada'::public.matricula_estado
                            when v_estado in ('solicitada', 'verificada') then 'en_revision'::public.matricula_estado
                            else estado end,
      verificado_por = case when (v_res ->> 'ok')::boolean then v_uid end,
      verificado_en  = case when (v_res ->> 'ok')::boolean then now() end,
      updated_at     = now()
    where id = p_matricula_id;

    insert into public.change_log (colegio_id, user_id, descripcion)
    select v_colegio, v_uid, format('Verificación de matrícula %s (%s): %s',
             m.codigo_seguimiento, m.estudiante_apellidos,
             case when (v_res ->> 'ok')::boolean then 'sin observaciones, queda verificada'
                  else jsonb_array_length(v_res -> 'errores') || ' observación(es)' end)
      from public.matriculas m where m.id = p_matricula_id;
  end if;
  return v_res;
end $$;
revoke all on function public.verificar_matricula(uuid, uuid, boolean) from public, anon;
grant execute on function public.verificar_matricula(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. RPC: oficializar (misma firma que la versión anterior; el frontend no cambia de llamada)
-- ---------------------------------------------------------------------------------------------
drop function if exists public.aprobar_matricula(uuid, uuid, uuid);
create function public.aprobar_matricula(
  p_matricula_id uuid, p_curso_id uuid, p_revisor_id uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_servicio  boolean := coalesce(auth.role(), '') = 'service_role';
  v_revisor   uuid;
  m           public.matriculas%rowtype;
  v_anio      int;
  v_rev       jsonb;
  v_curso     public.cursos%rowtype;
  v_alumno_id uuid;
  v_numero    int;
  v_lista     int;
  v_hoy       date := (now() at time zone 'America/Santiago')::date;
  v_nuevo     boolean := false;
  v_msg       text;
begin
  if p_matricula_id is null or p_curso_id is null then
    raise exception 'Faltan datos para oficializar la matrícula' using errcode = '22023';
  end if;

  -- Quién oficializa: siempre el usuario autenticado (o, desde el servidor, un revisor explícito).
  if v_servicio then
    if p_revisor_id is null then
      raise exception 'Falta el revisor de la aprobación' using errcode = '42501';
    end if;
    v_revisor := p_revisor_id;
  else
    if v_uid is null then
      raise exception 'No autorizado para aprobar matrículas' using errcode = '42501';
    end if;
    if p_revisor_id is not null and p_revisor_id <> v_uid then
      raise exception 'El revisor indicado no corresponde al usuario autenticado' using errcode = '42501';
    end if;
    v_revisor := v_uid;
  end if;

  -- Bloqueo de la ficha: evita dos oficializaciones simultáneas de la misma matrícula.
  select * into m from public.matriculas where id = p_matricula_id for update;
  if not found then
    raise exception 'Matrícula no encontrada' using errcode = 'P0002';
  end if;

  if not matricula_priv.puede_aprobar_usuario(v_revisor, m.colegio_id) then
    raise exception 'No autorizado para aprobar matrículas de este colegio. Solo pueden oficializar Administración, Dirección o usuarios autorizados por ellas.'
      using errcode = '42501';
  end if;

  if m.estado::text not in ('solicitada', 'en_revision', 'observada', 'verificada') then
    raise exception 'La matrícula no se puede oficializar en su estado actual (%)', m.estado using errcode = '22023';
  end if;

  select * into v_curso from public.cursos where id = p_curso_id;
  if not found or v_curso.colegio_id <> m.colegio_id then
    raise exception 'El curso no pertenece al colegio de la matrícula' using errcode = '22023';
  end if;

  -- Correlativo por colegio y año escolar: un solo cálculo a la vez (se libera al terminar).
  select anio into v_anio from public.periodos_matricula where id = m.periodo_id;
  perform pg_advisory_xact_lock(hashtextextended('horarioes:matricula:' || m.colegio_id::text || ':' || coalesce(v_anio, 0)::text, 0));

  -- Verificación completa dentro de la misma transacción.
  v_rev := matricula_priv.revisar(p_matricula_id, p_curso_id);
  if not (v_rev ->> 'ok')::boolean then
    select string_agg(e ->> 'mensaje', '; ') into v_msg
      from jsonb_array_elements(v_rev -> 'errores') e;
    raise exception 'La ficha no se puede oficializar: %', v_msg using errcode = '22023',
      detail = (v_rev -> 'errores')::text;
  end if;

  -- Estudiante: se reutiliza el existente (vinculado o con el mismo RUN); si no, se crea.
  v_alumno_id := nullif(v_rev ->> 'alumno_existente_id', '')::uuid;
  if v_alumno_id is not null then
    -- Número de lista solo si cambia de curso o no tenía.
    select case when a.curso_id = p_curso_id and a.numero_lista is not null then a.numero_lista end
      into v_lista from public.alumnos a where a.id = v_alumno_id for update;
    if v_lista is null then
      select coalesce(max(numero_lista), 0) + 1 into v_lista
        from public.alumnos where curso_id = p_curso_id and id <> v_alumno_id;
    end if;
    update public.alumnos set
      curso_id         = p_curso_id,
      nivel            = coalesce(v_curso.nivel::text, nivel),
      rut              = coalesce(nullif(btrim(rut), ''), m.estudiante_rut),
      fecha_nacimiento = coalesce(fecha_nacimiento, m.estudiante_fecha_nacimiento),
      apoderado        = btrim(m.apoderado_titular_nombres || ' ' || m.apoderado_titular_apellidos),
      telefono         = m.apoderado_titular_telefono,
      numero_lista     = v_lista,
      retirado_en      = null,
      updated_at       = now()
    where id = v_alumno_id;
  else
    select coalesce(max(numero_lista), 0) + 1 into v_lista from public.alumnos where curso_id = p_curso_id;
    insert into public.alumnos (colegio_id, curso_id, nombres, apellidos, rut, nivel, fecha_nacimiento,
                                apoderado, telefono, numero_lista, fecha_ingreso)
    values (m.colegio_id, p_curso_id, btrim(m.estudiante_nombres), btrim(m.estudiante_apellidos),
            nullif(btrim(m.estudiante_rut), ''), v_curso.nivel::text, m.estudiante_fecha_nacimiento,
            btrim(m.apoderado_titular_nombres || ' ' || m.apoderado_titular_apellidos),
            m.apoderado_titular_telefono, v_lista, v_hoy)
    returning id into v_alumno_id;
    v_nuevo := true;
  end if;

  -- Número de matrícula: se conserva si ya tenía; si no, el siguiente del colegio en ese año.
  if m.numero_matricula is not null then
    v_numero := m.numero_matricula;
  else
    select coalesce(max(x.numero_matricula), 0) + 1 into v_numero
      from public.matriculas x join public.periodos_matricula p on p.id = x.periodo_id
     where x.colegio_id = m.colegio_id and p.anio = v_anio;
  end if;

  update public.matriculas set
    estado            = 'aprobada',
    curso_asignado_id = p_curso_id,
    numero_matricula  = v_numero,
    alumno_id         = v_alumno_id,
    revisado_por      = v_revisor,
    fecha_aprobacion  = now(),
    verificacion      = v_rev || jsonb_build_object('revisado_por', v_revisor),
    verificado_por    = coalesce(verificado_por, v_revisor),
    verificado_en     = coalesce(verificado_en, now()),
    updated_at        = now()
  where id = p_matricula_id;

  return jsonb_build_object(
    'matricula_id', p_matricula_id,
    'numero_matricula', v_numero,
    'alumno_id', v_alumno_id,
    'alumno_nuevo', v_nuevo,
    'numero_lista', v_lista,
    'curso_id', p_curso_id,
    'estado', 'aprobada',
    'aprobado_por', v_revisor,
    'advertencias', v_rev -> 'advertencias');
end $$;
revoke all on function public.aprobar_matricula(uuid, uuid, uuid) from public, anon;
grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to authenticated, service_role;
comment on function public.aprobar_matricula(uuid, uuid, uuid) is
  'Oficialización de matrícula: valida permisos (admin, direccion, superadmin o autorización expresa), verifica la ficha, crea o actualiza al estudiante sin duplicarlo, asigna correlativo y número de lista, todo en una transacción. El revisor es siempre el usuario autenticado.';

-- ---------------------------------------------------------------------------------------------
-- 8. RPC: autorizar, revocar y listar personas que pueden oficializar
-- ---------------------------------------------------------------------------------------------
create or replace function public.otorgar_aprobador_matricula(p_colegio_id uuid, p_user_id uuid, p_motivo text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not matricula_priv.puede_delegar_usuario(v_uid, p_colegio_id) then
    raise exception 'Solo Dirección o Administración pueden autorizar la oficialización de matrículas' using errcode = '42501';
  end if;
  if not exists (select 1 from public.user_roles where user_id = p_user_id and colegio_id = p_colegio_id) then
    raise exception 'La persona no pertenece a este establecimiento' using errcode = '22023';
  end if;
  if matricula_priv.autorizado_expresamente(p_user_id, p_colegio_id) then
    return;
  end if;
  insert into public.matricula_aprobadores (colegio_id, user_id, otorgado_por, motivo)
  values (p_colegio_id, p_user_id, v_uid, nullif(btrim(coalesce(p_motivo, '')), ''));
  insert into public.change_log (colegio_id, user_id, descripcion)
  select p_colegio_id, v_uid, 'Autorizó a ' || coalesce(nullif(p.display_name, ''), p.email, p_user_id::text)
         || ' para oficializar matrículas'
    from (select p_user_id as uid) u left join public.profiles p on p.user_id = u.uid limit 1;
end $$;

create or replace function public.revocar_aprobador_matricula(p_colegio_id uuid, p_user_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not matricula_priv.puede_delegar_usuario(v_uid, p_colegio_id) then
    raise exception 'Solo Dirección o Administración pueden revocar autorizaciones de matrícula' using errcode = '42501';
  end if;
  update public.matricula_aprobadores set revocado_por = v_uid, revocado_en = now()
   where colegio_id = p_colegio_id and user_id = p_user_id and revocado_en is null;
  if found then
    insert into public.change_log (colegio_id, user_id, descripcion)
    select p_colegio_id, v_uid, 'Revocó la autorización de ' || coalesce(nullif(p.display_name, ''), p.email, p_user_id::text)
           || ' para oficializar matrículas'
      from (select p_user_id as uid) u left join public.profiles p on p.user_id = u.uid limit 1;
  end if;
end $$;

create or replace function public.listar_aprobadores_matricula(p_colegio_id uuid)
returns table (user_id uuid, nombre text, email text, roles text[], por_rol boolean,
               autorizado boolean, otorgado_en timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not matricula_priv.puede_delegar_usuario(auth.uid(), p_colegio_id) then
    raise exception 'Solo Dirección o Administración pueden ver las autorizaciones de matrícula' using errcode = '42501';
  end if;
  return query
  select r.user_id,
         coalesce(nullif(max(p.display_name), ''), max(p.email), 'Usuario sin perfil')::text,
         max(p.email)::text,
         array_agg(distinct r.role::text order by r.role::text),
         bool_or(r.role::text in ('admin', 'direccion')),
         exists (select 1 from public.matricula_aprobadores a
                  where a.colegio_id = p_colegio_id and a.user_id = r.user_id and a.revocado_en is null),
         (select max(a.otorgado_en) from public.matricula_aprobadores a
           where a.colegio_id = p_colegio_id and a.user_id = r.user_id and a.revocado_en is null)
    from public.user_roles r
    left join public.profiles p on p.user_id = r.user_id
   where r.colegio_id = p_colegio_id
   group by r.user_id
   order by 2;
end $$;

revoke all on function public.otorgar_aprobador_matricula(uuid, uuid, text),
  public.revocar_aprobador_matricula(uuid, uuid), public.listar_aprobadores_matricula(uuid) from public, anon;
grant execute on function public.otorgar_aprobador_matricula(uuid, uuid, text),
  public.revocar_aprobador_matricula(uuid, uuid), public.listar_aprobadores_matricula(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 9. Protección de matriculas frente a escrituras directas de la API
--    Se aplica solo cuando el rol efectivo es anon o authenticated (PostgREST). Las funciones
--    SECURITY DEFINER de arriba y el servidor (service_role) no pasan por estas reglas.
-- ---------------------------------------------------------------------------------------------
create or replace function matricula_priv.proteger_matricula()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_datos_cambiaron boolean;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if current_user = 'anon' then
      raise exception 'Las postulaciones públicas se registran desde el portal del establecimiento' using errcode = '42501';
    end if;
    if new.estado::text not in ('borrador', 'solicitada', 'en_revision') then
      raise exception 'Una ficha nueva solo puede quedar como solicitada o en revisión; la verificación y la oficialización se hacen con sus acciones'
        using errcode = '42501';
    end if;
    if new.numero_matricula is not null or new.alumno_id is not null or new.revisado_por is not null
       or new.fecha_aprobacion is not null or new.verificado_por is not null or new.verificado_en is not null
       or new.verificacion is not null or new.curso_asignado_id is not null then
      raise exception 'Una ficha nueva no puede traer número de matrícula, estudiante vinculado, curso asignado ni datos de aprobación'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.colegio_id is distinct from old.colegio_id or new.periodo_id is distinct from old.periodo_id
     or new.codigo_seguimiento is distinct from old.codigo_seguimiento
     or new.numero_matricula is distinct from old.numero_matricula
     or new.alumno_id is distinct from old.alumno_id
     or new.revisado_por is distinct from old.revisado_por
     or new.fecha_aprobacion is distinct from old.fecha_aprobacion
     or new.verificado_por is distinct from old.verificado_por
     or new.verificado_en is distinct from old.verificado_en
     or new.verificacion is distinct from old.verificacion then
    raise exception 'Estos datos de la matrícula solo cambian al verificar u oficializar' using errcode = '42501';
  end if;

  if old.estado = 'aprobada' then
    if new.estado = 'retirada' then
      if not matricula_priv.puede_aprobar(old.colegio_id) then
        raise exception 'Solo quien puede oficializar matrículas puede retirarlas' using errcode = '42501';
      end if;
    elsif new.estado <> 'aprobada' then
      raise exception 'Una matrícula oficializada solo puede pasar a retirada' using errcode = '42501';
    end if;
    -- Del resto de la ficha oficializada solo cambian las observaciones internas y los
    -- antecedentes de la Ficha Admisión (datos_ficha) (estos, solo quien puede verificar).
    if (to_jsonb(new) - array['estado', 'observaciones_internas', 'datos_ficha', 'updated_at'])
       is distinct from (to_jsonb(old) - array['estado', 'observaciones_internas', 'datos_ficha', 'updated_at']) then
      raise exception 'La matrícula está oficializada: sus datos ya no se modifican (solo observaciones internas y antecedentes complementarios)'
        using errcode = '42501';
    end if;
    if new.datos_ficha is distinct from old.datos_ficha
       and not matricula_priv.puede_verificar(old.colegio_id) then
      raise exception 'No autorizado para modificar los antecedentes de una matrícula oficializada' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.estado is distinct from old.estado then
    if new.estado::text in ('aprobada', 'verificada') then
      raise exception 'Para dejar la ficha %, use las acciones Verificar u Oficializar', new.estado using errcode = '42501';
    end if;
    if new.estado::text in ('rechazada', 'retirada') and not matricula_priv.puede_verificar(old.colegio_id) then
      raise exception 'No autorizado para rechazar o retirar matrículas' using errcode = '42501';
    end if;
  end if;

  if new.curso_asignado_id is distinct from old.curso_asignado_id and new.curso_asignado_id is not null
     and not exists (select 1 from public.cursos k where k.id = new.curso_asignado_id and k.colegio_id = old.colegio_id) then
    raise exception 'El curso no pertenece al colegio de la matrícula' using errcode = '22023';
  end if;

  -- Una ficha verificada que cambia sus datos debe verificarse de nuevo.
  if old.estado = 'verificada' and new.estado = 'verificada' then
    -- Los antecedentes complementarios no forman parte de la verificación.
    v_datos_cambiaron := (to_jsonb(new) - array['observaciones_internas', 'motivo_observacion_publico', 'datos_ficha', 'updated_at'])
                         is distinct from
                         (to_jsonb(old) - array['observaciones_internas', 'motivo_observacion_publico', 'datos_ficha', 'updated_at']);
    if v_datos_cambiaron then
      new.estado := 'en_revision';
      -- verificado_* y verificacion se conservan como historial de la última verificación;
      -- el estado indica que debe repetirse.
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_proteger_matricula on public.matriculas;
create trigger trg_proteger_matricula
  before insert or update on public.matriculas
  for each row execute function matricula_priv.proteger_matricula();
grant execute on function matricula_priv.proteger_matricula() to authenticated, anon;
grant usage on schema matricula_priv to anon;

-- ---------------------------------------------------------------------------------------------
-- 10. Inserción directa: solo personal autenticado de su colegio
-- ---------------------------------------------------------------------------------------------
drop policy if exists "Public can insert matriculas" on public.matriculas;
drop policy if exists matriculas_insert_personal on public.matriculas;
create policy matriculas_insert_personal on public.matriculas
  for insert to authenticated
  with check (
    colegio_id is not null and periodo_id is not null
    and estudiante_nombres is not null and estudiante_apellidos is not null
    and ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) or c1_rls.c1_is_superadmin(auth.uid()))
    and exists (select 1 from public.periodos_matricula p where p.id = periodo_id and p.colegio_id = matriculas.colegio_id));

-- ---------------------------------------------------------------------------------------------
-- 11. Seguimiento público antiguo: sin acceso desde la API
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.consultar_seguimiento_matricula(text, text)') is not null then
    revoke all on function public.consultar_seguimiento_matricula(text, text) from public, anon, authenticated;
  end if;
end $$;

commit;
