-- supabase/migrations/20261201120050_aprobar_matricula_autorizada.sql   (Matrícula pública segura · corrección)
--
-- Problema: public.aprobar_matricula(uuid, uuid, uuid) es SECURITY DEFINER, ejecutable por anon,
-- authenticated y service_role, y no valida quién aprueba, que el curso sea del colegio de la
-- matrícula ni el estado de la matrícula. p_revisor_id lo decide el cliente.
--
-- Solución sin reescribir la lógica de negocio (cuyo cuerpo no está en el repositorio):
--   1) La función original se renombra a public.aprobar_matricula_nucleo y queda sin EXECUTE para
--      ningún rol de la API (solo su propietario puede invocarla).
--   2) Se crea public.aprobar_matricula(uuid, uuid, uuid) con la MISMA firma y nombres de
--      parámetros, que valida y después llama al núcleo. El frontend actual
--      (matricula.tsx:148, matricula.tsx:240, matricula.$id.tsx:238) no cambia.
--
-- Reglas del envoltorio:
--   - anon: sin EXECUTE.
--   - authenticated: el usuario debe tener rol admin, direccion o utp en el colegio de la
--     matrícula, o ser superadmin (user_roles.role = 'superadmin' con colegio_id nulo). El revisor es SIEMPRE auth.uid(); si p_revisor_id viene y es
--     distinto, se rechaza (no se puede falsificar).
--   - service_role: se permite, pero exige p_revisor_id con rol válido en ese colegio.
--   - La matrícula debe existir y estar en solicitada, en_revision u observada (con bloqueo de fila).
--   - El curso debe existir y pertenecer al colegio de la matrícula.
--
-- Idempotente: si el núcleo ya existe, solo vuelve a crear el envoltorio y los permisos.
begin;

-- 0. Comprobaciones previas: si algo no coincide con lo esperado, no se aplica nada.
do $$
declare
  v_orig   regprocedure := to_regprocedure('public.aprobar_matricula(uuid, uuid, uuid)');
  v_nucleo regprocedure := to_regprocedure('public.aprobar_matricula_nucleo(uuid, uuid, uuid)');
  v_res    text;
  v_ref    text;
begin
  if v_orig is null and v_nucleo is null then
    raise exception 'aprobar_matricula(uuid, uuid, uuid) no existe: revisar antes de continuar';
  end if;

  -- Estado inesperado: existen las dos y la actual no es el envoltorio de esta migración.
  if v_nucleo is not null and v_orig is not null
     and coalesce(obj_description(v_orig::oid, 'pg_proc'), '') not like 'Aprobación de matrícula con validación%' then
    raise exception 'Existen aprobar_matricula y aprobar_matricula_nucleo, y la primera no es el envoltorio: revisar';
  end if;

  if v_nucleo is null then
    select pg_get_function_result(v_orig) into v_res;
    if v_res not in ('json', 'jsonb') then
      raise exception 'aprobar_matricula devuelve % (se esperaba json o jsonb): revisar', v_res;
    end if;
    -- Ninguna otra función debe invocarla por nombre: al renombrar dejaría de encontrarla.
    select string_agg(n.nspname || '.' || p.proname, ', ') into v_ref
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.oid <> v_orig
       and p.prosrc ilike '%aprobar_matricula%'
       and n.nspname not in ('pg_catalog', 'information_schema');
    if v_ref is not null then
      raise exception 'Otras funciones referencian aprobar_matricula (%): revisar antes de renombrar', v_ref;
    end if;
  end if;
end $$;

-- 1. Renombrar la original (solo la primera vez)
do $$
begin
  if to_regprocedure('public.aprobar_matricula_nucleo(uuid, uuid, uuid)') is null then
    alter function public.aprobar_matricula(uuid, uuid, uuid) rename to aprobar_matricula_nucleo;
  end if;
end $$;

revoke all on function public.aprobar_matricula_nucleo(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
comment on function public.aprobar_matricula_nucleo(uuid, uuid, uuid) is
  'Lógica original de aprobación. No invocar directamente: usar public.aprobar_matricula, que valida autorización, colegio, curso y estado.';

-- 2. Envoltorio con validación
drop function if exists public.aprobar_matricula(uuid, uuid, uuid);
create function public.aprobar_matricula(
  p_matricula_id uuid, p_curso_id uuid, p_revisor_id uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_servicio  boolean := coalesce(auth.role(), '') = 'service_role';
  v_colegio   uuid;
  v_estado    text;
  v_revisor   uuid;
  v_resultado jsonb;
begin
  if p_matricula_id is null or p_curso_id is null then
    raise exception 'Faltan datos para aprobar la matrícula' using errcode = '22023';
  end if;

  -- Quién llama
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

  -- Matrícula, con bloqueo para evitar aprobaciones simultáneas
  select m.colegio_id, m.estado::text into v_colegio, v_estado
    from public.matriculas m
   where m.id = p_matricula_id
   for update;
  if v_colegio is null then
    raise exception 'Matrícula no encontrada' using errcode = 'P0002';
  end if;
  if v_estado not in ('solicitada', 'en_revision', 'observada') then
    raise exception 'La matrícula no se puede aprobar en su estado actual (%)', v_estado using errcode = '22023';
  end if;

  -- Rol del revisor en el colegio de la matrícula, o superadmin de plataforma.
  -- Superadmin = fila de user_roles con role 'superadmin' y colegio_id nulo, la misma regla que
  -- aplica la aplicación (src/lib/tenant.server.ts, requireSuperadmin). No se usa
  -- public.is_superadmin: su cuerpo no está en el repositorio y no se puede verificar.
  if not exists (select 1 from public.user_roles r
                  where r.user_id = v_revisor
                    and ((r.colegio_id = v_colegio and r.role::text in ('admin', 'direccion', 'utp'))
                         or (r.colegio_id is null and r.role::text = 'superadmin'))) then
    raise exception 'No autorizado para aprobar matrículas de este colegio' using errcode = '42501';
  end if;

  -- Curso del mismo colegio
  if not exists (select 1 from public.cursos k where k.id = p_curso_id and k.colegio_id = v_colegio) then
    raise exception 'El curso no pertenece al colegio de la matrícula' using errcode = '22023';
  end if;

  v_resultado := to_jsonb(public.aprobar_matricula_nucleo(p_matricula_id, p_curso_id, v_revisor));
  return v_resultado;
end $$;

revoke all on function public.aprobar_matricula(uuid, uuid, uuid) from public, anon;
grant execute on function public.aprobar_matricula(uuid, uuid, uuid) to authenticated, service_role;
comment on function public.aprobar_matricula(uuid, uuid, uuid) is
  'Aprobación de matrícula con validación de rol (admin, direccion, utp o superadmin), colegio, curso y estado. El revisor es siempre el usuario autenticado.';

commit;
