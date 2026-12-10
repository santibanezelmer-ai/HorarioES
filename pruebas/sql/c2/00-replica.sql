-- roles ya existen en el clúster
create extension if not exists pgcrypto;
create schema auth; grant usage on schema auth to anon, authenticated;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on all functions in schema auth to anon, authenticated;
create schema storage; create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security; grant all on storage.objects to authenticated;
create schema private; revoke all on schema private from public;
create type public.app_role as enum ('admin','editor','viewer','utp','docente','superadmin','direccion','inspectoria');
create table public.colegios (id uuid primary key, nombre text);
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid not null, colegio_id uuid, role public.app_role not null);
create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid not null, colegio_id uuid, display_name text);
create table public.alumnos (id uuid primary key, colegio_id uuid not null, nombres text, apoderado text);
create table public.matriculas (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, estado text not null, apoderado_titular_email text, apoderado_suplente_email text, alumno_id uuid);
create table public.matricula_documentos (id uuid primary key default gen_random_uuid(), matricula_id uuid not null, nombre_archivo text);
create table public.documento_accesos (id bigint generated always as identity primary key, documento_id uuid, colegio_id uuid not null, user_id uuid);
create table public.invitaciones (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, email text not null, role public.app_role not null, accepted_at timestamptz);
create table public.intranet_publicaciones (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, activo boolean default true, destinatarios text[] default '{}', titulo text);
create table public.intranet_documentos (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, visible_para text[] default '{todos}', titulo text);
create table public.intranet_lecturas (id uuid primary key default gen_random_uuid(), publicacion_id uuid, user_id uuid);
create function public.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from user_roles where user_id=_user_id and colegio_id=_colegio_id) $$;
create function public.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from user_roles where user_id=_user_id and colegio_id=_colegio_id and role::text <> 'viewer') $$;
create function public.user_colegio_id(_user_id uuid) returns uuid language sql stable security definer set search_path=public as $$ select colegio_id from profiles where user_id=_user_id $$;
create function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from user_roles where user_id=_user_id and role='superadmin') $$;
create function public.has_role(_user_id uuid, _colegio_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from user_roles where user_id=_user_id and colegio_id=_colegio_id and role=_role) $$;
-- función 4b ya existente en private
create function private.puede_ver_atrasos(_c uuid) returns boolean language sql stable security definer set search_path='' as $$ select public.has_any_role(auth.uid(), _c) $$;
grant execute on function private.puede_ver_atrasos(uuid) to authenticated;

create table public.asignaturas (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text);
create table public.bloques (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text);
create table public.cursos (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text);
create table public.docente_blocks (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, dia int);
create table public.docentes (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text, user_id uuid, ficha jsonb);
create table public.espacios (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text);
create table public.objetivos_aprendizaje (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, codigo text);
create table public.periodos_matricula (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, nombre text);
create table public.pie_plan (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, dia int);
create table public.reemplazantes (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, docente_id uuid);
create table public.schedule_slots (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, dia int);
create table public.unidades_curriculares (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, titulo text);
create table public.libro_clases (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, contenido text);
create table public.planificaciones (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, objetivo text);
create table public.change_log (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, descripcion text, user_id uuid);
create table public.calificaciones (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
create table public.asistencias (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
create table public.anotaciones (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
create table public.atrasos (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
create table public.retiros (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
create table public.eventos_bloque (id uuid primary key default gen_random_uuid(), colegio_id uuid not null, alumno_id uuid, valor text);
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.documento_accesos from authenticated;
alter table public.asignaturas enable row level security;
alter table public.bloques enable row level security;
alter table public.cursos enable row level security;
alter table public.docente_blocks enable row level security;
alter table public.docentes enable row level security;
alter table public.espacios enable row level security;
alter table public.objetivos_aprendizaje enable row level security;
alter table public.periodos_matricula enable row level security;
alter table public.pie_plan enable row level security;
alter table public.reemplazantes enable row level security;
alter table public.schedule_slots enable row level security;
alter table public.unidades_curriculares enable row level security;
alter table public.libro_clases enable row level security;
alter table public.planificaciones enable row level security;
alter table public.change_log enable row level security;
alter table public.calificaciones enable row level security;
alter table public.asistencias enable row level security;
alter table public.anotaciones enable row level security;
alter table public.atrasos enable row level security;
alter table public.retiros enable row level security;
alter table public.eventos_bloque enable row level security;
alter table public.alumnos enable row level security;
alter table public.matriculas enable row level security;
alter table public.matricula_documentos enable row level security;
alter table public.documento_accesos enable row level security;
alter table public.invitaciones enable row level security;
alter table public.intranet_publicaciones enable row level security;
alter table public.intranet_documentos enable row level security;
alter table public.intranet_lecturas enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.colegios enable row level security;
create policy "Miembros leen asignaturas" on public.asignaturas for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan asignaturas" on public.asignaturas for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen bloques" on public.bloques for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan bloques" on public.bloques for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen cursos" on public.cursos for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Miembros leen docente_blocks" on public.docente_blocks for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan docente_blocks" on public.docente_blocks for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen docentes" on public.docentes for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Miembros leen espacios" on public.espacios for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan espacios" on public.espacios for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen objetivos_aprendizaje" on public.objetivos_aprendizaje for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan objetivos_aprendizaje" on public.objetivos_aprendizaje for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen periodos_matricula" on public.periodos_matricula for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan periodos_matricula" on public.periodos_matricula for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen pie_plan" on public.pie_plan for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan pie_plan" on public.pie_plan for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen reemplazantes" on public.reemplazantes for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Miembros leen schedule_slots" on public.schedule_slots for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Miembros leen unidades_curriculares" on public.unidades_curriculares for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan unidades_curriculares" on public.unidades_curriculares for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen libro_clases" on public.libro_clases for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan libro_clases" on public.libro_clases for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen planificaciones" on public.planificaciones for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan planificaciones" on public.planificaciones for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen change_log" on public.change_log for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan change_log" on public.change_log for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen alumnos" on public.alumnos for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Miembros leen asistencias" on public.asistencias for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan asistencias" on public.asistencias for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen anotaciones" on public.anotaciones for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan anotaciones" on public.anotaciones for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen eventos_bloque" on public.eventos_bloque for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan eventos_bloque" on public.eventos_bloque for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen intranet_documentos" on public.intranet_documentos for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan intranet_documentos" on public.intranet_documentos for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen intranet_publicaciones" on public.intranet_publicaciones for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan intranet_publicaciones" on public.intranet_publicaciones for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Miembros leen invitaciones" on public.invitaciones for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Editores gestionan invitaciones" on public.invitaciones for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "Colegio lee calificaciones" on public.calificaciones for select to authenticated using (colegio_id = public.user_colegio_id(auth.uid()) or public.is_superadmin(auth.uid()));
create policy "Editores gestionan calificaciones" on public.calificaciones for all to authenticated using (public.can_edit(auth.uid(), colegio_id)) with check (public.can_edit(auth.uid(), colegio_id));
create policy "4b lee atrasos" on public.atrasos for select to authenticated using (private.puede_ver_atrasos(colegio_id));
create policy "4b gestiona atrasos" on public.atrasos for insert to authenticated with check (public.can_edit(auth.uid(), colegio_id));
create policy "4b lee retiros" on public.retiros for select to authenticated using (private.puede_ver_atrasos(colegio_id));
create policy "4b gestiona retiros" on public.retiros for insert to authenticated with check (public.can_edit(auth.uid(), colegio_id));
create policy "Direccion lee accesos de su colegio" on public.documento_accesos for select to authenticated using (public.has_role(auth.uid(), colegio_id, 'admin') or public.has_role(auth.uid(), colegio_id, 'direccion'));
create policy "Staff lee matriculas" on public.matriculas for select to authenticated using (public.has_any_role(auth.uid(), colegio_id));
create policy "Apoderado actualiza su matricula" on public.matriculas for update to authenticated using (lower(apoderado_titular_email) = (select lower(email) from auth.users where id = auth.uid()));
create policy "Staff gestiona matriculas" on public.matriculas for all to authenticated using (public.can_edit(auth.uid(), colegio_id) or public.is_superadmin(auth.uid()));
create policy "Staff lee docs" on public.matricula_documentos for select to authenticated using (exists (select 1 from public.matriculas m where m.id = matricula_id and public.has_any_role(auth.uid(), m.colegio_id)));
create policy "Propio perfil" on public.profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Colegio lee perfiles" on public.profiles for select to authenticated using (colegio_id = public.user_colegio_id(auth.uid()));
create policy "Propios roles" on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_superadmin(auth.uid()));
create policy "Admin gestiona roles" on public.user_roles for all to authenticated using (public.has_role(auth.uid(), colegio_id, 'admin'));
create policy "Miembros leen colegio" on public.colegios for select to authenticated using (public.has_any_role(auth.uid(), id) or public.is_superadmin(auth.uid()));
create policy "Admin edita colegio" on public.colegios for update to authenticated using (public.has_role(auth.uid(), id, 'admin'));
create policy "Lecturas propias" on public.intranet_lecturas for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Superadmin storage" on storage.objects for select to authenticated using (public.is_superadmin(auth.uid()));
revoke execute on function public.user_colegio_id(uuid), public.is_superadmin(uuid), public.has_role(uuid,uuid,public.app_role) from public;
insert into public.colegios values ('c0000000-0000-0000-0000-00000000000a','A'),('c0000000-0000-0000-0000-00000000000b','B');
insert into auth.users values ('a0000000-0000-0000-0000-000000000001','maria@x.cl'),('a0000000-0000-0000-0000-000000000002','admin@x.cl'),('a0000000-0000-0000-0000-000000000003','docente@x.cl'),('a0000000-0000-0000-0000-000000000004','vstaff@x.cl'),('a0000000-0000-0000-0000-000000000005','super@x.cl'),('a0000000-0000-0000-0000-000000000006','editor@x.cl');
insert into public.user_roles(user_id,colegio_id,role) values ('a0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','viewer'),('a0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','admin'),('a0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','docente'),('a0000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-00000000000a','viewer'),('a0000000-0000-0000-0000-000000000005',null,'superadmin'),('a0000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-00000000000a','editor');
insert into public.invitaciones(colegio_id,email,role,accepted_at) values ('c0000000-0000-0000-0000-00000000000a','vstaff@x.cl','viewer',now()),('c0000000-0000-0000-0000-00000000000a','otro@x.cl','docente',null);
insert into public.profiles(user_id,colegio_id) select id, 'c0000000-0000-0000-0000-00000000000a' from auth.users;
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','b1',null);
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','b2','Mamá: MARIA@x.cl');
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','b3',null);
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-00000000000a','b4','otra@x.cl');
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-00000000000b','b5',null);
insert into public.matriculas(id,colegio_id,estado,apoderado_titular_email,alumno_id) values ('d0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','aprobada',' Maria@x.cl','b0000000-0000-0000-0000-000000000001'),('d0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','solicitada','maria@x.cl',null),('d0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','aprobada','otra@x.cl','b0000000-0000-0000-0000-000000000004');
insert into public.matricula_documentos(matricula_id,nombre_archivo) select id,'doc' from public.matriculas;
insert into public.calificaciones(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.asistencias(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.anotaciones(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.atrasos(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.retiros(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.eventos_bloque(colegio_id,alumno_id,valor) select colegio_id,id,'x' from public.alumnos;
insert into public.asignaturas(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.bloques(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.cursos(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.docente_blocks(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.docentes(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.espacios(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.objetivos_aprendizaje(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.periodos_matricula(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.pie_plan(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.reemplazantes(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.schedule_slots(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.unidades_curriculares(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.libro_clases(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.planificaciones(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.change_log(colegio_id) values ('c0000000-0000-0000-0000-00000000000a'),('c0000000-0000-0000-0000-00000000000b');
insert into public.documento_accesos(colegio_id) values ('c0000000-0000-0000-0000-00000000000a');
insert into public.intranet_publicaciones(colegio_id,destinatarios,titulo) values ('c0000000-0000-0000-0000-00000000000a','{apoderados}','p1'),('c0000000-0000-0000-0000-00000000000a','{docentes}','p2'),('c0000000-0000-0000-0000-00000000000a','{todos}','p3');
insert into public.intranet_documentos(colegio_id,visible_para,titulo) values ('c0000000-0000-0000-0000-00000000000a','{todos}','d1'),('c0000000-0000-0000-0000-00000000000a','{docentes}','d2');
-- cuentas mixtas
insert into auth.users values ('a0000000-0000-0000-0000-000000000007','mixta1@x.cl'),('a0000000-0000-0000-0000-000000000008','mixta2@x.cl');
insert into public.user_roles(user_id,colegio_id,role) values
 ('a0000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-00000000000a','docente'),
 ('a0000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-00000000000b','viewer'),
 ('a0000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-00000000000a','editor'),
 ('a0000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-00000000000b','viewer');
insert into public.profiles(user_id,colegio_id) values ('a0000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-00000000000a'),('a0000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-00000000000a');
-- mixta1 es apoderada de un alumno en B (familia en B)
insert into public.alumnos values ('b0000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-00000000000b','hijoB','mixta1@x.cl');
-- estado real de producción: can_edit sin EXECUTE para authenticated; authenticated con USAGE en private
revoke execute on function public.can_edit(uuid,uuid) from public;
grant usage on schema private to authenticated;
-- función existente SECURITY INVOKER que usa private por nombre (no debe romperse)
create function public.f_invoker_usa_private(_c uuid) returns boolean language sql stable security invoker as $$ select private.puede_ver_atrasos(_c) $$;
grant execute on function public.f_invoker_usa_private(uuid) to authenticated;
-- ── mock4: estado de producción descrito en la validación posterior ──
-- Lectura por pertenencia vía private (patrón 4b), has_any_role sin EXECUTE para authenticated
create function private.es_miembro(_c uuid) returns boolean language sql stable security definer set search_path='' as $$ select public.has_any_role(auth.uid(), _c) $$;
grant execute on function private.es_miembro(uuid) to authenticated;
do $m$
declare r record; q text;
begin
  set local search_path = pg_catalog;
  for r in select distinct p.polname, c.relname, p.polqual, p.polrelid from pg_policy p join pg_class c on c.oid=p.polrelid
           join pg_depend d on d.classid='pg_policy'::regclass and d.objid=p.oid and d.refobjid='public.has_any_role(uuid,uuid)'::regprocedure
           where c.relnamespace='public'::regnamespace loop
    q := regexp_replace(pg_get_expr(r.polqual, r.polrelid), 'public\.has_any_role\(auth\.uid\(\), ', 'private.es_miembro(', 'g');
    execute format('alter policy %I on public.%I using (%s)', r.polname, r.relname, q);
  end loop;
end $m$;
revoke execute on function public.has_any_role(uuid,uuid) from public;
create policy anotaciones_insert_member on public.anotaciones for insert to authenticated with check (public.has_any_role(auth.uid(), colegio_id));
-- Realtime: tabla de Supabase con dueño propio y dos políticas que usan is_superadmin
do $r$ begin if not exists (select 1 from pg_roles where rolname='supabase_realtime_admin') then create role supabase_realtime_admin nologin; end if; end $r$;
create schema realtime authorization supabase_realtime_admin; grant usage on schema realtime to authenticated;
create table realtime.messages (id bigserial primary key, topic text not null, extension text not null default 'broadcast', payload jsonb);
alter table realtime.messages enable row level security;
grant select, insert on realtime.messages to authenticated; grant usage on sequence realtime.messages_id_seq to authenticated;
create policy "Tenant-scoped realtime read" on realtime.messages for select to authenticated
  using (public.is_superadmin(auth.uid()) or private.es_miembro(nullif(split_part(topic, ':', 1), '')::uuid));
create policy "Tenant-scoped realtime write" on realtime.messages for insert to authenticated
  with check (public.is_superadmin(auth.uid()) or private.es_miembro(nullif(split_part(topic, ':', 1), '')::uuid));
alter table realtime.messages owner to supabase_realtime_admin;
insert into realtime.messages(topic) values ('c0000000-0000-0000-0000-00000000000a:general');
-- ══ mock5: modelo real de anotaciones/docentes/horario (C2) ══
alter table public.alumnos add column curso_id uuid, add column retirado_en date;
alter table public.anotaciones add column curso_id uuid, add column registrado_por uuid, add column fecha date default current_date;
alter table public.cursos add column prof_jefe_id uuid;
alter table public.schedule_slots add column curso_id uuid, add column docente_id uuid, add column asistente_id uuid;
alter table public.reemplazantes add column titular_id uuid, add column fecha_inicio date not null default current_date, add column fecha_fin date not null default current_date;
-- definiciones de producción
create or replace function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.user_roles where user_id=_user_id and role='superadmin' and colegio_id is null) $$;
create or replace function public.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select public.is_superadmin(_user_id) or exists(select 1 from public.user_roles where user_id=_user_id and colegio_id=_colegio_id and role in ('admin','editor','utp')) $$;
create or replace function public.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $$ select public.is_superadmin(_user_id) or exists(select 1 from public.user_roles where user_id=_user_id and colegio_id=_colegio_id) $$;
-- políticas de anotaciones de producción, en su forma previa a 01/04
drop policy "Miembros leen anotaciones" on public.anotaciones;
drop policy "Editores gestionan anotaciones" on public.anotaciones;
drop policy anotaciones_insert_member on public.anotaciones;
create policy anotaciones_select_own_colegio on public.anotaciones for select to authenticated
  using ((colegio_id = public.user_colegio_id(auth.uid())) or public.is_superadmin(auth.uid()));
create policy anotaciones_insert_member on public.anotaciones for insert to authenticated
  with check ((colegio_id = public.user_colegio_id(auth.uid())) and public.has_any_role(auth.uid(), colegio_id));
create policy anotaciones_update_priv on public.anotaciones for update to authenticated
  using ((colegio_id = public.user_colegio_id(auth.uid())) and ((registrado_por = auth.uid()) or public.can_edit(auth.uid(), colegio_id)))
  with check (colegio_id = public.user_colegio_id(auth.uid()));
create policy anotaciones_delete_priv on public.anotaciones for delete to authenticated
  using ((colegio_id = public.user_colegio_id(auth.uid())) and public.can_edit(auth.uid(), colegio_id));
-- ══ mock6: lectura real de producción para docentes (members_select_*) y reemplazos ══
alter table public.schedule_slots add column asignatura_id uuid;
alter table public.reemplazantes add column asignaturas jsonb not null default '{}'::jsonb;  -- producción: jsonb NOT NULL DEFAULT '{}'::jsonb
-- private.*: cuerpos EXACTOS de producción (mismo md5 de prosrc), search_path=public, EXECUTE solo authenticated
-- ===== mock7: funciones private.* exactas de producción =====
create or replace function private.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = 'superadmin'
      AND colegio_id IS NULL
  )
$f$;
revoke all on function private.is_superadmin(uuid) from public; grant execute on function private.is_superadmin(uuid) to authenticated;
create or replace function private.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT private.is_superadmin(_user_id) OR EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND colegio_id = _colegio_id
      AND role IN ('admin','editor','utp')
  )
$f$;
revoke all on function private.can_edit(uuid,uuid) from public; grant execute on function private.can_edit(uuid,uuid) to authenticated;
create or replace function private.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT private.is_superadmin(_user_id) OR EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND colegio_id = _colegio_id
  )
$f$;
revoke all on function private.has_any_role(uuid,uuid) from public; grant execute on function private.has_any_role(uuid,uuid) to authenticated;
create or replace function private.is_docente_only(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND colegio_id = _colegio_id
      AND role = 'docente'
  ) AND NOT (
    private.is_superadmin(_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = _user_id
        AND colegio_id = _colegio_id
        AND role IN ('admin','utp','editor','viewer')
    )
  )
$f$;
revoke all on function private.is_docente_only(uuid,uuid) from public; grant execute on function private.is_docente_only(uuid,uuid) to authenticated;
create or replace function private.my_docente_id(_user_id uuid, _colegio_id uuid) returns uuid language sql stable security definer set search_path=public as $f$
  SELECT id
  FROM public.docentes
  WHERE colegio_id = _colegio_id
    AND user_id = _user_id
  LIMIT 1
$f$;
revoke all on function private.my_docente_id(uuid,uuid) from public; grant execute on function private.my_docente_id(uuid,uuid) to authenticated;
create or replace function private.user_colegio_id(_user_id uuid) returns uuid language sql stable security definer set search_path=public as $f$
  SELECT colegio_id
  FROM public.profiles
  WHERE user_id = _user_id
  LIMIT 1
$f$;
revoke all on function private.user_colegio_id(uuid) from public; grant execute on function private.user_colegio_id(uuid) to authenticated;
-- lectura: políticas exactas de producción (members_select_*)
drop policy "Miembros leen alumnos" on public.alumnos;
drop policy "Miembros leen cursos" on public.cursos;
drop policy "Miembros leen schedule_slots" on public.schedule_slots;
drop policy "Miembros leen docentes" on public.docentes;
drop policy "Miembros leen reemplazantes" on public.reemplazantes;
create policy members_select_alumnos on public.alumnos for select to authenticated using (private.has_any_role(auth.uid(), colegio_id) AND ((NOT private.is_docente_only(auth.uid(), colegio_id)) OR (EXISTS ( SELECT 1
   FROM cursos c
  WHERE ((c.id = alumnos.curso_id) AND (c.colegio_id = alumnos.colegio_id) AND ((c.prof_jefe_id = private.my_docente_id(auth.uid(), c.colegio_id)) OR (EXISTS ( SELECT 1
           FROM schedule_slots s
          WHERE ((s.curso_id = c.id) AND (s.colegio_id = c.colegio_id) AND ((s.docente_id = private.my_docente_id(auth.uid(), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(auth.uid(), s.colegio_id))))))))))));
create policy members_select_cursos on public.cursos for select to authenticated using (private.has_any_role(auth.uid(), colegio_id) AND ((NOT private.is_docente_only(auth.uid(), colegio_id)) OR (prof_jefe_id = private.my_docente_id(auth.uid(), colegio_id)) OR (EXISTS ( SELECT 1
   FROM schedule_slots s
  WHERE ((s.curso_id = cursos.id) AND (s.colegio_id = cursos.colegio_id) AND ((s.docente_id = private.my_docente_id(auth.uid(), s.colegio_id)) OR (s.asistente_id = private.my_docente_id(auth.uid(), s.colegio_id))))))));
create policy members_select_docentes on public.docentes for select to authenticated using (private.has_any_role(auth.uid(), colegio_id) AND ((NOT private.is_docente_only(auth.uid(), colegio_id)) OR (id = private.my_docente_id(auth.uid(), colegio_id))));
create policy members_select_reemplazantes on public.reemplazantes for select to authenticated using (private.has_any_role(auth.uid(), colegio_id));
create policy members_select_schedule_slots on public.schedule_slots for select to authenticated using (private.has_any_role(auth.uid(), colegio_id) AND ((NOT private.is_docente_only(auth.uid(), colegio_id)) OR (docente_id = private.my_docente_id(auth.uid(), colegio_id)) OR (asistente_id = private.my_docente_id(auth.uid(), colegio_id))));

-- ===== mock7: políticas de escritura reales (editors_*), por comando; ninguna concede SELECT =====
create policy editors_delete_alumnos on public.alumnos for delete to authenticated using ((private.can_edit(auth.uid(), colegio_id) OR ((colegio_id = private.user_colegio_id(auth.uid())) AND (EXISTS ( SELECT 1 FROM cursos c WHERE ((c.id = alumnos.curso_id) AND (c.colegio_id = alumnos.colegio_id) AND (c.prof_jefe_id = private.my_docente_id(auth.uid(), c.colegio_id))))))));
create policy editors_insert_alumnos on public.alumnos for insert to authenticated with check ((private.can_edit(auth.uid(), colegio_id) OR ((colegio_id = private.user_colegio_id(auth.uid())) AND (EXISTS ( SELECT 1 FROM cursos c WHERE ((c.id = alumnos.curso_id) AND (c.colegio_id = alumnos.colegio_id) AND (c.prof_jefe_id = private.my_docente_id(auth.uid(), c.colegio_id))))))));
create policy editors_update_alumnos on public.alumnos for update to authenticated using ((private.can_edit(auth.uid(), colegio_id) OR ((colegio_id = private.user_colegio_id(auth.uid())) AND (EXISTS ( SELECT 1 FROM cursos c WHERE ((c.id = alumnos.curso_id) AND (c.colegio_id = alumnos.colegio_id) AND (c.prof_jefe_id = private.my_docente_id(auth.uid(), c.colegio_id)))))))) with check ((private.can_edit(auth.uid(), colegio_id) OR ((colegio_id = private.user_colegio_id(auth.uid())) AND (EXISTS ( SELECT 1 FROM cursos c WHERE ((c.id = alumnos.curso_id) AND (c.colegio_id = alumnos.colegio_id) AND (c.prof_jefe_id = private.my_docente_id(auth.uid(), c.colegio_id))))))));
create policy editors_delete_cursos on public.cursos for delete to authenticated using (private.can_edit(auth.uid(), colegio_id));
create policy editors_insert_cursos on public.cursos for insert to authenticated with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_update_cursos on public.cursos for update to authenticated using (private.can_edit(auth.uid(), colegio_id)) with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_delete_docentes on public.docentes for delete to authenticated using (private.can_edit(auth.uid(), colegio_id));
create policy editors_insert_docentes on public.docentes for insert to authenticated with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_update_docentes on public.docentes for update to authenticated using (private.can_edit(auth.uid(), colegio_id)) with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_delete_reemplazantes on public.reemplazantes for delete to authenticated using (private.can_edit(auth.uid(), colegio_id));
create policy editors_insert_reemplazantes on public.reemplazantes for insert to authenticated with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_update_reemplazantes on public.reemplazantes for update to authenticated using (private.can_edit(auth.uid(), colegio_id)) with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_delete_schedule_slots on public.schedule_slots for delete to authenticated using (private.can_edit(auth.uid(), colegio_id));
create policy editors_insert_schedule_slots on public.schedule_slots for insert to authenticated with check (private.can_edit(auth.uid(), colegio_id));
create policy editors_update_schedule_slots on public.schedule_slots for update to authenticated using (private.can_edit(auth.uid(), colegio_id)) with check (private.can_edit(auth.uid(), colegio_id));

-- ===== mock7: cuerpos EXACTOS de public.* (producción) =====
create or replace function public.can_edit(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT public.is_superadmin(_user_id) OR EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND colegio_id = _colegio_id
      AND role IN ('admin','editor','utp')
  )
$f$;
create or replace function public.has_any_role(_user_id uuid, _colegio_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT public.is_superadmin(_user_id) OR EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND colegio_id = _colegio_id
  )
$f$;
create or replace function public.is_superadmin(_user_id uuid) returns boolean language sql stable security definer set search_path=public as $f$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = 'superadmin' AND colegio_id IS NULL
  )
$f$;
create or replace function public.user_colegio_id(_user_id uuid) returns uuid language sql stable security definer set search_path=public as $f$
  SELECT colegio_id FROM public.profiles WHERE user_id = _user_id LIMIT 1
$f$;
