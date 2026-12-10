-- scripts/respaldo/pruebas_post_despliegue.sql — pruebas por perfil después de publicar Matrícula.
--
--   psql "$DB_URL" -X -v colegio='Colegio Porvenir' -f scripts/respaldo/pruebas_post_despliegue.sql
--
-- Toma un usuario real de cada rol desde user_roles (no inventa UUID) y la ficha pendiente más
-- reciente del colegio. Cada prueba corre en su propia transacción que TERMINA EN ROLLBACK: aunque
-- una prueba resultara al revés de lo esperado, no queda ningún cambio. Las líneas «ERROR» de las
-- pruebas negativas son el resultado esperado. No se detiene ante errores, a propósito.
\set ON_ERROR_STOP off
\pset pager off
\pset footer off
\pset tuples_only on

select id as colegio_id from public.colegios where nombre = :'colegio' \gset
\if :{?colegio_id}
\else
  \echo 'No existe el colegio indicado: revisar -v colegio=...'
  \quit
\endif
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'admin' order by user_id limit 1), '') as u_admin \gset
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'direccion' order by user_id limit 1), '') as u_direccion \gset
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'utp' order by user_id limit 1), '') as u_utp \gset
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'editor' order by user_id limit 1), '') as u_editor \gset
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'docente' order by user_id limit 1), '') as u_docente \gset
select coalesce((select user_id::text from public.user_roles where colegio_id = :'colegio_id' and role = 'viewer' order by user_id limit 1), '') as u_viewer \gset
select coalesce((select id::text from public.matriculas where colegio_id = :'colegio_id'
          and estado in ('solicitada', 'en_revision', 'observada', 'verificada') order by created_at desc limit 1), '') as ficha \gset
select coalesce((select coalesce(curso_asignado_id, curso_postula_id)::text from public.matriculas where id::text = :'ficha'), '') as curso \gset
\echo 'Ficha pendiente usada en las pruebas:' :ficha

\echo '== 1. Objetos publicados (esperado: t t t t t)'
select count(*) filter (where proname = 'verificar_matricula') = 1,
       count(*) filter (where proname = 'mis_permisos_matricula') = 1,
       count(*) filter (where proname = 'corregir_matricula_oficializada') = 1,
       exists (select 1 from pg_trigger where tgname = 'trg_proteger_matricula'),
       not exists (select 1 from pg_trigger where tgname = 'trg_ventana_mantenimiento')
  from pg_proc where pronamespace = 'public'::regnamespace;

\echo '== 2. Permisos por perfil'
\echo '   esperado: admin y direccion aprobar/delegar/verificar = true; utp y editor solo verificar; docente y viewer todo false'
\echo '   un rol sin usuarios en el colegio aparece como «sin usuarios»'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_admin', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_admin', true) is null as _ \gset
select 'admin', case when :'u_admin' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_direccion', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_direccion', true) is null as _ \gset
select 'direccion', case when :'u_direccion' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_utp', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_utp', true) is null as _ \gset
select 'utp', case when :'u_utp' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_editor', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_editor', true) is null as _ \gset
select 'editor', case when :'u_editor' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_docente', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_docente', true) is null as _ \gset
select 'docente', case when :'u_docente' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_viewer', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_viewer', true) is null as _ \gset
select 'viewer', case when :'u_viewer' = '' then 'sin usuarios' else public.mis_permisos_matricula(:'colegio_id')::text end;
rollback;

\echo '== 3. Negativas: cada una debe terminar en ERROR (no autorizado / protegida) o sin filas; todo con ROLLBACK'
\echo '-- 3a docente intenta oficializar'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_docente', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_docente', true) is null as _ \gset
select public.aprobar_matricula(:'ficha', :'curso', null);
rollback;
\echo '-- 3b docente intenta verificar y guardar'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_docente', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_docente', true) is null as _ \gset
select public.verificar_matricula(:'ficha', :'curso', true);
rollback;
\echo '-- 3c docente intenta aprobar con UPDATE directo'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_docente', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_docente', true) is null as _ \gset
update public.matriculas set estado = 'aprobada', numero_matricula = 99999 where id = :'ficha';
rollback;
\echo '-- 3d editor intenta oficializar'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_editor', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_editor', true) is null as _ \gset
select public.aprobar_matricula(:'ficha', :'curso', null);
rollback;
\echo '-- 3e utp intenta oficializar'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_utp', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_utp', true) is null as _ \gset
select public.aprobar_matricula(:'ficha', :'curso', null);
rollback;
\echo '-- 3f utp intenta autorizar a otro usuario'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_utp', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_utp', true) is null as _ \gset
select public.otorgar_aprobador_matricula(:'colegio_id', :'u_editor', 'prueba');
rollback;
\echo '-- 3g viewer intenta editar la ficha'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_viewer', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_viewer', true) is null as _ \gset
update public.matriculas set observaciones_internas = 'x' where id = :'ficha' returning 'MODIFICÓ (no esperado)';
rollback;
\echo '-- 3h docente intenta corregir una matrícula oficializada'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_docente', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_docente', true) is null as _ \gset
select public.corregir_matricula_oficializada((select id from public.matriculas where colegio_id = :'colegio_id' and estado = 'aprobada' limit 1), '{"estudiante_nombres": "X"}', 'motivo de prueba');
rollback;
\echo '-- 3i anon intenta insertar una ficha aprobada'
begin; set local role anon;
insert into public.matriculas (colegio_id, estado, numero_matricula) values (:'colegio_id', 'aprobada', 99999);
rollback;
\echo '-- 3j anon intenta consultar seguimiento por RUN'
begin; set local role anon;
select public.consultar_seguimiento_matricula('x', '1-9');
rollback;

\echo '== 4. Positivas sin guardar (ROLLBACK)'
\echo '-- 4a UTP verifica la ficha pendiente sin registrar (esperado: JSON; con RUN inválidos, ok=false)'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_utp', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_utp', true) is null as _ \gset
select public.verificar_matricula(:'ficha', :'curso', false);
rollback;
\echo '-- 4b admin lista autorizaciones (esperado: lista, posiblemente vacía)'
begin; set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'u_admin', 'role', 'authenticated')::text, true) is null as _,
       set_config('request.jwt.claim.sub', :'u_admin', true) is null as _ \gset
select public.listar_aprobadores_matricula(:'colegio_id');
rollback;
