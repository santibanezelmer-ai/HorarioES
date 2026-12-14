-- Con 20261215120000 aplicada.
-- G corregido: sin rol en el colegio del perfil no hay acceso por «*_own_colegio».
begin; select prueba.como(10); set local role authenticated;
select prueba.chk('G: cuenta sin rol ya no lee anotaciones', $$select count(*)::text from public.anotaciones$$, '0');
select prueba.chk('G: cuenta sin rol ya no lee atrasos', $$select count(*)::text from public.atrasos$$, '0');
select prueba.chk('G: cuenta sin rol ya no lee retiros', $$select count(*)::text from public.retiros$$, '0');
select prueba.chk('G: cuenta sin rol no ve matrículas', $$select count(*)::text from public.matriculas$$, '0');
select prueba.chk('G: cuenta sin rol no ve alumnos', $$select count(*)::text from public.alumnos$$, '0');
select prueba.err('G: cuenta sin rol no anota', $$insert into public.anotaciones (colegio_id, alumno_id, descripcion) values (prueba.c('a'), 'b0000000-0000-0000-0000-000000000002', 'x')$$, 'row-level security');
rollback;
begin; select prueba.como(12); set local role authenticated;
select prueba.chk('G: ex docente ya no lee anotaciones', $$select count(*)::text from public.anotaciones$$, '0');
select prueba.err('ex docente: no corrige la ficha que ingresó cuando era docente', $$select public.corregir_matricula_docente(prueba.m(7), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'solo el docente que ingresó');
rollback;
-- Quien sí tiene rol mantiene su acceso.
begin; select prueba.como(4); set local role authenticated;
select prueba.chk('docente con rol: sigue viendo anotaciones de su colegio (no las de B)', $$select count(*)::text || '/' || count(*) filter (where colegio_id = prueba.c('b'))::text from public.anotaciones$$, '2/0');
rollback;
begin; select prueba.como(1); set local role authenticated;
select prueba.chk('admin con rol: sigue viendo atrasos y retiros', $$select (select count(*) from public.atrasos)::text || '/' || (select count(*) from public.retiros)::text$$, '1/1');
rollback;
begin; select prueba.como(11); set local role authenticated;
select prueba.chk('superadmin: sigue viendo todo (perfil en A, sin rol en A)', $$select count(*)::text from public.anotaciones$$, '3');
rollback;

-- Corrección de la ficha observada por el docente que la ingresó -------------------------------------
begin; select prueba.como(4); set local role authenticated;
select prueba.chk('docente: corrige su ficha observada y vuelve a revisión', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_comuna":"Comuna Corregida"}', 'Se corrigió la comuna según certificado') ->> 'estado'$$, 'en_revision');
select prueba.chk('docente: dato corregido, estado en revisión y motivo de observación conservado', $$select estado::text || '|' || estudiante_comuna || '|' || motivo_observacion_publico from public.matriculas where id = prueba.m(1)$$, 'en_revision|Comuna Corregida|Falta la comuna correcta');
select prueba.chk('docente: queda en el historial de cambios', $$select count(*)::text from public.change_log where descripcion like '%MAT-T-01 corregida por el docente%'$$, '1');
select prueba.err('docente: no puede corregirla otra vez (ya no está observada)', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_comuna":"Otra"}', 'respuesta suficientemente larga')$$, 'Solo se puede corregir una ficha observada');
reset role;
select prueba.chk('auditoría: corrección registrada con autor, antes y después', $$select campos::text || '|' || (antes ->> 'estudiante_comuna') || '|' || (despues ->> 'estudiante_comuna') || '|' || (corregido_por = prueba.u(4))::text from public.matricula_correcciones where matricula_id = prueba.m(1)$$, '{estudiante_comuna}|Comuna|Comuna Corregida|true');
-- Sigue el flujo: UTP verifica y Dirección oficializa.
select prueba.como(3); set local role authenticated;
select prueba.chk('flujo: UTP verifica la ficha corregida', $$select public.verificar_matricula(prueba.m(1), null, true) ->> 'ok'$$, 'true');
reset role; select prueba.como(2); set local role authenticated;
select prueba.chk('flujo: Dirección la oficializa', $$select (public.aprobar_matricula(prueba.m(1), 'f0000000-0000-0000-0000-00000000000a', prueba.u(2)) ->> 'numero_matricula' is not null)::text$$, 'true');
reset role; select prueba.como(4); set local role authenticated;
select prueba.chk('flujo: el docente sigue viendo su ficha, ya oficializada', $$select estado::text from public.matriculas where id = prueba.m(1)$$, 'aprobada');
select prueba.err('flujo: el docente no corrige una ficha oficializada', $$select public.corregir_matricula_docente(prueba.m(1), '{}', 'respuesta suficientemente larga')$$, 'Solo se puede corregir una ficha observada');
rollback;

begin; select prueba.como(4); set local role authenticated;
select prueba.chk('docente: puede reenviar sin cambiar datos (p. ej. entregó un documento)', $$select (r ->> 'estado') || '|' || (r -> 'campos')::text from (select public.corregir_matricula_docente(prueba.m(1), '{}', 'Entregué el certificado en secretaría') r) x$$, 'en_revision|[]');
rollback;

-- Límites de la corrección del docente ---------------------------------------------------------------
begin; select prueba.como(4); set local role authenticated;
select prueba.err('docente: no corrige una ficha solicitada', $$select public.corregir_matricula_docente(prueba.m(3), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'Solo se puede corregir una ficha observada');
select prueba.err('docente: no corrige la ficha de otro docente', $$select public.corregir_matricula_docente(prueba.m(2), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'solo el docente que ingresó');
select prueba.err('docente: no cambia el estado por la corrección', $$select public.corregir_matricula_docente(prueba.m(1), '{"estado":"aprobada"}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: estado');
select prueba.err('docente: no asigna número de matrícula', $$select public.corregir_matricula_docente(prueba.m(1), '{"numero_matricula":99}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: numero_matricula');
select prueba.err('docente: no vincula un estudiante', $$select public.corregir_matricula_docente(prueba.m(1), '{"alumno_id":"b0000000-0000-0000-0000-000000000002"}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: alumno_id');
select prueba.err('docente: no toca observaciones internas', $$select public.corregir_matricula_docente(prueba.m(1), '{"observaciones_internas":"x"}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: observaciones_internas');
select prueba.err('docente: no cambia el autor ni el colegio', $$select public.corregir_matricula_docente(prueba.m(1), '{"ingresada_por":"a0000000-0000-0000-0000-000000000005","colegio_id":"c0000000-0000-0000-0000-00000000000b"}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: colegio_id, ingresada_por');
select prueba.err('docente: no borra el motivo de la observación', $$select public.corregir_matricula_docente(prueba.m(1), '{"motivo_observacion_publico":null}', 'respuesta suficientemente larga')$$, 'no se pueden corregir: motivo_observacion_publico');
select prueba.err('docente: exige describir la corrección', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_comuna":"X"}', 'corto')$$, 'entre 10 y 500');
select prueba.err('docente: RUN inválido', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_rut":"11111111-2"}', 'respuesta suficientemente larga')$$, 'RUN del estudiante no es válido');
select prueba.err('docente: RUN de otra ficha del período', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_rut":"20345678-6"}', 'respuesta suficientemente larga')$$, 'Ya existe otra ficha del período');
select prueba.err('docente: nombre obligatorio', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_nombres":"  "}', 'respuesta suficientemente larga')$$, 'obligatorios');
select prueba.err('docente: fecha con formato inválido', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_fecha_nacimiento":"ayer"}', 'respuesta suficientemente larga')$$, 'formato inválido');
select prueba.chk('docente: los intentos rechazados no dejaron cambios', $$select estado::text || '|' || estudiante_comuna from public.matriculas where id = prueba.m(1)$$, 'observada|Comuna');
rollback;
begin; select prueba.como(6); set local role authenticated;
select prueba.err('docente de B: no corrige fichas del colegio A', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'solo el docente que ingresó');
rollback;
begin; select prueba.como(1); set local role authenticated;
select prueba.err('admin: usa la corrección administrativa, no la del docente', $$select public.corregir_matricula_docente(prueba.m(1), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'solo el docente que ingresó');
rollback;
begin; select prueba.como(8); set local role authenticated;
select prueba.err('familia: no usa la corrección del docente', $$select public.corregir_matricula_docente(prueba.m(4), '{"estudiante_comuna":"X"}', 'respuesta suficientemente larga')$$, 'solo el docente que ingresó');
rollback;
begin; set local role anon;
select prueba.err('anon: sin permiso de ejecución', $$select public.corregir_matricula_docente(prueba.m(1), '{}', 'respuesta suficientemente larga')$$, 'permission denied');
rollback;
