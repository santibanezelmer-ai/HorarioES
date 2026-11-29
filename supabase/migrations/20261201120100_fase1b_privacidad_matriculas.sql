-- supabase/migrations/20261201120100_fase1b_privacidad_matriculas.sql   (v7 · Matrícula pública segura)
--
-- Requisitos: M1a aplicada (se comprueba al inicio). No repite ni modifica M1a.
-- Antes de ejecutar en producción, R1 debe estar desplegado (D10): después de M1b los documentos
-- solo se abren con la descarga firmada de R1 (obtenerUrlDocumentoMatricula).
--
-- Qué hace:
--   1. Bucket 'matriculas' privado, 10 MB, MIME: PDF, JPEG, PNG, WebP, HEIC.
--   2. Elimina las políticas de Storage del bucket (subida anónima y lectura general) y el INSERT
--      anónimo abierto de matricula_documentos. Las subidas autorizadas usan tokens firmados emitidos
--      por el servidor (no necesitan políticas: Storage las ejecuta como superusuario) y las descargas
--      usan URLs firmadas emitidas con service_role. Por eso NO se crea ninguna política nueva.
--   3. Se detiene si queda alguna política de storage.objects que pueda aplicar a 'matriculas'.
--   4. Convierte URLs públicas legadas en archivo_path SOLO si la ruta decodificada corresponde a un
--      objeto existente del bucket, del mismo colegio y de la misma matrícula. Las URLs que no se
--      pueden convertir y las referencias externas se CONSERVAN sin cambios. Cada conversión guarda la
--      URL original en public.matricula_documentos_url_legada.
--   5. Trigger que aplica la misma conversión a las filas nuevas.
begin;

-- 0. Requisitos de M1a ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.matricula_subidas_autorizadas') is null
     or to_regclass('public.documento_accesos') is null
     or to_regprocedure('public.storage_colegio_id(text)') is null
     or to_regprocedure('public.registrar_documento_postulacion(uuid, text, text, text, bigint, uuid, text, text)') is null
     or not exists (select 1 from pg_trigger where tgname = 'proteger_documento_matricula')
     or not exists (select 1 from pg_trigger where tgname = 'clasificar_documento_matricula')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'matricula_documentos'
                       and column_name = 'archivo_path') then
    raise exception 'M1a no está aplicada (o no es la versión con p_origen): M1b no se ejecuta';
  end if;
  if not exists (select 1 from storage.buckets where id = 'matriculas') then
    raise exception 'No existe el bucket matriculas';
  end if;
end $$;

-- 0b. Privilegios de service_role que necesitan los flujos autorizados -----------------------
-- Las funciones de M1a son SECURITY INVOKER: se ejecutan con los privilegios de service_role.
-- M1a no concede tablas a service_role explícitamente: en Supabase los recibe por los privilegios
-- por defecto del esquema public. Si falta alguno, después de M1b la subida de secretaría, la
-- confirmación o la descarga firmada fallarían con el bucket ya privado: M1b se detiene antes.
do $$
declare
  r record;
  v_falta text := '';
begin
  if not has_schema_privilege('service_role', 'storage', 'USAGE') then
    v_falta := v_falta || ' USAGE(storage)';
  end if;
  for r in
    select * from (values
      ('storage.objects', 'SELECT'),
      ('storage.buckets', 'SELECT'),
      ('public.matricula_subidas_autorizadas', 'SELECT,INSERT,UPDATE'),
      ('public.matricula_storage_borrados', 'SELECT,INSERT,UPDATE'),
      ('public.limite_contadores', 'SELECT,INSERT,UPDATE'),
      ('public.cron_ejecuciones', 'SELECT,INSERT,UPDATE'),
      ('public.documento_accesos', 'SELECT,INSERT'),
      ('public.portal_matricula_control', 'SELECT'),
      ('public.matricula_documentos', 'SELECT,INSERT,UPDATE'),
      ('public.matriculas', 'SELECT,INSERT'),
      ('public.user_roles', 'SELECT'),
      ('public.colegios', 'SELECT'),
      ('public.cursos', 'SELECT'),
      ('public.periodos_matricula', 'SELECT')) as t(tabla, privs)
  loop
    if to_regclass(r.tabla) is null then
      v_falta := v_falta || ' ' || r.tabla || '(no existe)';
    else
      for i in 1 .. array_length(string_to_array(r.privs, ','), 1) loop
        if not has_table_privilege('service_role', r.tabla, split_part(r.privs, ',', i)) then
          v_falta := v_falta || ' ' || split_part(r.privs, ',', i) || '(' || r.tabla || ')';
        end if;
      end loop;
    end if;
  end loop;
  if v_falta <> '' then
    raise exception 'service_role no tiene los privilegios que usan los flujos autorizados:%. M1b no se ejecuta.', v_falta;
  end if;
end $$;

-- 1. Bucket privado con límites ---------------------------------------------------------------
update storage.buckets
   set public = false,
       file_size_limit = 10485760,
       allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp','image/heic']
 where id = 'matriculas';

-- 2. Políticas antiguas -------------------------------------------------------------------------
drop policy if exists "Public can upload to matriculas" on storage.objects;     -- INSERT anon sin condiciones
drop policy if exists "Staff can view matriculas files" on storage.objects;     -- SELECT de cualquier autenticado
drop policy if exists "Public can insert matricula_documentos" on public.matricula_documentos;  -- WITH CHECK true
revoke insert on public.matricula_documentos from anon;

-- 3. No debe quedar ninguna política que pueda aplicar a 'matriculas' ----------------------------
do $$
declare r record;
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'storage.objects'::regclass) then
    raise exception 'storage.objects no tiene RLS activado: sin RLS, quitar políticas no protege. Revisar.';
  end if;
  for r in
    select policyname, cmd, roles, coalesce(qual, '') as qual, coalesce(with_check, '') as chk
      from pg_policies where schemaname = 'storage' and tablename = 'objects'
  loop
    if r.qual ilike '%matriculas%' or r.chk ilike '%matriculas%' then
      raise exception 'Queda una política de storage.objects que menciona matriculas: "%" (%). Revisar.', r.policyname, r.cmd;
    end if;
    if r.qual not ilike '%bucket_id%' and r.chk not ilike '%bucket_id%' then
      raise exception 'La política "%" (%) no filtra por bucket_id y aplicaría también a matriculas. Revisar.', r.policyname, r.cmd;
    end if;
  end loop;
  if exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'matricula_documentos'
                and cmd in ('INSERT', 'ALL')
                and ('anon' = any (roles) or 'public' = any (roles))) then
    raise exception 'Queda una política INSERT/ALL de matricula_documentos para anon o public. Revisar.';
  end if;
end $$;

-- 4. Conversión de URLs legadas ---------------------------------------------------------------
-- Decodifica %XX (UTF-8). getPublicUrl de storage-js 2.104.1 aplica encodeURI a la ruta, y las
-- rutas del formulario antiguo contienen espacios (ej. "Certificado de Nacimiento"). Devuelve NULL
-- si la secuencia es inválida.
create or replace function public.decodificar_porcentaje_url(p text)
returns text language plpgsql immutable strict set search_path = '' as $$
declare
  v_bytes bytea := ''::bytea;
  i int := 1;
  n int := length(p);
  c text;
  h text;
begin
  while i <= n loop
    c := substr(p, i, 1);
    if c = '%' then
      h := substr(p, i + 1, 2);
      if h !~ '^[0-9A-Fa-f]{2}$' then return null; end if;
      v_bytes := v_bytes || decode(h, 'hex');
      i := i + 3;
    else
      v_bytes := v_bytes || convert_to(c, 'UTF8');
      i := i + 1;
    end if;
  end loop;
  return convert_from(v_bytes, 'UTF8');
exception when others then
  return null;                                   -- UTF-8 inválido
end $$;
revoke all on function public.decodificar_porcentaje_url(text) from public, anon, authenticated, service_role;

-- Ruta del bucket a la que corresponde una URL legada, o NULL si no se puede convertir con
-- seguridad. Exige: prefijo exacto del bucket público del proyecto (V6), decodificación válida,
-- primer segmento = colegio del documento, segundo segmento = matrícula del documento, objeto
-- existente en storage.objects y ruta no usada por otro documento.
create or replace function public.ruta_legada_valida(
  p_url text, p_colegio uuid, p_matricula uuid, p_documento uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_pref constant text := 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/';
  v_resto text;
  v_ruta  text;
begin
  if p_url is null or p_colegio is null or p_matricula is null then return null; end if;
  if left(p_url, length(v_pref)) <> v_pref then return null; end if;   -- externa u otro bucket
  v_resto := split_part(split_part(substr(p_url, length(v_pref) + 1), '?', 1), '#', 1);
  v_ruta  := public.decodificar_porcentaje_url(v_resto);
  if v_ruta is null or v_ruta = '' then return null; end if;
  if public.storage_colegio_id(v_ruta) is distinct from p_colegio then return null; end if;
  if split_part(v_ruta, '/', 2) <> p_matricula::text then return null; end if;
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'matriculas' and o.name = v_ruta) then
    return null;
  end if;
  if exists (select 1 from public.matricula_documentos d
              where d.archivo_path = v_ruta and d.id is distinct from p_documento) then
    return null;
  end if;
  return v_ruta;
end $$;
revoke all on function public.ruta_legada_valida(text, uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Registro de conversiones (permite revisar y, si hiciera falta, reconstruir la URL original)
-- Sin clave foránea a propósito: el trigger BEFORE INSERT registra la conversión antes de que
-- exista la fila del documento. Si el INSERT falla, este registro se deshace con la transacción.
create table if not exists public.matricula_documentos_url_legada (
  documento_id         uuid primary key,
  archivo_url_original text not null,
  archivo_path         text not null,
  convertido_en        timestamptz not null default now()
);
alter table public.matricula_documentos_url_legada enable row level security;
revoke all on public.matricula_documentos_url_legada from anon, authenticated;

-- 4a. Filas existentes. El trigger de inmutabilidad se desactiva SOLO dentro de esta transacción.
alter table public.matricula_documentos disable trigger proteger_documento_matricula;

with candidatas as (
  select d.id, d.archivo_url,
         public.ruta_legada_valida(d.archivo_url, d.colegio_id, d.matricula_id, d.id) as ruta
    from public.matricula_documentos d
   where d.origen = 'legado' and d.archivo_path is null and d.archivo_url is not null
), convertibles as (
  select * from candidatas where ruta is not null
), registro as (
  insert into public.matricula_documentos_url_legada (documento_id, archivo_url_original, archivo_path)
  select id, archivo_url, ruta from convertibles
  on conflict (documento_id) do nothing
  returning documento_id
)
update public.matricula_documentos d
   set archivo_path = c.ruta, archivo_url = null
  from convertibles c
 where d.id = c.id;

alter table public.matricula_documentos enable trigger proteger_documento_matricula;

-- 4b. Filas nuevas: misma conversión. Se ejecuta después de clasificar_documento_matricula
-- (orden alfabético), que completa colegio_id. Si no se puede convertir, la fila se guarda tal cual.
create or replace function public.normalizar_url_legada_documento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ruta text;
begin
  if new.origen = 'legado' and new.archivo_path is null and new.archivo_url is not null then
    v_ruta := public.ruta_legada_valida(new.archivo_url, new.colegio_id, new.matricula_id, new.id);
    if v_ruta is not null then
      insert into public.matricula_documentos_url_legada (documento_id, archivo_url_original, archivo_path)
      values (new.id, new.archivo_url, v_ruta)
      on conflict (documento_id) do nothing;
      new.archivo_path := v_ruta;
      new.archivo_url  := null;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.normalizar_url_legada_documento() from public, anon, authenticated, service_role;
drop trigger if exists normalizar_url_legada_documento on public.matricula_documentos;
create trigger normalizar_url_legada_documento before insert on public.matricula_documentos
  for each row execute function public.normalizar_url_legada_documento();

commit;
