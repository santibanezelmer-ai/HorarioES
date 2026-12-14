-- Con 20261215130000 (asignación de fichas a docentes) aplicada.
-- Escenario como producción: una ficha aprobada sin autor (M04, como MAT-2026-364D en producción) se asigna al
-- docente 05; una ficha se asigna a una ficha docente SIN cuenta (como Pamela Rosas); y una al
-- ex docente 12 (ficha con cuenta, sin rol).
insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values
  (prueba.m(4), 'd0c00000-0000-0000-0000-000000000005', prueba.c('a')),
  (prueba.m(3), 'd0c00000-0000-0000-0000-000000000020', prueba.c('a')),
  (prueba.m(6), 'd0c00000-0000-0000-0000-000000000012', prueba.c('a'));

select prueba.chk('asignar no cambia la autoría (ingresada_por) ni el estado', $$select coalesce(ingresada_por::text, 'null') || '|' || estado::text from public.matriculas where id = prueba.m(4)$$, 'null|aprobada');

-- Docente asignado: ve, abre (misma consulta que la vista de la ficha) e imprime ---------------
begin; select prueba.como(5); set local role authenticated;
select prueba.chk('asignado: lista = la que ingresó + la asignada', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-02,MAT-T-04');
select prueba.chk('asignado: abre la ficha asignada con curso y período (datos de la impresión)', $$select m.codigo_seguimiento || '|' || m.estudiante_nombres || '|' || coalesce(c.nombre, '-') || '|' || p.anio from public.matriculas m left join public.cursos c on c.id = m.curso_postula_id join public.periodos_matricula p on p.id = m.periodo_id where m.id = prueba.m(4)$$, 'MAT-T-04|M04|1° A|2027');
select prueba.chk('asignado: de cursos solo ve el de su ficha asignada (no el de B)', $$select string_agg(nombre, ',' order by nombre) from public.cursos$$, '1° A');
select prueba.chk('asignado: no puede verificar ni oficializar en su colegio', $$select matricula_priv.puede_verificar(prueba.c('a'))::text || '/' || matricula_priv.puede_aprobar(prueba.c('a'))::text$$, 'false/false');
select prueba.err('asignado: no verifica la ficha asignada', $$select public.verificar_matricula(prueba.m(4), null, true)$$, 'No autorizado');
select prueba.err('asignado: no oficializa la ficha asignada', $$select public.aprobar_matricula(prueba.m(4), 'f0000000-0000-0000-0000-00000000000a', prueba.u(5))$$, 'No autorizado');
select prueba.chk('asignado: no edita la ficha asignada (0 filas)', $$with u as (update public.matriculas set estudiante_comuna = 'X' where id = prueba.m(4) returning 1) select count(*)::text from u$$, '0');
select prueba.chk('asignado: no cambia el estado de la ficha asignada (0 filas)', $$with u as (update public.matriculas set estado = 'rechazada' where id = prueba.m(4) returning 1) select count(*)::text from u$$, '0');
select prueba.chk('asignado: no borra la ficha asignada (0 filas)', $$with d as (delete from public.matriculas where id = prueba.m(4) returning 1) select count(*)::text from d$$, '0');
select prueba.chk('asignado: no lee la tabla de asignaciones', $$select count(*)::text from public.matricula_docentes_asignados$$, '0');
select prueba.err('asignado: no se asigna fichas a sí mismo', $$insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values (prueba.m(1), 'd0c00000-0000-0000-0000-000000000005', prueba.c('a'))$$, 'permission denied');
rollback;
select prueba.chk('tras los intentos del asignado: ficha intacta', $$select estado::text || '|' || estudiante_comuna from public.matriculas where id = prueba.m(4)$$, 'aprobada|Comuna');

-- Los demás no ganan acceso --------------------------------------------------------------------
begin; select prueba.como(4); set local role authenticated;
select prueba.chk('otro docente del colegio: no gana acceso a cursos', $$select count(*)::text from public.cursos$$, '0');
select prueba.chk('otro docente del colegio: no ve la ficha asignada a 05 (solo las suyas)', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-01,MAT-T-03,MAT-T-06');
rollback;
begin; select prueba.como(6); set local role authenticated;
select prueba.chk('docente de otro colegio: no gana acceso a cursos', $$select count(*)::text from public.cursos$$, '0');
select prueba.chk('docente de otro colegio: no ve fichas asignadas en A', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-05');
rollback;
begin; select prueba.como(12); set local role authenticated;
select prueba.chk('ex docente (sin rol) con ficha asignada: no ve nada', $$select count(*)::text from public.matriculas$$, '0');
select prueba.chk('ex docente (sin rol) con ficha asignada: no ve cursos', $$select count(*)::text from public.cursos$$, '0');
rollback;
begin; select prueba.como(8); set local role authenticated;
select prueba.chk('familia: sigue viendo solo su ficha', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-04');
select prueba.chk('familia: no lee asignaciones', $$select count(*)::text from public.matricula_docentes_asignados$$, '0');
rollback;
begin; set local role anon;
select prueba.err('anon: no lee asignaciones', $$select count(*) from public.matricula_docentes_asignados$$, 'permission denied');
rollback;

-- Gestión: lee las asignaciones de su colegio, no las de otro ----------------------------------
begin; select prueba.como(1); set local role authenticated;
select prueba.chk('admin A: ve las 3 asignaciones de su colegio', $$select count(*)::text from public.matricula_docentes_asignados$$, '3');
select prueba.err('admin A: no asigna desde la API (solo SQL/service_role)', $$insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values (prueba.m(1), 'd0c00000-0000-0000-0000-000000000005', prueba.c('a'))$$, 'permission denied');
rollback;
begin; select prueba.como(7); set local role authenticated;
select prueba.chk('admin B: no ve asignaciones de A', $$select count(*)::text from public.matricula_docentes_asignados$$, '0');
rollback;

-- Integridad ------------------------------------------------------------------------------------
select prueba.err('no se asigna una ficha de B a un docente de A', $$insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values (prueba.m(5), 'd0c00000-0000-0000-0000-000000000005', prueba.c('a'))$$, 'mismo colegio');
select prueba.err('no se asigna un docente de B a una ficha de A', $$insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values (prueba.m(4), 'd0c00000-0000-0000-0000-000000000006', prueba.c('a'))$$, 'mismo colegio');
select prueba.err('no se duplica una asignación', $$insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values (prueba.m(4), 'd0c00000-0000-0000-0000-000000000005', prueba.c('a'))$$, 'duplicate key');

-- Docente sin cuenta (caso Pamela Rosas): la asignación rige cuando su cuenta se vincula ----------
begin;
insert into auth.users (id, email, email_confirmed_at) values (prueba.u(13), 'u13@x.cl', now());
insert into public.profiles (user_id, email, colegio_id) values (prueba.u(13), 'u13@x.cl', prueba.c('a'));
select prueba.como(13); set local role authenticated;
select prueba.chk('cuenta nueva sin rol ni ficha vinculada: no ve nada', $$select count(*)::text from public.matriculas$$, '0');
reset role;
insert into public.user_roles (user_id, colegio_id, role) values (prueba.u(13), prueba.c('a'), 'docente');
update public.docentes set user_id = prueba.u(13) where id = 'd0c00000-0000-0000-0000-000000000020';
set local role authenticated;
select prueba.chk('al vincular su cuenta con rol docente: ve solo la ficha asignada', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-03');
rollback;

-- Quitar la asignación o el rol corta el acceso ------------------------------------------------
begin;
delete from public.matricula_docentes_asignados where matricula_id = prueba.m(4);
select prueba.como(5); set local role authenticated;
select prueba.chk('sin asignación: el docente vuelve a ver solo la que ingresó', $$select string_agg(codigo_seguimiento, ',' order by codigo_seguimiento) from public.matriculas$$, 'MAT-T-02');
select prueba.chk('sin asignación: deja de ver el curso', $$select count(*)::text from public.cursos$$, '0');
rollback;
begin;
delete from public.user_roles where user_id = prueba.u(5) and colegio_id = prueba.c('a');
select prueba.como(5); set local role authenticated;
select prueba.chk('sin rol docente: no ve la ficha asignada', $$select count(*)::text from public.matriculas where id = prueba.m(4)$$, '0');
rollback;

delete from public.matricula_docentes_asignados;
