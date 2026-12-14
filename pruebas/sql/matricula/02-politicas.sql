-- Políticas RLS de producción sobre las tablas de la réplica, copiadas del catálogo (pg_policies)
-- con su texto exacto. Se aplican después de la cadena de migraciones del repositorio y ANTES de
-- 20261214174847 (que reemplaza matriculas_gestion_alta y matriculas_gestion_lectura).
-- Fuera de alcance (no se replican): políticas c2_* (anotaciones del docente y reemplazos, ya
-- probadas en pruebas/sql/c2) y las de alumnos/cursos que dependen de schedule_slots/docentes.

-- matriculas -------------------------------------------------------------------------------
create policy "Staff can view all matriculas" on public.matriculas for select to authenticated
  using ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) or c1_rls.c1_is_superadmin(auth.uid()));
create policy "Staff can update matriculas" on public.matriculas for update to authenticated
  using ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) or c1_rls.c1_is_superadmin(auth.uid()))
  with check ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) or c1_rls.c1_is_superadmin(auth.uid()));
create policy c1_familia_lectura on public.matriculas as restrictive for select to authenticated
  using ((not coalesce((colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar() as c1_colegios_viewer_familiar)::uuid[])), false))
         or (id = any ((select c1_rls.c1_mis_matriculas() as c1_mis_matriculas)::uuid[])));
create policy c1_viewer_sin_alta on public.matriculas as restrictive for insert to authenticated
  with check (not coalesce((colegio_id = any ((select c1_rls.c1_colegios_solo_viewer() as c1_colegios_solo_viewer)::uuid[])), false));
create policy c1_viewer_sin_modificacion on public.matriculas as restrictive for update to authenticated
  using (not coalesce((colegio_id = any ((select c1_rls.c1_colegios_solo_viewer() as c1_colegios_solo_viewer)::uuid[])), false))
  with check (not coalesce((colegio_id = any ((select c1_rls.c1_colegios_solo_viewer() as c1_colegios_solo_viewer)::uuid[])), false));
create policy c1_viewer_sin_borrado on public.matriculas as restrictive for delete to authenticated
  using (not coalesce((colegio_id = any ((select c1_rls.c1_colegios_solo_viewer() as c1_colegios_solo_viewer)::uuid[])), false));
-- Versión anterior a 20261214174847 de alta y lectura (esa migración las reemplaza).
create policy matriculas_gestion_alta on public.matriculas as restrictive for insert to authenticated
  with check (matricula_priv.puede_verificar(colegio_id));
create policy matriculas_gestion_lectura on public.matriculas as restrictive for select to authenticated
  using (matricula_priv.puede_verificar(colegio_id) or (id = any ((select c1_rls.c1_mis_matriculas() as c1_mis_matriculas)::uuid[])));
create policy matriculas_gestion_modificacion on public.matriculas as restrictive for update to authenticated
  using (matricula_priv.puede_verificar(colegio_id)) with check (matricula_priv.puede_verificar(colegio_id));
create policy matriculas_gestion_borrado on public.matriculas as restrictive for delete to authenticated
  using (matricula_priv.puede_verificar(colegio_id));

-- anotaciones (políticas «*_own_colegio»: hallazgo G) --------------------------------------
create policy anotaciones_select_own_colegio on public.anotaciones for select to authenticated
  using ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) or c1_rls.c1_is_superadmin(auth.uid()));
create policy anotaciones_insert_member on public.anotaciones for insert to authenticated
  with check ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) and c1_rls.c1_has_any_role(auth.uid(), colegio_id));
create policy anotaciones_update_priv on public.anotaciones for update to authenticated
  using ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) and ((registrado_por = auth.uid()) or c1_rls.c1_can_edit(auth.uid(), colegio_id)))
  with check (colegio_id = c1_rls.c1_user_colegio_id(auth.uid()));
create policy anotaciones_delete_priv on public.anotaciones for delete to authenticated
  using ((colegio_id = c1_rls.c1_user_colegio_id(auth.uid())) and c1_rls.c1_can_edit(auth.uid(), colegio_id));
create policy c1_familia_lectura on public.anotaciones as restrictive for select to authenticated
  using ((not coalesce((colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar() as c1_colegios_viewer_familiar)::uuid[])), false))
         or (alumno_id = any ((select c1_rls.c1_mis_alumnos() as c1_mis_alumnos)::uuid[])));

-- atrasos y retiros --------------------------------------------------------------------------
create policy atrasos_select_own_colegio on public.atrasos for select to authenticated
  using ((colegio_id = private.user_colegio_id(auth.uid())) or private.is_superadmin(auth.uid()));
create policy atrasos_write_priv on public.atrasos for all to authenticated
  using ((colegio_id = private.user_colegio_id(auth.uid())) and private.can_edit(auth.uid(), colegio_id))
  with check ((colegio_id = private.user_colegio_id(auth.uid())) and private.can_edit(auth.uid(), colegio_id));
create policy atrasos_insert_convivencia on public.atrasos for insert to authenticated
  with check ((colegio_id = private.user_colegio_id(auth.uid())) and private.tiene_rol_en(auth.uid(), colegio_id, array['inspectoria'::public.app_role, 'direccion'::public.app_role]));
create policy c1_familia_lectura on public.atrasos as restrictive for select to authenticated
  using ((not coalesce((colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar() as c1_colegios_viewer_familiar)::uuid[])), false))
         or (alumno_id = any ((select c1_rls.c1_mis_alumnos() as c1_mis_alumnos)::uuid[])));
create policy retiros_select_own_colegio on public.retiros for select to authenticated
  using ((colegio_id = private.user_colegio_id(auth.uid())) or private.is_superadmin(auth.uid()));
create policy retiros_write_priv on public.retiros for all to authenticated
  using ((colegio_id = private.user_colegio_id(auth.uid())) and private.can_edit(auth.uid(), colegio_id))
  with check ((colegio_id = private.user_colegio_id(auth.uid())) and private.can_edit(auth.uid(), colegio_id));
create policy c1_familia_lectura on public.retiros as restrictive for select to authenticated
  using ((not coalesce((colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar() as c1_colegios_viewer_familiar)::uuid[])), false))
         or (alumno_id = any ((select c1_rls.c1_mis_alumnos() as c1_mis_alumnos)::uuid[])));

-- perfiles, roles, colegios, alumnos, períodos, historial --------------------------------------
create policy "Users can view their own profile" on public.profiles for select to authenticated using (auth.uid() = user_id);
create policy "Users can update their own profile" on public.profiles for update to authenticated using (auth.uid() = user_id)
  with check ((auth.uid() = user_id) and (not (colegio_id is distinct from (select p.colegio_id from public.profiles p where (p.user_id = auth.uid())))));
create policy "Users see their own roles" on public.user_roles for select to authenticated using (auth.uid() = user_id);
create policy "Admins create non-superadmin roles in their colegio" on public.user_roles for insert to authenticated
  with check ((role <> 'superadmin'::public.app_role) and (private.is_superadmin(auth.uid()) or private.has_role(auth.uid(), colegio_id, 'admin'::public.app_role)));
create policy c1_viewer_sin_alta on public.user_roles as restrictive for insert to authenticated
  with check (not coalesce((colegio_id = any ((select c1_rls.c1_colegios_solo_viewer() as c1_colegios_solo_viewer)::uuid[])), false));
create policy "Public can view active colegios" on public.colegios for select to anon, authenticated using (activo = true);
create policy "Public can view active periodos" on public.periodos_matricula for select to anon, authenticated using (activo = true);
create policy members_select_change_log on public.change_log for select to authenticated using (private.has_any_role(auth.uid(), colegio_id));
-- alumnos: simplificada (producción además limita al docente a sus cursos vía schedule_slots).
create policy members_select_alumnos on public.alumnos for select to authenticated using (private.has_any_role(auth.uid(), colegio_id));
create policy c1_familia_lectura on public.alumnos as restrictive for select to authenticated
  using ((not coalesce((colegio_id = any ((select c1_rls.c1_colegios_viewer_familiar() as c1_colegios_viewer_familiar)::uuid[])), false))
         or (id = any ((select c1_rls.c1_mis_alumnos() as c1_mis_alumnos)::uuid[])));
