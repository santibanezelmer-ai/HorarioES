-- supabase/migrations/20261201120000_fase1a_esquema.sql   (v7 · Matrícula pública segura)
begin;

-- 1. Helpers ---------------------------------------------------------------
create or replace function public.storage_colegio_id(_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when split_part(_name, '/', 1)
              ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(_name, '/', 1)::uuid end
$$;

-- v6: fecha real (no solo su forma). make_date rechaza 2023-02-29, 2024-13-01 o el año 0;
-- el formato estricto excluye 'today', 'infinity', 'epoch' o '2024-1-5', que ::date aceptaría.
create or replace function public.fecha_iso_valida(p text, p_min date, p_max date)
returns date language plpgsql immutable set search_path = '' as $$
declare v date;
begin
  if p is null or p !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  begin
    v := make_date(substr(p, 1, 4)::int, substr(p, 6, 2)::int, substr(p, 9, 2)::int);
  exception when others then
    return null;
  end;
  if v < p_min or v > p_max then return null; end if;
  return v;
end $$;

-- 2. Control del portal (modo mantenimiento, D13) ---------------------------
create table if not exists public.portal_matricula_control (
  id             smallint primary key default 1 check (id = 1),
  modo           text not null default 'activo' check (modo in ('activo','mantenimiento')),
  mensaje        text check (char_length(mensaje) <= 300),
  actualizado_en timestamptz not null default now()
);
insert into public.portal_matricula_control (id) values (1) on conflict do nothing;
alter table public.portal_matricula_control enable row level security;
revoke all on public.portal_matricula_control from anon, authenticated;

-- v7: el envío con documentos exige bucket privado (guarda contra un R2 sin M1b)
create or replace function public.bucket_matriculas_privado()
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce((select not b.public from storage.buckets b where b.id = 'matriculas'), false)
$$;

-- v7: exclusión mutua del cron con vencimiento (no depende de bloqueos de sesión,
-- que no sobreviven al pooler en modo transacción)
create table if not exists public.cron_ejecuciones (
  nombre      text primary key,
  ejecucion   uuid,
  lease_hasta timestamptz,
  iniciada_en timestamptz,
  terminada_en timestamptz,
  resultado   jsonb
);
alter table public.cron_ejecuciones enable row level security;
revoke all on public.cron_ejecuciones from anon, authenticated;

create or replace function public.iniciar_cron(p_nombre text, p_ejecucion uuid, p_ttl interval)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare v_ok boolean;
begin
  insert into public.cron_ejecuciones as c (nombre, ejecucion, lease_hasta, iniciada_en)
  values (p_nombre, p_ejecucion, now() + p_ttl, now())
  on conflict (nombre) do update
     set ejecucion = excluded.ejecucion, lease_hasta = excluded.lease_hasta,
         iniciada_en = excluded.iniciada_en, terminada_en = null, resultado = null
   where c.lease_hasta is null or c.lease_hasta < now()
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

create or replace function public.terminar_cron(p_nombre text, p_ejecucion uuid, p_resultado jsonb)
returns void language sql volatile security invoker set search_path = '' as $$
  update public.cron_ejecuciones
     set lease_hasta = null, terminada_en = now(), resultado = p_resultado
   where nombre = p_nombre and ejecucion = p_ejecucion
$$;

-- 3. Matrículas: motivo público y código único por colegio (v6) ------------
alter table public.matriculas add column if not exists motivo_observacion_publico text;

do $$ begin                                   -- V31: si hay duplicados, M1a se detiene
  if exists (select 1 from public.matriculas
             group by colegio_id, upper(codigo_seguimiento) having count(*) > 1) then
    raise exception 'codigos_duplicados: resolver antes de aplicar M1a';
  end if;
end $$;
create unique index if not exists matriculas_colegio_codigo_uidx
  on public.matriculas (colegio_id, upper(codigo_seguimiento));

-- Seguimiento: helpers (sección 3 de la v7)
-- Normaliza y valida un RUT chileno (misma regla que src/lib/rut.ts: validateRut)
create or replace function public.normalizar_rut(p_rut text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v        text := upper(regexp_replace(coalesce(p_rut, ''), '[^0-9kK]', '', 'g'));
  v_cuerpo text;
  v_dv     text;
  v_suma   int := 0;
  v_mult   int := 2;
  v_res    int;
  i        int;
begin
  if length(v) < 7 or length(v) > 9 then return null; end if;
  v_cuerpo := left(v, length(v) - 1);
  v_dv     := right(v, 1);
  if v_cuerpo !~ '^[0-9]+$' then return null; end if;
  if v_cuerpo ~ '^(.)\1+$' or v_cuerpo::bigint < 100000 then return null; end if;
  for i in reverse length(v_cuerpo)..1 loop
    v_suma := v_suma + v_mult * substr(v_cuerpo, i, 1)::int;
    v_mult := case when v_mult = 7 then 2 else v_mult + 1 end;
  end loop;
  v_res := 11 - (v_suma % 11);
  if (case v_res when 11 then '0' when 10 then 'K' else v_res::text end) <> v_dv then
    return null;
  end if;
  return v_cuerpo || v_dv;
end;
$$;

-- Consulta pura (sin límites): slug + código + RUT obligatorios
create or replace function public.consultar_estado_postulacion(
  p_slug text, p_codigo text, p_rut text)
returns table (
  codigo_seguimiento text,
  estado             text,
  estudiante_nombre  text,          -- "Nombres A."
  curso_postula      text,
  curso_asignado     text,          -- solo si estado = 'aprobada'
  numero_matricula   text,          -- v5: text; solo si estado = 'aprobada'
  motivo_observacion text,          -- solo si estado = 'observada'
  fecha_postulacion  timestamptz,
  actualizado_en     timestamptz)
language plpgsql stable security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_slug   text := lower(btrim(coalesce(p_slug, '')));
  v_codigo text := upper(regexp_replace(coalesce(p_codigo, ''), '\s', '', 'g'));
  v_rut    text := public.normalizar_rut(p_rut);
begin
  if v_slug !~ '^[a-z0-9_-]{1,64}$' then return; end if;
  if v_codigo !~ '^[A-Z0-9-]{6,32}$' then return; end if;    -- se ajusta tras V2
  if v_rut is null then return; end if;

  return query
  select m.codigo_seguimiento::text,
         m.estado::text,
         (btrim(m.estudiante_nombres) || ' ' || upper(left(btrim(m.estudiante_apellidos), 1)) || '.')::text,
         cp.nombre::text,
         case when m.estado = 'aprobada' then ca.nombre::text end,
         case when m.estado = 'aprobada' then m.numero_matricula::text end,
         case when m.estado = 'observada' then m.motivo_observacion_publico end,
         m.created_at::timestamptz,
         m.updated_at::timestamptz
  from public.matriculas m
  join public.colegios c     on c.id = m.colegio_id
  left join public.cursos cp on cp.id = m.curso_postula_id
  left join public.cursos ca on ca.id = m.curso_asignado_id
  where lower(c.slug) = v_slug
    and c.activo
    and upper(m.codigo_seguimiento) = v_codigo
    and m.estudiante_rut is not null
    and upper(regexp_replace(m.estudiante_rut, '[^0-9kK]', '', 'g')) = v_rut
    and m.estado <> 'borrador'
  limit 1;
end;
$$;

-- 4. Documentos: ruta, clasificación, integridad -----------------------------
alter table public.matricula_documentos
  alter column archivo_url drop not null,
  add column if not exists archivo_path   text,
  add column if not exists colegio_id     uuid references public.colegios(id) on delete cascade,
  add column if not exists sensible       boolean not null default false,
  add column if not exists tamano_bytes   bigint,
  add column if not exists mime_type      text,
  add column if not exists sha256         text,
  add column if not exists objeto_id      uuid,          -- storage.objects.id al registrar
  add column if not exists objeto_version text,          -- storage.objects.version (V29)
  add column if not exists etag           text,          -- storage.objects.metadata.eTag
  add column if not exists integridad     text not null default 'sin_verificar',
  add column if not exists integridad_verificada_en timestamptz,     -- última comparación de identidad
  add column if not exists contenido_verificado_en  timestamptz,     -- v7: último SHA-256 recalculado y coincidente
  add column if not exists origen         text not null default 'legado';

update public.matricula_documentos d set colegio_id = m.colegio_id
  from public.matriculas m where m.id = d.matricula_id and d.colegio_id is null;
update public.matricula_documentos set sensible = true
 where not sensible and (tipo_documento ilike '%salud%' or tipo_documento ilike '%pie%');

alter table public.matricula_documentos
  add constraint matricula_doc_origen_chk     check (origen in ('legado','postulacion_publica','secretaria')),
  add constraint matricula_doc_integridad_chk check (integridad in ('ok','sin_verificar','alterado','faltante')),
  add constraint matricula_doc_tamano_chk     check (tamano_bytes is null or tamano_bytes between 1 and 10485760),
  add constraint matricula_doc_sha_chk        check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  add constraint matricula_doc_salud_sensible_chk
    check (sensible or not (tipo_documento ilike '%salud%' or tipo_documento ilike '%pie%')),
  add constraint matricula_doc_circuito_completo_chk
    check (origen = 'legado'
           or (archivo_path is not null and colegio_id is not null and sha256 is not null
               and tamano_bytes is not null and mime_type is not null and objeto_id is not null
               and objeto_version is not null and etag is not null            -- v7
               and archivo_url is null)),
  add constraint matricula_doc_path_colegio_chk
    check (archivo_path is null or public.storage_colegio_id(archivo_path) = colegio_id) not valid,
  add constraint matricula_doc_estado_chk
    check (estado in ('pendiente','aprobado','rechazado')) not valid;

create unique index if not exists matricula_documentos_archivo_path_uidx
  on public.matricula_documentos (archivo_path) where archivo_path is not null;
create index if not exists matricula_documentos_colegio_idx on public.matricula_documentos (colegio_id);

-- Clasificación y colegio al insertar. SECURITY DEFINER porque el formulario antiguo (anon,
-- hasta M1c) no puede leer matriculas; solo lee la fila de la matrícula del propio documento.
create or replace function public.clasificar_documento_matricula()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.colegio_id is null then
    select m.colegio_id into new.colegio_id from public.matriculas m where m.id = new.matricula_id;
  end if;
  new.sensible := coalesce(new.sensible, false)
                  or new.tipo_documento ilike '%salud%' or new.tipo_documento ilike '%pie%';
  return new;
end $$;
drop trigger if exists clasificar_documento_matricula on public.matricula_documentos;
create trigger clasificar_documento_matricula before insert on public.matricula_documentos
  for each row execute function public.clasificar_documento_matricula();

-- Contenido y clasificación inmutables para todos, incluido service_role.
-- integridad e integridad_verificada_en sí pueden cambiar (auditoría).
create or replace function public.proteger_documento_matricula()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sensible       is distinct from old.sensible
  or new.tipo_documento is distinct from old.tipo_documento
  or new.archivo_path   is distinct from old.archivo_path
  or new.archivo_url    is distinct from old.archivo_url
  or new.sha256         is distinct from old.sha256
  or new.tamano_bytes   is distinct from old.tamano_bytes
  or new.mime_type      is distinct from old.mime_type
  or new.objeto_id      is distinct from old.objeto_id
  or new.objeto_version is distinct from old.objeto_version
  or new.etag           is distinct from old.etag
  or new.colegio_id     is distinct from old.colegio_id
  or new.matricula_id   is distinct from old.matricula_id
  or new.origen         is distinct from old.origen then
    raise exception 'documento_inmutable' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists proteger_documento_matricula on public.matricula_documentos;
create trigger proteger_documento_matricula before update on public.matricula_documentos
  for each row execute function public.proteger_documento_matricula();

-- El personal solo puede cambiar estado y observación (matricula.$id.tsx:282)
revoke update on public.matricula_documentos from anon, authenticated;
grant  update (estado, observacion) on public.matricula_documentos to authenticated;

-- 5. Registro de solicitudes de descarga (v6) ------------------------------
create table if not exists public.documento_accesos (
  id            bigint generated always as identity primary key,
  documento_id  uuid not null references public.matricula_documentos(id) on delete cascade,
  colegio_id    uuid not null references public.colegios(id) on delete cascade,
  user_id       uuid not null,
  sensible      boolean not null,
  resultado     text not null check (resultado in ('url_emitida','denegado','integridad_fallida')),
  solicitado_en timestamptz not null default now(),
  url_expira_en timestamptz
);
create index if not exists documento_accesos_colegio_idx on public.documento_accesos (colegio_id, solicitado_en desc);
create index if not exists documento_accesos_doc_idx on public.documento_accesos (documento_id);
alter table public.documento_accesos enable row level security;
revoke all on public.documento_accesos from anon, authenticated;
grant select on public.documento_accesos to authenticated;
drop policy if exists "Direccion lee accesos de su colegio" on public.documento_accesos;
create policy "Direccion lee accesos de su colegio" on public.documento_accesos
  for select to authenticated
  using (public.has_role(auth.uid(), colegio_id, 'admin') or public.has_role(auth.uid(), colegio_id, 'direccion'));

-- 6. Límites atómicos -------------------------------------------------------
create table if not exists public.limite_contadores (
  clave    text        not null check (clave ~ '^(ip|rut|env|sec):[0-9a-f]{64}$'),
  ventana  timestamptz not null,
  contador integer     not null check (contador >= 0),
  primary key (clave, ventana)
);
alter table public.limite_contadores enable row level security;
revoke all on public.limite_contadores from anon, authenticated;

-- v6: solo incrementa si hay cupo. Una solicitud rechazada no aumenta el contador.
-- ON CONFLICT DO UPDATE ... WHERE bloquea la fila: las transacciones concurrentes
-- se evalúan una tras otra y solo p_max (>= 1) obtienen true por ventana.
create or replace function public.consumir_limite(p_clave text, p_max integer, p_ventana interval)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare v_ok boolean;
begin
  insert into public.limite_contadores as l (clave, ventana, contador)
  values (p_clave, date_bin(p_ventana, now(), timestamptz '2000-01-01 00:00+00'), 1)
  on conflict (clave, ventana) do update set contador = l.contador + 1
    where l.contador < p_max
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

create or replace function public.devolver_limite(p_clave text, p_ventana interval)
returns void language sql volatile security invoker set search_path = '' as $$
  update public.limite_contadores
     set contador = greatest(contador - 1, 0)
   where clave = p_clave
     and ventana = date_bin(p_ventana, now(), timestamptz '2000-01-01 00:00+00')
$$;

-- 7. Seguimiento con límites -----------------------------------------------
-- v6: si el RUT está limitado después de reservar el cupo de IP, se devuelve el de IP.
-- Un acierto devuelve ambos: los contadores solo cuentan intentos evaluados y fallidos.
create or replace function public.seguimiento_publico(
  p_slug text, p_codigo text, p_rut text, p_clave_ip text, p_clave_rut text)
returns table (
  resultado text, codigo_seguimiento text, estado text, estudiante_nombre text,
  curso_postula text, curso_asignado text, numero_matricula text, motivo_observacion text,
  fecha_postulacion timestamptz, actualizado_en timestamptz)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare r record;
begin
  if not public.consumir_limite(p_clave_ip, 10, interval '15 minutes') then
    resultado := 'limitado'; return next; return;
  end if;
  if p_clave_rut is not null then
    if not public.consumir_limite(p_clave_rut, 5, interval '1 hour') then
      perform public.devolver_limite(p_clave_ip, interval '15 minutes');
      resultado := 'limitado'; return next; return;
    end if;
  end if;
  select * into r from public.consultar_estado_postulacion(p_slug, p_codigo, p_rut);
  if not found then
    resultado := 'no_encontrado'; return next; return;
  end if;
  perform public.devolver_limite(p_clave_ip, interval '15 minutes');
  if p_clave_rut is not null then
    perform public.devolver_limite(p_clave_rut, interval '1 hour');
  end if;
  resultado := 'ok';
  codigo_seguimiento := r.codigo_seguimiento;  estado := r.estado;
  estudiante_nombre  := r.estudiante_nombre;   curso_postula := r.curso_postula;
  curso_asignado     := r.curso_asignado;      numero_matricula := r.numero_matricula;
  motivo_observacion := r.motivo_observacion;  fecha_postulacion := r.fecha_postulacion;
  actualizado_en     := r.actualizado_en;
  return next;
end $$;

-- 8. Autorizaciones de subida ----------------------------------------------
create table if not exists public.matricula_subidas_autorizadas (
  id                  uuid primary key default gen_random_uuid(),
  colegio_id          uuid not null references public.colegios(id) on delete cascade,
  matricula_id        uuid not null references public.matriculas(id) on delete cascade,
  origen              text not null default 'postulacion_publica'
                        check (origen in ('postulacion_publica','secretaria')),
  emitida_por         uuid,                          -- usuario de secretaría (D16)
  tipo                text not null check (tipo in ('nacimiento','notas','salud','otro')),
  sensible_solicitado boolean not null default false,
  ruta_subida         text not null unique,
  ruta_final          text unique,
  mime_esperado       text not null check (mime_esperado in
                        ('application/pdf','image/jpeg','image/png','image/webp','image/heic')),
  tamano_declarado    bigint not null check (tamano_declarado between 1 and 10485760),
  nombre_original     text not null check (char_length(nombre_original) between 1 and 150),
  ticket_hash         text not null check (ticket_hash ~ '^[0-9a-f]{64}$'),
  estado              text not null default 'emitida'
                        check (estado in ('emitida','validando','consumida','expirada','anulada','revision')),  -- v7: revision
  intentos_reconciliacion integer not null default 0,                -- v7
  motivo              text,
  emitida_en          timestamptz not null default now(),
  expira_en           timestamptz not null,
  validando_desde     timestamptz,
  consumida_en        timestamptz,
  limpieza            text not null default 'pendiente' check (limpieza in ('pendiente','en_cola','completa')),
  documento_id        uuid unique references public.matricula_documentos(id) on delete set null,
  check ((origen = 'secretaria') = (emitida_por is not null)),
  check (tipo <> 'otro' or origen = 'secretaria'),
  check (public.storage_colegio_id(ruta_subida) = colegio_id),
  check (ruta_final is null or public.storage_colegio_id(ruta_final) = colegio_id),
  check (expira_en > emitida_en and expira_en <= emitida_en + interval '2 hours'),
  check (estado <> 'validando' or (validando_desde is not null and ruta_final is not null)),
  check (estado <> 'consumida' or consumida_en is not null)
);
create unique index if not exists msa_publica_tipo_uidx
  on public.matricula_subidas_autorizadas (matricula_id, tipo) where origen = 'postulacion_publica';
create index if not exists msa_ticket_idx
  on public.matricula_subidas_autorizadas (ticket_hash) where estado in ('emitida','validando');
create index if not exists msa_validando_idx
  on public.matricula_subidas_autorizadas (validando_desde) where estado = 'validando';
create index if not exists msa_limpieza_idx
  on public.matricula_subidas_autorizadas (emitida_en) where limpieza = 'pendiente';
alter table public.matricula_subidas_autorizadas enable row level security;
revoke all on public.matricula_subidas_autorizadas from anon, authenticated;

-- 9. Cola de borrados de Storage (v6) --------------------------------------
-- Un objeto solo se da por borrado cuando ya no existe en storage.objects.
-- Nunca se toma para borrar una ruta referenciada por un documento.
create table if not exists public.matricula_storage_borrados (
  ruta            text primary key check (public.storage_colegio_id(ruta) is not null),
  autorizacion_id uuid references public.matricula_subidas_autorizadas(id) on delete set null,
  motivo          text not null,
  estado          text not null default 'pendiente'
                    check (estado in ('pendiente','en_proceso','borrado','requiere_revision')),
  intentos        integer not null default 0,
  proximo_intento timestamptz not null default now(),
  lease_hasta     timestamptz,
  ultimo_error    text,
  creado_en       timestamptz not null default now(),
  borrado_en      timestamptz
);
create index if not exists msb_pendientes_idx
  on public.matricula_storage_borrados (proximo_intento) where estado in ('pendiente','en_proceso');
create index if not exists msb_autorizacion_idx on public.matricula_storage_borrados (autorizacion_id);
alter table public.matricula_storage_borrados enable row level security;
revoke all on public.matricula_storage_borrados from anon, authenticated;

-- v7: rechaza rutas referenciadas por un documento; si la ruta ya estaba 'borrado'
-- (por ejemplo, se volvió a subir con un token vigente), se vuelve a armar.
create or replace function public.encolar_borrado(p_ruta text, p_autorizacion uuid, p_motivo text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_ruta is null or public.storage_colegio_id(p_ruta) is null then return; end if;
  if exists (select 1 from public.matricula_documentos d where d.archivo_path = p_ruta) then return; end if;
  insert into public.matricula_storage_borrados as b (ruta, autorizacion_id, motivo)
  values (p_ruta, p_autorizacion, left(p_motivo, 60))
  on conflict (ruta) do update
     set estado = 'pendiente', intentos = 0, proximo_intento = now(), lease_hasta = null,
         ultimo_error = null, borrado_en = null, motivo = excluded.motivo
   where b.estado = 'borrado';
end $$;

-- v7: selección y marca en dos sentencias explícitas (sin depender de RETURN QUERY sobre UPDATE)
create or replace function public.tomar_borrados(p_max integer)
returns table (ruta text)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare v_rutas text[];
begin
  update public.matricula_storage_borrados b
     set estado = 'requiere_revision', ultimo_error = 'referenciada_por_documento', lease_hasta = null
   where b.estado in ('pendiente','en_proceso')
     and exists (select 1 from public.matricula_documentos d where d.archivo_path = b.ruta);

  select array_agg(x.ruta) into v_rutas
    from (select b.ruta from public.matricula_storage_borrados b
           where (b.estado = 'pendiente' and b.proximo_intento <= now())
              or (b.estado = 'en_proceso' and b.lease_hasta < now())
           order by b.proximo_intento
           limit greatest(least(coalesce(p_max, 50), 200), 1)
           for update skip locked) x;
  if v_rutas is null then return; end if;

  update public.matricula_storage_borrados b
     set estado = 'en_proceso', lease_hasta = now() + interval '5 minutes', intentos = b.intentos + 1
   where b.ruta = any (v_rutas);
  return query select unnest(v_rutas);
end $$;

-- El servidor llama a esto después de storage.remove(), con las rutas que intentó borrar.
create or replace function public.confirmar_borrados(p_rutas text[], p_error text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  update public.matricula_storage_borrados b
     set estado = 'borrado', borrado_en = now(), lease_hasta = null, ultimo_error = null
   where b.ruta = any (p_rutas) and b.estado = 'en_proceso'
     and not exists (select 1 from storage.objects o
                      where o.bucket_id = 'matriculas' and o.name = b.ruta);

  update public.matricula_storage_borrados b           -- siguen existiendo: reintento con espera
     set estado = case when b.intentos >= 10 then 'requiere_revision' else 'pendiente' end,
         proximo_intento = now() + least(interval '1 minute' * power(2, b.intentos), interval '6 hours'),
         lease_hasta = null,
         ultimo_error = left(coalesce(p_error, 'objeto_sigue_existiendo'), 200)
   where b.ruta = any (p_rutas) and b.estado = 'en_proceso';

  update public.matricula_subidas_autorizadas a        -- limpieza completa solo con todo borrado
     set limpieza = 'completa'
   where a.limpieza = 'en_cola'
     and a.id in (select b.autorizacion_id from public.matricula_storage_borrados b where b.ruta = any (p_rutas))
     and not exists (select 1 from public.matricula_storage_borrados b
                      where b.autorizacion_id = a.id and b.estado <> 'borrado');
end $$;

-- Programa la limpieza de autorizaciones terminadas (después de vencer el token).
create or replace function public.programar_limpieza_autorizaciones(p_max integer)
returns integer language plpgsql volatile security invoker set search_path = '' as $$
declare a record; n integer := 0;
begin
  update public.matricula_subidas_autorizadas
     set estado = 'expirada', motivo = 'vencida'
   where estado = 'emitida' and expira_en < now();
  for a in
    select s.id, s.ruta_subida, s.ruta_final, s.estado, s.motivo
      from public.matricula_subidas_autorizadas s
     where s.limpieza = 'pendiente'
       and s.estado in ('consumida','expirada','anulada')
       and s.emitida_en < now() - interval '2 hours 10 minutes'
     order by s.emitida_en
     limit greatest(least(coalesce(p_max, 50), 200), 1)
     for update of s skip locked
  loop
    perform public.encolar_borrado(a.ruta_subida, a.id, 'resto_subida');
    -- v7: nunca el destino ocupado por un objeto ajeno
    if a.estado <> 'consumida' and a.ruta_final is not null
       and a.motivo is distinct from 'destino_ocupado' then
      perform public.encolar_borrado(a.ruta_final, a.id, 'final_no_registrado');
    end if;
    update public.matricula_subidas_autorizadas set limpieza = 'en_cola' where id = a.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 10. Postulación pública atómica -----------------------------------------
-- v6: valida todo (incluida la fecha real) ANTES de consumir el límite; consume;
-- inserta con reintento ante colisión del código; crea autorizaciones.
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

-- 11. Incorporación por secretaría (D16) ------------------------------------
-- v7: estado de la matrícula, tope de documentos y devolución del id de autorización
create or replace function public.emitir_subida_secretaria(
  p_matricula_id uuid, p_user_id uuid, p_clave_sec text, p_ticket_hash text,
  p_tipo text, p_mime text, p_tamano bigint, p_nombre text, p_sensible boolean)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare v_colegio uuid; v_estado text; v_id uuid; v_ext text; v_ruta text; v_sens boolean; v_nombre text;
begin
  if p_user_id is null or p_matricula_id is null then return '{"resultado":"no_autorizado"}'; end if;
  select m.colegio_id, m.estado::text into v_colegio, v_estado
    from public.matriculas m join public.colegios c on c.id = m.colegio_id
   where m.id = p_matricula_id and c.activo;
  if v_colegio is null then return '{"resultado":"no_autorizado"}'; end if;   -- igual que sin permiso
  if v_estado = 'borrador' then return '{"resultado":"estado_no_permitido"}'; end if;

  v_sens := coalesce(p_sensible, false) or p_tipo = 'salud';
  if not exists (select 1 from public.user_roles r
                  where r.user_id = p_user_id and r.colegio_id = v_colegio
                    and (r.role in ('admin','direccion','utp')
                         or (r.role = 'inspectoria' and not v_sens))) then
    return '{"resultado":"no_autorizado"}';
  end if;

  v_nombre := btrim(regexp_replace(coalesce(p_nombre, ''), '[[:cntrl:]]', '', 'g'));
  if coalesce(p_tipo, '') not in ('nacimiento','notas','salud','otro') then return '{"resultado":"datos_invalidos"}'; end if;
  if coalesce(p_mime, '') not in ('application/pdf','image/jpeg','image/png','image/webp','image/heic') then return '{"resultado":"datos_invalidos"}'; end if;
  if p_tamano is null or p_tamano < 1 or p_tamano > 10485760 then return '{"resultado":"datos_invalidos"}'; end if;
  if char_length(v_nombre) < 1 or char_length(v_nombre) > 150 then return '{"resultado":"datos_invalidos"}'; end if;
  if coalesce(p_ticket_hash, '') !~ '^[0-9a-f]{64}$' then return '{"resultado":"datos_invalidos"}'; end if;
  if (select count(*) from public.matricula_documentos d where d.matricula_id = p_matricula_id)
     + (select count(*) from public.matricula_subidas_autorizadas s
         where s.matricula_id = p_matricula_id and s.estado in ('emitida','validando')) >= 20 then
    return '{"resultado":"limite_documentos"}';
  end if;
  if not public.bucket_matriculas_privado() then return '{"resultado":"documentos_no_disponibles"}'; end if;
  if not public.consumir_limite(p_clave_sec, 30, interval '1 hour') then return '{"resultado":"limitado"}'; end if;

  v_id   := gen_random_uuid();
  v_ext  := case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg'
              when 'image/png' then 'png' when 'image/webp' then 'webp' else 'heic' end;
  v_ruta := v_colegio::text || '/entrantes/' || v_id::text || '.' || v_ext;
  insert into public.matricula_subidas_autorizadas
    (id, colegio_id, matricula_id, origen, emitida_por, tipo, sensible_solicitado, ruta_subida,
     mime_esperado, tamano_declarado, nombre_original, ticket_hash, expira_en)
  values (v_id, v_colegio, p_matricula_id, 'secretaria', p_user_id, p_tipo, v_sens, v_ruta,
          p_mime, p_tamano, v_nombre, p_ticket_hash, now() + interval '2 hours');
  return jsonb_build_object('resultado', 'ok', 'autorizacion_id', v_id, 'ruta', v_ruta);
end $$;

-- 12. Confirmación --------------------------------------------------------
-- 12a. Reserva. SKIP LOCKED: confirmaciones simultáneas no procesan dos veces una fila.
--      La reserva por slug solo aplica a la postulación pública; secretaría usa p_slug = null.
-- v7: solo postulación pública (la rama de secretaría pasa a su propia función)
create or replace function public.reservar_subidas_postulacion(p_ticket_hash text, p_slug text)
returns table (autorizacion_id uuid, tipo_doc text, ruta_subida text, ruta_final text,
               mime_esperado text, tamano_declarado bigint)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare a record; v_final text;
begin
  if coalesce(p_ticket_hash, '') !~ '^[0-9a-f]{64}$' then return; end if;
  if coalesce(p_slug, '') = '' then return; end if;
  -- Solo autorizaciones del circuito público: nunca toca las de secretaría
  update public.matricula_subidas_autorizadas s
     set estado = 'expirada', motivo = 'vencida'
   where s.ticket_hash = p_ticket_hash and s.origen = 'postulacion_publica'
     and s.estado = 'emitida' and s.expira_en <= now();
  for a in
    select s.* from public.matricula_subidas_autorizadas s
      join public.matriculas m on m.id = s.matricula_id
      join public.colegios  c on c.id = s.colegio_id
     where s.ticket_hash = p_ticket_hash and s.estado = 'emitida'
       and s.origen = 'postulacion_publica' and m.estado = 'solicitada' and c.activo
       and lower(c.slug) = lower(btrim(p_slug))
     order by s.tipo
     for update of s skip locked
  loop
    v_final := a.colegio_id::text || '/postulaciones/' || gen_random_uuid()::text
               || '.' || split_part(a.ruta_subida, '.', 2);
    update public.matricula_subidas_autorizadas
       set estado = 'validando', validando_desde = now(), ruta_final = v_final
     where id = a.id;
    autorizacion_id := a.id;  tipo_doc := a.tipo;  ruta_subida := a.ruta_subida;
    ruta_final := v_final;    mime_esperado := a.mime_esperado;  tamano_declarado := a.tamano_declarado;
    return next;
  end loop;
end $$;

-- v7: reserva de secretaría; vuelve a comprobar emisor, rol y clasificación al confirmar
create or replace function public.reservar_subidas_secretaria(p_ticket_hash text, p_user_id uuid)
returns table (autorizacion_id uuid, tipo_doc text, ruta_subida text, ruta_final text,
               mime_esperado text, tamano_declarado bigint)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare a record; v_final text;
begin
  if coalesce(p_ticket_hash, '') !~ '^[0-9a-f]{64}$' or p_user_id is null then return; end if;
  for a in
    select s.* from public.matricula_subidas_autorizadas s
      join public.colegios c on c.id = s.colegio_id
     where s.ticket_hash = p_ticket_hash and s.estado = 'emitida' and s.expira_en > now()
       and s.origen = 'secretaria' and s.emitida_por = p_user_id and c.activo
       and exists (select 1 from public.user_roles r
                    where r.user_id = p_user_id and r.colegio_id = s.colegio_id
                      and (r.role in ('admin','direccion','utp')
                           or (r.role = 'inspectoria' and not s.sensible_solicitado)))
     for update of s skip locked
  loop
    v_final := a.colegio_id::text || '/postulaciones/' || gen_random_uuid()::text
               || '.' || split_part(a.ruta_subida, '.', 2);
    update public.matricula_subidas_autorizadas
       set estado = 'validando', validando_desde = now(), ruta_final = v_final
     where id = a.id;
    autorizacion_id := a.id;  tipo_doc := a.tipo;  ruta_subida := a.ruta_subida;
    ruta_final := v_final;    mime_esperado := a.mime_esperado;  tamano_declarado := a.tamano_declarado;
    return next;
  end loop;
end $$;

-- 12b. Registro idempotente. Resultados: registrado | rechazado | no_encontrado | sin_reserva
--      no_encontrado NO anula: la reconciliación decide (el objeto puede estar en ruta_subida).
-- v7: el servidor envía la identidad leída ANTES de descargar; si la identidad actual difiere,
-- el archivo cambió entre la lectura y el registro: se marca 'revision' (sin borrar).
-- Aislamiento de circuitos: p_origen es obligatorio y debe coincidir con el origen de la
-- autorización. La confirmación pública pasa 'postulacion_publica', la de secretaría
-- 'secretaria' y la reconciliación el origen que le devuelve reconciliar_reservas.
-- Resultados: registrado | rechazado | revision | no_encontrado | sin_reserva
create or replace function public.registrar_documento_postulacion(
  p_autorizacion_id uuid, p_ticket_hash text, p_origen text, p_sha256 text, p_tamano bigint,
  p_objeto_id uuid, p_objeto_version text, p_etag text)
returns text
language plpgsql volatile security invoker set search_path = '' as $$
declare a record; o record; v_doc uuid;
begin
  if p_origen is null or p_origen not in ('postulacion_publica','secretaria') then
    return 'sin_reserva';
  end if;
  select s.* into a from public.matricula_subidas_autorizadas s
   where s.id = p_autorizacion_id and s.ticket_hash = p_ticket_hash
     and s.origen = p_origen
   for update;
  if not found then return 'sin_reserva'; end if;

  if a.estado = 'consumida' then                      -- reintento tras una respuesta perdida
    if exists (select 1 from public.matricula_documentos d
                where d.id = a.documento_id and d.sha256 = p_sha256
                  and d.objeto_id = p_objeto_id and d.objeto_version = p_objeto_version) then
      return 'registrado';
    end if;
    return 'sin_reserva';
  end if;
  if a.estado <> 'validando' then return 'sin_reserva'; end if;

  -- Secretaría: el emisor debe conservar el rol en el colegio al momento del registro.
  if a.origen = 'secretaria' and not exists (
       select 1 from public.user_roles r
        where r.user_id = a.emitida_por and r.colegio_id = a.colegio_id
          and (r.role in ('admin','direccion','utp')
               or (r.role = 'inspectoria' and not a.sensible_solicitado))) then
    update public.matricula_subidas_autorizadas
       set estado = 'anulada', motivo = 'rol_revocado' where id = a.id;
    perform public.encolar_borrado(a.ruta_subida, a.id, 'rol_revocado');
    perform public.encolar_borrado(a.ruta_final, a.id, 'rol_revocado');
    return 'rechazado';
  end if;

  select ob.id, ob.version, (ob.metadata->>'size')::bigint as size,
         ob.metadata->>'mimetype' as mime, ob.metadata->>'eTag' as etag
    into o
    from storage.objects ob
   where ob.bucket_id = 'matriculas' and ob.name = a.ruta_final;
  if not found then return 'no_encontrado'; end if;

  -- Identidad incompleta: no se puede vigilar después; no se registra (V29)
  if o.version is null or o.etag is null or o.id is null then
    update public.matricula_subidas_autorizadas
       set estado = 'revision', motivo = 'identidad_incompleta' where id = a.id;
    return 'revision';
  end if;
  -- Cambió entre la lectura previa a la descarga y ahora
  if o.id is distinct from p_objeto_id or o.version is distinct from p_objeto_version
     or o.etag is distinct from p_etag then
    update public.matricula_subidas_autorizadas
       set estado = 'revision', motivo = 'identidad_cambio' where id = a.id;
    return 'revision';
  end if;
  -- Contenido inválido con certeza: anular y borrar
  if coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$'
     or o.size is distinct from p_tamano
     or p_tamano is distinct from a.tamano_declarado
     or o.mime is distinct from a.mime_esperado then
    update public.matricula_subidas_autorizadas
       set estado = 'anulada', motivo = 'verificacion_fallida' where id = a.id;
    perform public.encolar_borrado(a.ruta_final, a.id, 'verificacion_fallida');
    return 'rechazado';
  end if;

  insert into public.matricula_documentos
    (matricula_id, colegio_id, tipo_documento, nombre_archivo, archivo_path, archivo_url,
     estado, sensible, tamano_bytes, mime_type, sha256, objeto_id, objeto_version, etag,
     integridad, integridad_verificada_en, contenido_verificado_en, origen)
  values (a.matricula_id, a.colegio_id,
          case a.tipo when 'nacimiento' then 'Certificado de Nacimiento'
                      when 'notas'      then 'Certificado de Estudios / Notas'
                      when 'salud'      then 'Informe de Salud / PIE'
                      else                   'Otro documento' end,
          a.nombre_original, a.ruta_final, null, 'pendiente',
          a.tipo = 'salud' or a.sensible_solicitado, p_tamano, a.mime_esperado, p_sha256,
          o.id, o.version, o.etag, 'ok', now(), now(), a.origen)
  returning id into v_doc;

  update public.matricula_subidas_autorizadas
     set estado = 'consumida', consumida_en = now(), documento_id = v_doc
   where id = a.id;
  return 'registrado';
end $$;

-- 12c. Anular (contenido inválido) y liberar (todavía no subido)
-- v7: exige el ticket y el origen del circuito que llama (p_origen obligatorio);
-- p_encolar_final = false cuando el destino estaba ocupado por un objeto ajeno
create or replace function public.anular_subida_postulacion(
  p_autorizacion_id uuid, p_ticket_hash text, p_origen text, p_motivo text, p_encolar_final boolean)
returns void language plpgsql volatile security invoker set search_path = '' as $$
declare a record;
begin
  if p_origen is null or p_origen not in ('postulacion_publica','secretaria') then return; end if;
  update public.matricula_subidas_autorizadas
     set estado = 'anulada', motivo = left(coalesce(p_motivo, 'anulada'), 60)
   where id = p_autorizacion_id and ticket_hash = p_ticket_hash and origen = p_origen
     and estado = 'validando'
  returning id, ruta_subida, ruta_final into a;
  if found then
    perform public.encolar_borrado(a.ruta_subida, a.id, 'anulada');
    if coalesce(p_encolar_final, false) then
      perform public.encolar_borrado(a.ruta_final, a.id, 'anulada');
    end if;
  end if;
end $$;

-- v7: exige el ticket y el origen del circuito que llama; no libera si el objeto ya está en
-- ruta_final (evita perderle el rastro). Un p_origen nulo o desconocido no coincide con nada.
create or replace function public.liberar_subida_postulacion(
  p_autorizacion_id uuid, p_ticket_hash text, p_origen text)
returns void language sql volatile security invoker set search_path = '' as $$
  update public.matricula_subidas_autorizadas s
     set estado = 'emitida', validando_desde = null, ruta_final = null
   where s.id = p_autorizacion_id and s.ticket_hash = p_ticket_hash
     and p_origen in ('postulacion_publica','secretaria') and s.origen = p_origen
     and s.estado = 'validando' and s.expira_en > now()
     and not exists (select 1 from storage.objects o
                      where o.bucket_id = 'matriculas' and o.name = s.ruta_final)
$$;

-- 12d. Reconciliación de reservas detenidas (cron): informa dónde está el objeto.
--      Renueva validando_desde para que dos ejecuciones no tomen la misma fila.
-- v7: también rescata autorizaciones 'emitida' con archivo subido y sin confirmar
-- (el apoderado cerró la página o la confirmación nunca llegó). Las reserva con una ruta
-- final nueva. Tras 10 intentos fallidos pasa a 'revision' (sin borrado automático).
create or replace function public.reconciliar_reservas(p_max integer)
returns table (autorizacion_id uuid, ticket_hash text, origen text, ruta_subida text, ruta_final text,
               mime_esperado text, tamano_declarado bigint, existe_subida boolean,
               existe_final boolean, vencida boolean)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare a record; v_final text;
begin
  update public.matricula_subidas_autorizadas
     set estado = 'revision', motivo = 'reconciliacion_agotada'
   where estado = 'validando' and intentos_reconciliacion >= 10;

  -- v7: subidas de secretaría cuyo emisor ya no tiene el rol necesario no se registran
  update public.matricula_subidas_autorizadas s
     set estado = 'anulada', motivo = 'rol_revocado'
   where s.origen = 'secretaria' and s.estado in ('emitida','validando','expirada')
     and s.limpieza = 'pendiente'
     and not exists (select 1 from public.user_roles r
                      where r.user_id = s.emitida_por and r.colegio_id = s.colegio_id
                        and (r.role in ('admin','direccion','utp')
                             or (r.role = 'inspectoria' and not s.sensible_solicitado)));

  for a in
    select s.* from public.matricula_subidas_autorizadas s
     where (s.estado = 'validando' and s.validando_desde < now() - interval '15 minutes')
        or (s.estado in ('emitida','expirada') and s.limpieza = 'pendiente'
            and s.emitida_en < now() - interval '10 minutes'
            and exists (select 1 from storage.objects o
                         where o.bucket_id = 'matriculas' and o.name = s.ruta_subida))
     order by s.emitida_en
     limit greatest(least(coalesce(p_max, 20), 100), 1)
     for update skip locked
  loop
    v_final := coalesce(a.ruta_final,
                        a.colegio_id::text || '/postulaciones/' || gen_random_uuid()::text
                        || '.' || split_part(a.ruta_subida, '.', 2));
    update public.matricula_subidas_autorizadas
       set estado = 'validando', validando_desde = now(), ruta_final = v_final,
           intentos_reconciliacion = intentos_reconciliacion + 1
     where id = a.id;
    autorizacion_id := a.id;  ticket_hash := a.ticket_hash;  origen := a.origen;
    ruta_subida := a.ruta_subida;  ruta_final := v_final;
    mime_esperado := a.mime_esperado;  tamano_declarado := a.tamano_declarado;
    existe_subida := exists (select 1 from storage.objects o
                              where o.bucket_id = 'matriculas' and o.name = a.ruta_subida);
    existe_final  := exists (select 1 from storage.objects o
                              where o.bucket_id = 'matriculas' and o.name = v_final);
    vencida := a.expira_en <= now();
    return next;
  end loop;
end $$;

-- 12e. Auditoría de integridad (cron): documentos cuya identidad en Storage cambió o desapareció
-- Auditoría de identidad (barata). Solo puede EMPEORAR el estado: nunca pasa 'alterado'
-- o 'faltante' a 'ok'. integridad_verificada_en significa "identidad sin cambios", no
-- "contenido verificado"; eso lo registra contenido_verificado_en.
create or replace function public.auditar_integridad_documentos(p_max integer)
returns table (documento_id uuid, archivo_path text, resultado text)
language plpgsql volatile security invoker set search_path = '' as $$
#variable_conflict use_column
declare d record; o record;
begin
  for d in
    select x.id, x.archivo_path, x.objeto_id, x.objeto_version, x.etag, x.tamano_bytes
      from public.matricula_documentos x
     where x.origen <> 'legado' and x.integridad = 'ok'
     order by x.integridad_verificada_en nulls first
     limit greatest(least(coalesce(p_max, 200), 1000), 1)
     for update skip locked
  loop
    select ob.id, ob.version, ob.metadata->>'eTag' as etag, (ob.metadata->>'size')::bigint as size
      into o from storage.objects ob
     where ob.bucket_id = 'matriculas' and ob.name = d.archivo_path;
    documento_id := d.id;  archivo_path := d.archivo_path;
    if not found then
      update public.matricula_documentos set integridad = 'faltante', integridad_verificada_en = now() where id = d.id;
      resultado := 'faltante';
    elsif o.id is distinct from d.objeto_id or o.version is distinct from d.objeto_version
       or o.etag is distinct from d.etag or o.size is distinct from d.tamano_bytes then
      update public.matricula_documentos set integridad = 'alterado', integridad_verificada_en = now() where id = d.id;
      resultado := 'alterado';
    else
      update public.matricula_documentos set integridad_verificada_en = now() where id = d.id;
      resultado := 'identidad_ok';
    end if;
    return next;
  end loop;
end $$;

-- v7: verificación de contenido. El servidor lee la identidad antes y después de descargar
-- y calcula el SHA-256. Solo si TODO coincide con lo registrado se actualiza la fecha;
-- cualquier diferencia marca 'alterado'. Nunca cambia sha256 ni la identidad registrada.
create or replace function public.registrar_verificacion_contenido(
  p_documento_id uuid, p_sha256 text,
  p_id_antes uuid, p_version_antes text, p_etag_antes text,
  p_id_despues uuid, p_version_despues text, p_etag_despues text)
returns text
language plpgsql volatile security invoker set search_path = '' as $$
declare d record;
begin
  select x.* into d from public.matricula_documentos x
   where x.id = p_documento_id and x.origen <> 'legado'
   for update;
  if not found then return 'sin_documento'; end if;
  if d.integridad <> 'ok' then return d.integridad; end if;          -- nunca "repara"
  if p_sha256 is distinct from d.sha256
     or p_id_antes is distinct from d.objeto_id or p_id_despues is distinct from d.objeto_id
     or p_version_antes is distinct from d.objeto_version or p_version_despues is distinct from d.objeto_version
     or p_etag_antes is distinct from d.etag or p_etag_despues is distinct from d.etag then
    update public.matricula_documentos
       set integridad = 'alterado', integridad_verificada_en = now() where id = d.id;
    return 'alterado';
  end if;
  update public.matricula_documentos
     set contenido_verificado_en = now(), integridad_verificada_en = now() where id = d.id;
  return 'ok';
end $$;

-- 12f. Identidad actual de un objeto (para verificar antes de firmar una descarga)
create or replace function public.identidad_objeto_matricula(p_ruta text)
returns table (objeto_id uuid, objeto_version text, etag text, tamano bigint)
language sql stable security invoker set search_path = '' as $$
  select o.id, o.version, o.metadata->>'eTag', (o.metadata->>'size')::bigint
    from storage.objects o
   where o.bucket_id = 'matriculas' and o.name = p_ruta
$$;

-- 13. Privilegios de ejecución ----------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.normalizar_rut(text)',
    'public.fecha_iso_valida(text, date, date)',
    'public.consultar_estado_postulacion(text, text, text)',
    'public.consumir_limite(text, integer, interval)',
    'public.devolver_limite(text, interval)',
    'public.seguimiento_publico(text, text, text, text, text)',
    'public.crear_postulacion_publica(text, text, text, jsonb, jsonb)',
    'public.emitir_subida_secretaria(uuid, uuid, text, text, text, text, bigint, text, boolean)',
    'public.reservar_subidas_postulacion(text, text)',
    'public.reservar_subidas_secretaria(text, uuid)',
    'public.registrar_documento_postulacion(uuid, text, text, text, bigint, uuid, text, text)',
    'public.anular_subida_postulacion(uuid, text, text, text, boolean)',
    'public.liberar_subida_postulacion(uuid, text, text)',
    'public.registrar_verificacion_contenido(uuid, text, uuid, text, text, uuid, text, text)',
    'public.bucket_matriculas_privado()',
    'public.iniciar_cron(text, uuid, interval)',
    'public.terminar_cron(text, uuid, jsonb)',
    'public.storage_colegio_id(text)',
    'public.reconciliar_reservas(integer)',
    'public.auditar_integridad_documentos(integer)',
    'public.identidad_objeto_matricula(text)',
    'public.encolar_borrado(text, uuid, text)',
    'public.tomar_borrados(integer)',
    'public.confirmar_borrados(text[], text)',
    'public.programar_limpieza_autorizaciones(integer)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function public.clasificar_documento_matricula() from public, anon, authenticated;
revoke all on function public.proteger_documento_matricula() from public, anon, authenticated;

commit;
