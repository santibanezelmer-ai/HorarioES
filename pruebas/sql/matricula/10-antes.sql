-- Estado ACTUAL de producción (sin 20261215120000), y otra vez tras su rollback.
-- Documenta el hallazgo G tal como existe hoy: una cuenta sin ningún rol, pero con colegio en su
-- perfil (10, y el ex docente 12), lee anotaciones, atrasos y retiros de ese colegio.
begin; select prueba.como(10); set local role authenticated;
select prueba.chk('G hoy: cuenta sin rol lee anotaciones del colegio del perfil', $$select count(*)::text from public.anotaciones$$, '2');
select prueba.chk('G hoy: cuenta sin rol lee atrasos', $$select count(*)::text from public.atrasos$$, '1');
select prueba.chk('G hoy: cuenta sin rol lee retiros', $$select count(*)::text from public.retiros$$, '1');
rollback;
begin; select prueba.como(12); set local role authenticated;
select prueba.chk('G hoy: ex docente (rol retirado) sigue leyendo anotaciones', $$select count(*)::text from public.anotaciones$$, '2');
rollback;
begin; select prueba.como(4); set local role authenticated;
select prueba.err('sin la migración no existe la corrección del docente', $$select public.corregir_matricula_docente(prueba.m(1), '{}', 'respuesta suficientemente larga')$$, 'does not exist');
rollback;
