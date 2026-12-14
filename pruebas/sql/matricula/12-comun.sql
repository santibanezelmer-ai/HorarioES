-- Roles, permisos, aislamiento entre colegios y familias, y flujo de matrícula.
-- Deben cumplirse IGUAL sin y con 20261215120000 (y tras su rollback). Cada bloque se revierte.
-- Usuarios: 1 admin A · 2 dirección A · 3 UTP A · 4 docente A · 5 docente A · 6 docente B
--           7 admin B · 8 familia A · 9 otra familia A · 11 superadmin

-- Docente A (4): solo sus fichas; no verifica, no oficializa, no modifica directo ----------------
begin; select prueba.como(4); set local role authenticated;
select prueba.chk('docente: ve solo las fichas que ingresó (3)', $$select count(*)::text from public.matriculas$$, '3');
select prueba.chk('docente: no ve la ficha de otro docente', $$select count(*)::text from public.matriculas where id = prueba.m(2)$$, '0');
select prueba.chk('docente: no ve fichas del colegio B', $$select count(*)::text from public.matriculas where colegio_id = prueba.c('b')$$, '0');
select prueba.chk('docente: no ve la matrícula oficializada de una familia', $$select count(*)::text from public.matriculas where id = prueba.m(4)$$, '0');
select prueba.chk('docente: UPDATE directo no afecta filas', $$with x as (update public.matriculas set estudiante_comuna = 'X' where id = prueba.m(1) returning 1) select count(*)::text from x$$, '0');
select prueba.chk('docente: DELETE directo no afecta filas', $$with x as (delete from public.matriculas where id = prueba.m(3) returning 1) select count(*)::text from x$$, '0');
select prueba.err('docente: no puede verificar', $$select public.verificar_matricula(prueba.m(6), null, true)$$, 'No autorizado');
select prueba.err('docente: no puede oficializar', $$select public.aprobar_matricula(prueba.m(6), 'f0000000-0000-0000-0000-00000000000a', prueba.u(4))$$, 'No autorizado');
select prueba.err('docente: no usa la corrección administrativa', $$select public.corregir_matricula_oficializada(prueba.m(1), '{"estudiante_comuna":"X"}', 'motivo suficientemente largo')$$, 'No autorizado');
select prueba.chk('docente: no lee el historial interno de correcciones', $$select count(*)::text from public.matricula_correcciones$$, '0');
select prueba.err('docente: no crea una ficha ya oficializada', $$insert into public.matriculas (colegio_id, periodo_id, estado, estudiante_nombres, estudiante_apellidos, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_rut, apoderado_titular_telefono, codigo_seguimiento) values (prueba.c('a'), 'd0000000-0000-0000-0000-00000000000a', 'aprobada', 'N', 'N', 'A', 'B', '12345678-5', '912345678', '')$$, 'solo puede quedar como solicitada');
select prueba.err('docente: no crea fichas en otro colegio', $$insert into public.matriculas (colegio_id, periodo_id, estado, estudiante_nombres, estudiante_apellidos, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_rut, apoderado_titular_telefono, codigo_seguimiento) values (prueba.c('b'), 'd0000000-0000-0000-0000-00000000000b', 'solicitada', 'N', 'N', 'A', 'B', '12345678-5', '912345678', '')$$, 'row-level security');
rollback;

-- Docente A (4): alta presencial; ingresada_por lo fija la base aunque el cliente mienta ----------
begin; select prueba.como(4); set local role authenticated;
select prueba.chk('docente: crea ficha solicitada y queda como su autor (aunque envíe otro)', $$with x as (insert into public.matriculas (colegio_id, periodo_id, estado, estudiante_nombres, estudiante_apellidos, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_rut, apoderado_titular_telefono, codigo_seguimiento, ingresada_por) values (prueba.c('a'), 'd0000000-0000-0000-0000-00000000000a', 'solicitada', 'Nuevo', 'Alumno', 'A', 'B', '12345678-5', '912345678', '', prueba.u(5)) returning ingresada_por) select (ingresada_por = prueba.u(4))::text from x$$, 'true');
rollback;

-- UTP A (3): ve y verifica en su colegio; no oficializa; no ve el colegio B ------------------------
begin; select prueba.como(3); set local role authenticated;
select prueba.chk('UTP: ve todas las fichas de su colegio (6)', $$select count(*)::text from public.matriculas$$, '6');
select prueba.chk('UTP: no ve fichas del colegio B', $$select count(*)::text from public.matriculas where colegio_id = prueba.c('b')$$, '0');
select prueba.chk('UTP: verifica una ficha completa', $$select (public.verificar_matricula(prueba.m(6), null, true) ->> 'ok')$$, 'true');
select prueba.chk('UTP: la ficha queda verificada', $$select estado::text from public.matriculas where id = prueba.m(6)$$, 'verificada');
select prueba.err('UTP: no oficializa', $$select public.aprobar_matricula(prueba.m(6), 'f0000000-0000-0000-0000-00000000000a', prueba.u(3))$$, 'No autorizado');
select prueba.chk('UTP: observa una ficha con motivo para la familia', $$with x as (update public.matriculas set estado = 'observada', motivo_observacion_publico = 'Adjunte certificado' where id = prueba.m(3) returning 1) select count(*)::text from x$$, '1');
select prueba.err('UTP: no puede dejarla verificada por UPDATE directo', $$update public.matriculas set estado = 'verificada' where id = prueba.m(1)$$, 'use las acciones Verificar u Oficializar');
select prueba.err('UTP: no modifica una ficha del colegio B', $$select public.verificar_matricula(prueba.m(5), null, true)$$, 'No autorizado');
rollback;

-- Docente ve la observación que dejó la UTP sobre su ficha ---------------------------------------
begin;
update public.matriculas set estado = 'observada', motivo_observacion_publico = 'Adjunte certificado' where id = prueba.m(3);
select prueba.como(4); set local role authenticated;
select prueba.chk('docente: ve el motivo de la observación de su ficha', $$select motivo_observacion_publico from public.matriculas where id = prueba.m(3)$$, 'Adjunte certificado');
rollback;

-- Dirección A (2): oficializa ----------------------------------------------------------------------
begin; select prueba.como(2); set local role authenticated;
select prueba.chk('dirección: oficializa una ficha válida', $$select (public.aprobar_matricula(prueba.m(6), 'f0000000-0000-0000-0000-00000000000a', prueba.u(2)) ->> 'numero_matricula' is not null)::text$$, 'true');
select prueba.chk('dirección: queda aprobada con número y estudiante en la nómina', $$select estado::text || '|' || (numero_matricula is not null)::text || '|' || (alumno_id is not null)::text from public.matriculas where id = prueba.m(6)$$, 'aprobada|true|true');
select prueba.err('dirección: una matrícula oficializada no vuelve atrás', $$update public.matriculas set estado = 'en_revision' where id = prueba.m(6)$$, 'solo puede pasar a retirada');
rollback;

-- Admin B (7): aislamiento entre colegios -----------------------------------------------------------
begin; select prueba.como(7); set local role authenticated;
select prueba.chk('admin B: no ve fichas del colegio A', $$select count(*)::text from public.matriculas where colegio_id = prueba.c('a')$$, '0');
select prueba.chk('admin B: ve las de su colegio', $$select count(*)::text from public.matriculas where colegio_id = prueba.c('b')$$, '1');
select prueba.err('admin B: no oficializa en el colegio A', $$select public.aprobar_matricula(prueba.m(1), 'f0000000-0000-0000-0000-00000000000a', prueba.u(7))$$, 'No autorizado');
select prueba.err('admin B: no verifica en el colegio A', $$select public.verificar_matricula(prueba.m(1), null, true)$$, 'No autorizado');
select prueba.chk('admin B: no modifica fichas del colegio A', $$with x as (update public.matriculas set estudiante_comuna = 'X' where colegio_id = prueba.c('a') returning 1) select count(*)::text from x$$, '0');
select prueba.chk('admin B: no ve anotaciones del colegio A', $$select count(*)::text from public.anotaciones where colegio_id = prueba.c('a')$$, '0');
rollback;

-- Familias: cada una ve solo lo suyo -----------------------------------------------------------------
begin; select prueba.como(8); set local role authenticated;
select prueba.chk('familia: ve solo su matrícula', $$select string_agg(estudiante_nombres, ',') from public.matriculas$$, 'M04');
select prueba.chk('familia: ve solo a su pupilo', $$select string_agg(nombres, ',') from public.alumnos$$, 'Hijo');
select prueba.chk('familia: ve solo las anotaciones de su pupilo', $$select string_agg(descripcion, ',') from public.anotaciones$$, 'A hijo fam');
select prueba.chk('familia: no modifica su matrícula', $$with x as (update public.matriculas set estudiante_comuna = 'X' where id = prueba.m(4) returning 1) select count(*)::text from x$$, '0');
select prueba.err('familia: no verifica', $$select public.verificar_matricula(prueba.m(4), null, true)$$, 'No autorizado');
rollback;
begin; select prueba.como(9); set local role authenticated;
select prueba.chk('otra familia: no ve la matrícula de la primera', $$select count(*)::text from public.matriculas where id = prueba.m(4)$$, '0');
select prueba.chk('otra familia: ve solo a su pupilo (correo exacto en la ficha)', $$select string_agg(nombres, ',') from public.alumnos$$, 'Otro');
select prueba.chk('otra familia: no ve anotaciones del pupilo ajeno', $$select count(*)::text from public.anotaciones where alumno_id = 'b0000000-0000-0000-0000-000000000001'$$, '0');
rollback;

-- Superadmin (11) ------------------------------------------------------------------------------------
begin; select prueba.como(11); set local role authenticated;
select prueba.chk('superadmin: ve fichas de ambos colegios (7)', $$select count(*)::text from public.matriculas$$, '7');
rollback;
