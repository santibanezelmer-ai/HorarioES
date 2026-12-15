-- supabase/migrations/20261215160000_activar_rls_completo.sql
-- Activación integral e idempotente de Row Level Security (RLS) en HorarioES.
--
-- Principios de seguridad y rendimiento aplicados:
--   1. Activa RLS (ENABLE ROW LEVEL SECURITY) en TODAS las tablas del esquema `public`
--      y verifica que `storage.objects` también mantenga RLS activo.
--   2. Respeta intactas las políticas RLS más estrictas ya aplicadas en producción
--      (ej. C2 en `anotaciones`, M1a/M1b/M1c y asignación docente en `matriculas` /
--      `matricula_documentos` / `matricula_docentes_asignados`): solo crea políticas
--      base en tablas que aún no tengan políticas definidas, evitando dejar tablas
--      bloqueadas (deny-all) o relajar reglas existentes.
--   3. Todas las políticas envuelven `auth.uid()` como `(select auth.uid())` para cumplir
--      con el asesor de rendimiento `auth_rls_initplan` de Supabase (evaluación InitPlan).
--   4. Aislamiento estricto multi-colegio por `colegio_id` y separación de roles:
--      - `anon`: sin acceso a datos privados; únicamente lectura de `cursos` y
--        `periodos_matricula` activos para el portal público `/c/$slug/matricula`.
--      - `viewer` (apoderados): accede solo a su propio perfil/roles, colegio, intranet
--        pública del colegio y lecturas propias; sus datos de pupilos se consultan
--        exclusivamente vía funciones de servidor Zero-Trust (`apoderados.server.ts`).
--      - Personal (`admin`, `direccion`, `utp`, `inspectoria`, `editor`, `docente`):
--        acceso restringido exclusivamente a su `colegio_id`.
--      - `superadmin`: acceso global de plataforma.
--      - Tablas internas solo servidor (`service_role`): RLS activo + revocación total
--        a `anon` y `authenticated`.
--   5. Comprobación final atómica: si queda alguna tabla en `public` sin RLS activo,
--      se revierte la transacción completa.

begin;

-- ============================================================================
-- 1. Funciones auxiliares de autorización (SECURITY DEFINER, search_path fijo)
-- ============================================================================

create or replace function public.is_colegio_staff(_user_id uuid, _colegio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    _user_id is not null
    and (
      exists (
        select 1
          from public.user_roles ur
         where ur.user_id = _user_id
           and ur.role = 'superadmin'::public.app_role
           and ur.colegio_id is null
      )
      or (
        _colegio_id is not null
        and exists (
          select 1
            from public.user_roles ur
           where ur.user_id = _user_id
             and ur.colegio_id = _colegio_id
             and ur.role in (
               'admin'::public.app_role,
               'direccion'::public.app_role,
               'utp'::public.app_role,
               'inspectoria'::public.app_role,
               'editor'::public.app_role,
               'docente'::public.app_role
             )
        )
      )
    );
$$;

create or replace function public.is_colegio_manager(_user_id uuid, _colegio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    _user_id is not null
    and (
      exists (
        select 1
          from public.user_roles ur
         where ur.user_id = _user_id
           and ur.role = 'superadmin'::public.app_role
           and ur.colegio_id is null
      )
      or (
        _colegio_id is not null
        and exists (
          select 1
            from public.user_roles ur
           where ur.user_id = _user_id
             and ur.colegio_id = _colegio_id
             and ur.role in (
               'admin'::public.app_role,
               'direccion'::public.app_role,
               'utp'::public.app_role,
               'inspectoria'::public.app_role,
               'editor'::public.app_role
             )
        )
      )
    );
$$;

create or replace function public.is_colegio_admin(_user_id uuid, _colegio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    _user_id is not null
    and (
      exists (
        select 1
          from public.user_roles ur
         where ur.user_id = _user_id
           and ur.role = 'superadmin'::public.app_role
           and ur.colegio_id is null
      )
      or (
        _colegio_id is not null
        and exists (
          select 1
            from public.user_roles ur
           where ur.user_id = _user_id
             and ur.colegio_id = _colegio_id
             and ur.role in (
               'admin'::public.app_role,
               'direccion'::public.app_role
             )
        )
      )
    );
$$;

create or replace function public.is_colegio_member(_user_id uuid, _colegio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    _user_id is not null
    and (
      exists (
        select 1
          from public.user_roles ur
         where ur.user_id = _user_id
           and ur.role = 'superadmin'::public.app_role
           and ur.colegio_id is null
      )
      or (
        _colegio_id is not null
        and exists (
          select 1
            from public.user_roles ur
           where ur.user_id = _user_id
             and ur.colegio_id = _colegio_id
        )
      )
    );
$$;

revoke all on function public.is_colegio_staff(uuid, uuid) from public;
revoke all on function public.is_colegio_manager(uuid, uuid) from public;
revoke all on function public.is_colegio_admin(uuid, uuid) from public;
revoke all on function public.is_colegio_member(uuid, uuid) from public;
grant execute on function public.is_colegio_staff(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_colegio_manager(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_colegio_admin(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_colegio_member(uuid, uuid) to authenticated, service_role;

-- ============================================================================
-- 2. Activar RLS en TODAS las tablas del esquema `public`
-- ============================================================================

do $$
declare
  r record;
begin
  for r in
    select c.relname as tablename
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
  loop
    execute format('alter table public.%I enable row level security', r.tablename);
    raise notice 'RLS activado en public.%', r.tablename;
  end loop;
end $$;

-- ============================================================================
-- 3. Tablas internas exclusivas de `service_role` (sin acceso anon/authenticated)
-- ============================================================================

do $$
declare
  t text;
  tablas_internas text[] := array[
    'matricula_subidas_autorizadas',
    'matricula_storage_borrados',
    'limite_contadores',
    'cron_ejecuciones',
    'documento_accesos',
    'portal_matricula_control',
    'matricula_documentos_url_legada',
    'invitaciones_enlace',
    'invitaciones_enlace_usos',
    'solicitudes_docente',
    'correos_envios'
  ];
begin
  foreach t in array tablas_internas loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on table public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- ============================================================================
-- 4. Políticas RLS base para tablas sin políticas previas (NO destructivo)
-- ============================================================================

do $$
declare
  t text;
  tiene_politicas boolean;
  tablas_staff_crud text[] := array[
    'alumnos',
    'asistencias',
    'atrasos',
    'retiros',
    'anotaciones',
    'eventos_bloque',
    'calificaciones',
    'libro_clases',
    'unidades_curriculares',
    'objetivos_aprendizaje',
    'planificaciones',
    'pie_plan',
    'docente_blocks'
  ];
  tablas_gestion_crud text[] := array[
    'asignaturas',
    'bloques',
    'espacios',
    'docentes',
    'reemplazantes',
    'schedule_slots'
  ];
begin
  -- 4.1 public.colegios
  if to_regclass('public.colegios') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'colegios'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_colegios_select_member" on public.colegios
        for select to authenticated
        using (
          owner_id = (select auth.uid())
          or public.is_colegio_member((select auth.uid()), id)
        );

      create policy "rls_colegios_update_admin" on public.colegios
        for update to authenticated
        using (
          owner_id = (select auth.uid())
          or public.is_colegio_admin((select auth.uid()), id)
        )
        with check (
          owner_id = (select auth.uid())
          or public.is_colegio_admin((select auth.uid()), id)
        );

      create policy "rls_colegios_insert_superadmin" on public.colegios
        for insert to authenticated
        with check (public.is_superadmin((select auth.uid())));

      create policy "rls_colegios_delete_superadmin" on public.colegios
        for delete to authenticated
        using (public.is_superadmin((select auth.uid())));
    end if;
  end if;

  -- 4.2 public.profiles
  if to_regclass('public.profiles') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_profiles_select_self_or_staff" on public.profiles
        for select to authenticated
        using (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
          or (colegio_id is not null and public.is_colegio_staff((select auth.uid()), colegio_id))
        );

      create policy "rls_profiles_insert_self" on public.profiles
        for insert to authenticated
        with check (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
        );

      create policy "rls_profiles_update_self_or_admin" on public.profiles
        for update to authenticated
        using (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
          or (colegio_id is not null and public.is_colegio_admin((select auth.uid()), colegio_id))
        )
        with check (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
          or (colegio_id is not null and public.is_colegio_admin((select auth.uid()), colegio_id))
        );
    end if;
  end if;

  -- 4.3 public.user_roles
  if to_regclass('public.user_roles') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'user_roles'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_user_roles_select_self_or_staff" on public.user_roles
        for select to authenticated
        using (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
          or (colegio_id is not null and public.is_colegio_staff((select auth.uid()), colegio_id))
        );

      create policy "rls_user_roles_insert_admin" on public.user_roles
        for insert to authenticated
        with check (
          public.is_superadmin((select auth.uid()))
          or (
            colegio_id is not null
            and role <> 'superadmin'::public.app_role
            and public.is_colegio_admin((select auth.uid()), colegio_id)
          )
        );

      create policy "rls_user_roles_update_admin" on public.user_roles
        for update to authenticated
        using (
          public.is_superadmin((select auth.uid()))
          or (
            colegio_id is not null
            and role <> 'superadmin'::public.app_role
            and public.is_colegio_admin((select auth.uid()), colegio_id)
          )
        )
        with check (
          public.is_superadmin((select auth.uid()))
          or (
            colegio_id is not null
            and role <> 'superadmin'::public.app_role
            and public.is_colegio_admin((select auth.uid()), colegio_id)
          )
        );

      create policy "rls_user_roles_delete_admin" on public.user_roles
        for delete to authenticated
        using (
          public.is_superadmin((select auth.uid()))
          or (
            colegio_id is not null
            and role <> 'superadmin'::public.app_role
            and public.is_colegio_admin((select auth.uid()), colegio_id)
          )
        );
    end if;
  end if;

  -- 4.4 public.invitaciones
  if to_regclass('public.invitaciones') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'invitaciones'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_invitaciones_select_admin" on public.invitaciones
        for select to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id));

      create policy "rls_invitaciones_insert_admin" on public.invitaciones
        for insert to authenticated
        with check (
          public.is_colegio_admin((select auth.uid()), colegio_id)
          and (role <> 'superadmin'::public.app_role or public.is_superadmin((select auth.uid())))
        );

      create policy "rls_invitaciones_update_admin" on public.invitaciones
        for update to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id))
        with check (public.is_colegio_admin((select auth.uid()), colegio_id));

      create policy "rls_invitaciones_delete_admin" on public.invitaciones
        for delete to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id));
    end if;
  end if;

  -- 4.5 public.change_log (auditoría: solo lectura administrativa e inserción autenticada)
  if to_regclass('public.change_log') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'change_log'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_change_log_select_admin" on public.change_log
        for select to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id));

      create policy "rls_change_log_insert_staff" on public.change_log
        for insert to authenticated
        with check (
          user_id = (select auth.uid())
          and public.is_colegio_staff((select auth.uid()), colegio_id)
        );
    end if;
  end if;

  -- 4.6 public.cursos (lectura pública acotada para el portal de matrícula + gestión autenticada)
  if to_regclass('public.cursos') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'cursos'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_cursos_select_public_active_school" on public.cursos
        for select to anon
        using (
          exists (
            select 1 from public.colegios c
             where c.id = cursos.colegio_id
               and c.activo = true
          )
        );

      create policy "rls_cursos_select_member" on public.cursos
        for select to authenticated
        using (public.is_colegio_member((select auth.uid()), colegio_id));

      create policy "rls_cursos_write_manager" on public.cursos
        for all to authenticated
        using (public.is_colegio_manager((select auth.uid()), colegio_id))
        with check (public.is_colegio_manager((select auth.uid()), colegio_id));
    end if;
  end if;

  -- 4.7 public.periodos_matricula (lectura pública de períodos activos + gestión administrativa)
  if to_regclass('public.periodos_matricula') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'periodos_matricula'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_periodos_select_public_active" on public.periodos_matricula
        for select to anon
        using (
          activo = true
          and exists (
            select 1 from public.colegios c
             where c.id = periodos_matricula.colegio_id
               and c.activo = true
          )
        );

      create policy "rls_periodos_select_member" on public.periodos_matricula
        for select to authenticated
        using (public.is_colegio_member((select auth.uid()), colegio_id));

      create policy "rls_periodos_write_admin" on public.periodos_matricula
        for all to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id))
        with check (public.is_colegio_admin((select auth.uid()), colegio_id));
    end if;
  end if;

  -- 4.8 public.matriculas (sin acceso anon; personal del colegio gestiona, admin elimina)
  if to_regclass('public.matriculas') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'matriculas'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_matriculas_select_staff" on public.matriculas
        for select to authenticated
        using (public.is_colegio_staff((select auth.uid()), colegio_id));

      create policy "rls_matriculas_insert_staff" on public.matriculas
        for insert to authenticated
        with check (public.is_colegio_staff((select auth.uid()), colegio_id));

      create policy "rls_matriculas_update_staff" on public.matriculas
        for update to authenticated
        using (public.is_colegio_staff((select auth.uid()), colegio_id))
        with check (public.is_colegio_staff((select auth.uid()), colegio_id));

      create policy "rls_matriculas_delete_admin" on public.matriculas
        for delete to authenticated
        using (public.is_colegio_admin((select auth.uid()), colegio_id));
    end if;
  end if;

  -- 4.9 public.matricula_documentos (sin INSERT directo; lectura/actualización por personal del colegio)
  if to_regclass('public.matricula_documentos') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'matricula_documentos'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_matricula_documentos_select_staff" on public.matricula_documentos
        for select to authenticated
        using (
          exists (
            select 1
              from public.matriculas m
             where m.id = matricula_documentos.matricula_id
               and public.is_colegio_staff((select auth.uid()), m.colegio_id)
          )
        );

      create policy "rls_matricula_documentos_update_staff" on public.matricula_documentos
        for update to authenticated
        using (
          exists (
            select 1
              from public.matriculas m
             where m.id = matricula_documentos.matricula_id
               and public.is_colegio_staff((select auth.uid()), m.colegio_id)
          )
        )
        with check (
          exists (
            select 1
              from public.matriculas m
             where m.id = matricula_documentos.matricula_id
               and public.is_colegio_staff((select auth.uid()), m.colegio_id)
          )
        );
    end if;
  end if;

  -- 4.10 Intranet (publicaciones y documentos visibles a miembros del colegio; lecturas por usuario)
  if to_regclass('public.intranet_publicaciones') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'intranet_publicaciones'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_intranet_pub_select_member" on public.intranet_publicaciones
        for select to authenticated
        using (public.is_colegio_member((select auth.uid()), colegio_id));

      create policy "rls_intranet_pub_write_manager" on public.intranet_publicaciones
        for all to authenticated
        using (public.is_colegio_manager((select auth.uid()), colegio_id))
        with check (public.is_colegio_manager((select auth.uid()), colegio_id));
    end if;
  end if;

  if to_regclass('public.intranet_documentos') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'intranet_documentos'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_intranet_doc_select_member" on public.intranet_documentos
        for select to authenticated
        using (public.is_colegio_member((select auth.uid()), colegio_id));

      create policy "rls_intranet_doc_write_manager" on public.intranet_documentos
        for all to authenticated
        using (public.is_colegio_manager((select auth.uid()), colegio_id))
        with check (public.is_colegio_manager((select auth.uid()), colegio_id));
    end if;
  end if;

  if to_regclass('public.intranet_lecturas') is not null then
    select exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'intranet_lecturas'
    ) into tiene_politicas;

    if not tiene_politicas then
      create policy "rls_intranet_lecturas_own" on public.intranet_lecturas
        for all to authenticated
        using (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
        )
        with check (
          user_id = (select auth.uid())
          or public.is_superadmin((select auth.uid()))
        );
    end if;
  end if;

  -- 4.11 Tablas académicas y de aula con `colegio_id` (lectura y escritura para personal del colegio)
  foreach t in array tablas_staff_crud loop
    if to_regclass(format('public.%I', t)) is not null then
      select exists (
        select 1 from pg_policies where schemaname = 'public' and tablename = t
      ) into tiene_politicas;

      if not tiene_politicas then
        execute format(
          'create policy %I on public.%I for select to authenticated using (public.is_colegio_staff((select auth.uid()), colegio_id))',
          'rls_' || t || '_select_staff',
          t
        );
        execute format(
          'create policy %I on public.%I for insert to authenticated with check (public.is_colegio_staff((select auth.uid()), colegio_id))',
          'rls_' || t || '_insert_staff',
          t
        );
        execute format(
          'create policy %I on public.%I for update to authenticated using (public.is_colegio_staff((select auth.uid()), colegio_id)) with check (public.is_colegio_staff((select auth.uid()), colegio_id))',
          'rls_' || t || '_update_staff',
          t
        );
        execute format(
          'create policy %I on public.%I for delete to authenticated using (public.is_colegio_manager((select auth.uid()), colegio_id))',
          'rls_' || t || '_delete_manager',
          t
        );
      end if;
    end if;
  end loop;

  -- 4.12 Tablas estructurales con `colegio_id` (lectura para personal, escritura para gestión)
  foreach t in array tablas_gestion_crud loop
    if to_regclass(format('public.%I', t)) is not null then
      select exists (
        select 1 from pg_policies where schemaname = 'public' and tablename = t
      ) into tiene_politicas;

      if not tiene_politicas then
        execute format(
          'create policy %I on public.%I for select to authenticated using (public.is_colegio_staff((select auth.uid()), colegio_id))',
          'rls_' || t || '_select_staff',
          t
        );
        execute format(
          'create policy %I on public.%I for insert to authenticated with check (public.is_colegio_manager((select auth.uid()), colegio_id))',
          'rls_' || t || '_insert_manager',
          t
        );
        execute format(
          'create policy %I on public.%I for update to authenticated using (public.is_colegio_manager((select auth.uid()), colegio_id)) with check (public.is_colegio_manager((select auth.uid()), colegio_id))',
          'rls_' || t || '_update_manager',
          t
        );
        execute format(
          'create policy %I on public.%I for delete to authenticated using (public.is_colegio_manager((select auth.uid()), colegio_id))',
          'rls_' || t || '_delete_manager',
          t
        );
      end if;
    end if;
  end loop;
end $$;

-- ============================================================================
-- 5. Verificación final atómica (0 tablas en `public` sin RLS)
-- ============================================================================

do $$
declare
  v_sin_rls text;
begin
  select string_agg(c.relname, ', ' order by c.relname)
    into v_sin_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relrowsecurity;

  if v_sin_rls is not null then
    raise exception 'Quedan tablas en public sin RLS activo: %', v_sin_rls;
  end if;

  if to_regclass('storage.objects') is not null then
    if not (select c.relrowsecurity from pg_class c where c.oid = 'storage.objects'::regclass) then
      raise exception 'storage.objects no tiene RLS activo';
    end if;
  end if;
end $$;

commit;

-- Consulta rápida de diagnóstico (ejecutar después si se desea auditar el estado):
-- select c.relname as tabla, c.relrowsecurity as rls_activo,
--        count(p.policyname) as politicas
--   from pg_class c
--   join pg_namespace n on n.oid = c.relnamespace
--   left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
--  where n.nspname = 'public' and c.relkind in ('r', 'p')
--  group by c.relname, c.relrowsecurity
--  order by c.relname;
