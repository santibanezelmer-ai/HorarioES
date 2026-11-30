-- supabase/migrations/20261201120200_fase1c_cierre_anonimo.sql   (v7 · Matrícula pública segura · M1c)
--
-- Cierre del acceso anónimo directo, una vez que R2 está DESPLEGADO EN PRODUCCIÓN y estable.
-- Requisitos (se comprueban al inicio; si faltan, no se aplica nada):
--   M1a y M1b aplicadas, bucket 'matriculas' privado y funciones SQL de R2 presentes.
--   R2 en producción: con R1 en producción, el formulario y el seguimiento antiguos dejarían de
--   funcionar (insertan como anon y llaman a la RPC antigua). SQL no puede comprobarlo: es un
--   requisito de ejecución manual.
--
-- Qué hace (y nada más):
--   1. Revoca EXECUTE de la RPC antigua public.consultar_seguimiento_matricula (todas sus firmas)
--      a public, anon y authenticated (D2). El seguimiento de R2 usa seguimiento_publico desde el
--      servidor. No borra la función.
--   2. public.matriculas: revoca TODO a anon (tabla y columnas) y elimina las políticas dirigidas
--      SOLO a anon. NO toca a authenticated: secretaría crea matrículas desde /matricula.
--      El envío público de R2 usa crear_postulacion_publica con service_role.
--   3. public.matricula_documentos: revoca TODO a anon y el INSERT de authenticated. Ningún
--      código inserta documentos directamente: secretaría usa emitir/reservar/registrar con
--      service_role (D16). authenticated conserva SELECT (RLS) y UPDATE (estado, observacion).
--   4. Verificación final: si algo no queda como se espera, se deshace toda la transacción.
--
-- No repite M1a ni M1b (sus políticas de Storage y de matricula_documentos ya no existen: aquí
-- solo se COMPRUEBA). No concede ningún permiso. No crea políticas. No modifica datos.
-- Recuperación: B1 (supabase/recuperacion/b1_modo_mantenimiento.sql). No hay rollback que
-- devuelva permisos anónimos, por diseño (D13, AV1).
begin;

-- 0. Requisitos -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.matricula_subidas_autorizadas') is null
     or to_regprocedure('public.registrar_documento_postulacion(uuid, text, text, text, bigint, uuid, text, text)') is null then
    raise exception 'M1a no está aplicada: M1c no se ejecuta';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'normalizar_url_legada_documento') then
    raise exception 'M1b no está aplicada: M1c no se ejecuta';
  end if;
  if coalesce((select b.public from storage.buckets b where b.id = 'matriculas'), true) then
    raise exception 'El bucket matriculas no es privado: M1c no se ejecuta';
  end if;
  if to_regprocedure('public.crear_postulacion_publica(text, text, text, jsonb, jsonb)') is null
     or to_regprocedure('public.seguimiento_publico(text, text, text, text, text)') is null then
    raise exception 'Faltan las funciones SQL que usa R2: M1c no se ejecuta';
  end if;
end $$;

-- 1. RPC antigua de seguimiento (todas las firmas existentes) ----------------------------------
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'consultar_seguimiento_matricula'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    raise notice 'Revocado EXECUTE de %', f;
  end loop;
end $$;

-- 2 y 3. Privilegios de anon y políticas dirigidas solo a anon ---------------------------------
revoke all on public.matriculas from anon;
revoke all on public.matricula_documentos from anon;
revoke insert on public.matricula_documentos from authenticated, public;
revoke insert on public.matriculas from public;   -- pseudo-rol PUBLIC; authenticated conserva su INSERT

do $$
declare r record;
begin
  -- Privilegios por columna de anon (no los quita REVOKE ALL sobre la tabla)
  for r in
    select distinct table_name, privilege_type
      from information_schema.column_privileges
     where grantee = 'anon' and table_schema = 'public'
       and table_name in ('matriculas', 'matricula_documentos')
  loop
    execute format('revoke %s on public.%I from anon', r.privilege_type, r.table_name);
  end loop;
  -- Políticas dirigidas únicamente a anon en estas dos tablas: sin privilegios ya no aplican;
  -- se eliminan para que no queden como puerta si alguien volviera a conceder un privilegio.
  for r in
    select policyname, tablename from pg_policies
     where schemaname = 'public' and tablename in ('matriculas', 'matricula_documentos')
       and roles = array['anon']::name[]
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    raise notice 'Eliminada la política "%" de %', r.policyname, r.tablename;
  end loop;
end $$;

-- 4. Verificación final (si falla, nada de lo anterior se aplica) ----------------------------
do $$
declare v text;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'consultar_seguimiento_matricula'
                and (has_function_privilege('anon', p.oid, 'EXECUTE')
                     or has_function_privilege('authenticated', p.oid, 'EXECUTE'))) then
    raise exception 'consultar_seguimiento_matricula sigue ejecutable por anon o authenticated';
  end if;
  foreach v in array array['public.matriculas', 'public.matricula_documentos'] loop
    if has_any_column_privilege('anon', v, 'SELECT, INSERT, UPDATE, REFERENCES')
       or has_table_privilege('anon', v, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
      raise exception 'anon conserva algún privilegio sobre %', v;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.matricula_documentos', 'INSERT') then
    raise exception 'authenticated conserva INSERT en matricula_documentos';
  end if;
  if exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'matricula_documentos'
                and cmd in ('INSERT', 'ALL')
                and ('anon' = any (roles) or 'public' = any (roles))) then
    raise exception 'Queda una política INSERT/ALL de matricula_documentos para anon o public';
  end if;
  if exists (select 1 from pg_policies
              where schemaname = 'storage' and tablename = 'objects'
                and (coalesce(qual, '') ilike '%matriculas%' or coalesce(with_check, '') ilike '%matriculas%')) then
    raise exception 'Queda una política de storage.objects que aplica a matriculas';
  end if;
  -- Las funciones del circuito siguen siendo solo de service_role (M1a)
  if has_function_privilege('anon', 'public.crear_postulacion_publica(text, text, text, jsonb, jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.seguimiento_publico(text, text, text, text, text)', 'EXECUTE') then
    raise exception 'Una función del circuito público es ejecutable por anon';
  end if;
  -- Informativo: políticas de INSERT en matriculas que siguen vigentes para el personal
  for v in
    select format('%s (%s, roles %s)', policyname, cmd, roles::text) from pg_policies
     where schemaname = 'public' and tablename = 'matriculas' and cmd in ('INSERT', 'ALL')
  loop
    raise notice 'Política de INSERT en matriculas que se conserva (revisar su WITH CHECK): %', v;
  end loop;
end $$;

commit;
