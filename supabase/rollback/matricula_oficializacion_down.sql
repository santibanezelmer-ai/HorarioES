-- supabase/rollback/matricula_oficializacion_down.sql
-- Revierte 20261211120100_matricula_oficializacion.sql.
--
-- Qué restaura:
--   - aprobar_matricula vuelve al envoltorio de 20261201120050 (admin, direccion, utp o superadmin;
--     llama a aprobar_matricula_nucleo, que nunca se modificó).
--   - La política de inserción «Public can insert matriculas» original.
--   - Las fichas en estado «verificada» vuelven a «en_revision».
-- Qué NO deshace, a propósito:
--   - No borra datos: las columnas verificacion, verificado_por y verificado_en se conservan
--     (la aplicación anterior las ignora); datos_ficha pertenece a 20261210120000 y su copia desde
--     observaciones_apoderado se conserva (es el mismo contenido que ya estaba ahí); la tabla
--     matricula_aprobadores se renombra a matricula_aprobadores_rollback, no se elimina.
--   - No devuelve EXECUTE de consultar_seguimiento_matricula a anon/authenticated: esa concesión
--     exponía datos personales con solo el RUN (mismo criterio que aprobar_matricula_down.sql).
--   - El valor «verificada» queda en el enum (no se puede quitar sin reconstruir el tipo).
--   - Las matrículas oficializadas con la versión nueva siguen oficializadas (son registros válidos).
begin;
do $$
begin
  if coalesce(obj_description(to_regprocedure('public.aprobar_matricula(uuid, uuid, uuid)')::oid, 'pg_proc'), '')
       not like 'Oficialización de matrícula%' then
    raise exception 'aprobar_matricula no es la versión de 20261211120100: la migración no está aplicada o ya se revirtió';
  end if;
  if to_regprocedure('public.aprobar_matricula_nucleo(uuid, uuid, uuid)') is null then
    raise exception 'Falta aprobar_matricula_nucleo: no se puede restaurar el envoltorio anterior';
  end if;
  if to_regclass('public.matricula_aprobadores_rollback') is not null then
    raise exception 'Ya existe matricula_aprobadores_rollback: revisar antes de revertir otra vez';
  end if;
end $$;

-- Protección y políticas
drop trigger if exists trg_proteger_matricula on public.matriculas;
drop policy if exists matriculas_insert_personal on public.matriculas;
drop policy if exists "Public can insert matriculas" on public.matriculas;
create policy "Public can insert matriculas" on public.matriculas
  for insert to authenticated, anon
  with check ((colegio_id is not null) and (periodo_id is not null)
              and (estudiante_nombres is not null) and (estudiante_apellidos is not null));

-- Estado «verificada» → «en_revision» (como superusuario: el trigger de protección ya no existe)
update public.matriculas set estado = 'en_revision', updated_at = now() where estado = 'verificada';

-- Funciones nuevas
drop function if exists public.verificar_matricula(uuid, uuid, boolean);
drop function if exists public.mis_permisos_matricula(uuid);
drop function if exists public.otorgar_aprobador_matricula(uuid, uuid, text);
drop function if exists public.revocar_aprobador_matricula(uuid, uuid);
drop function if exists public.listar_aprobadores_matricula(uuid);
drop index if exists public.uq_matriculas_numero_periodo;

-- Autorizaciones: se conservan como respaldo
drop policy if exists matricula_aprobadores_lectura on public.matricula_aprobadores;
alter table public.matricula_aprobadores rename to matricula_aprobadores_rollback;
alter index if exists public.uq_matricula_aprobadores_vigente rename to uq_matricula_aprobadores_rollback_vigente;
revoke all on public.matricula_aprobadores_rollback from anon, authenticated;

drop schema if exists matricula_priv cascade;
drop function if exists public.unaccent_simple(text);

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
