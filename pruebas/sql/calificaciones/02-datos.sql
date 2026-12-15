-- Datos ficticios para la matriz de seguridad de calificaciones (sin datos reales).
-- Identificadores: colegio A = ca…0a, B = ca…0b · usuario n = b0…nn · ficha docente: d<colegio><n>.
--
-- Cuentas (rol en colegio):
--   01 docente A con notas (dicta A1/Matemática)          02 docente A SIN notas (dicta A3/Historia)
--   03 asistente A (asistente de A1/Matemática)            04 profesor jefe de A2 (sin bloques)
--   05 admin A    06 UTP A    07 dirección A    08 editor A    09 viewer A (personal)    10 inspectoría A
--   11 superadmin (sin colegio)                            12 docente + viewer A (dicta A2/Historia)
--   13 docente A (A1/Lenguaje) con OTRA ficha en B que dicta B1/Mat-B, sin rol en B
--   14 ex docente: ficha en A con bloques (A2/Matemática) y SIN rol
--   15 docente B (B1/Mat-B)    16 admin B
--   17 docente A (A3/Lenguaje) + admin B
--   18 cuenta sin roles
--   19 docente A (A1/Matemática) con el perfil apuntando a B (user_colegio_id = null)
--   20 familia: viewer A cuyo correo es el del apoderado de un alumno de A1
--   21 docente A reemplazante vigente del docente 01 (políticas c2 de cursos y bloques)
--   22 docente A y B: bloque INCONSISTENTE (colegio B, curso A2) con su ficha de B
--   23 docente A con un bloque sin asignatura (A1, asignatura null)
--   24 docente A y docente B, con bloques en ambos (A2/Matemática y B1/Len-B)
--   25 docente A con una ficha de matrícula asignada del curso A3 (cursos_ficha_asignada), sin bloques
--   26 docente A que solo es asistente en un bloque de OTRO curso (A3/Historia)
--   27 fila 'superadmin' CON colegio (B; la restricción de user_roles lo permite), perfil en A, ficha en A
--      con bloque A1/Matemática y SIN rol en A: user_colegio_id = A pero has_any_role(A) es falso

insert into public.colegios (id, nombre, slug, owner_id) values
  (pc.c('a'), 'Colegio A', 'calif-a', pc.u(5)), (pc.c('b'), 'Colegio B', 'calif-b', pc.u(16));

insert into auth.users (id, email, email_confirmed_at)
select pc.u(n), case n when 20 then 'familia@x.cl' else 'c' || n || '@x.cl' end, now() from generate_series(1, 27) n;

insert into public.profiles (user_id, email, colegio_id)
select pc.u(n), 'c' || n || '@x.cl',
       case when n in (15, 16, 19) then pc.c('b') when n in (11, 18) then null else pc.c('a') end
  from generate_series(1, 27) n;

insert into public.user_roles (user_id, colegio_id, role)
select pc.u(x.n), case x.col when 'a' then pc.c('a') when 'b' then pc.c('b') end, x.role::public.app_role
from (values
  (1,'a','docente'), (2,'a','docente'), (3,'a','docente'), (4,'a','docente'), (5,'a','admin'), (6,'a','utp'),
  (7,'a','direccion'), (8,'a','editor'), (9,'a','viewer'), (10,'a','inspectoria'), (11,null,'superadmin'),
  (12,'a','docente'), (12,'a','viewer'), (13,'a','docente'), (15,'b','docente'), (16,'b','admin'),
  (17,'a','docente'), (17,'b','admin'), (19,'a','docente'), (20,'a','viewer'), (21,'a','docente'),
  (22,'a','docente'), (22,'b','docente'), (23,'a','docente'), (24,'a','docente'), (24,'b','docente'),
  (25,'a','docente'), (26,'a','docente'), (27,'b','superadmin')
) as x(n, col, role);
-- El viewer de personal (09) aceptó una invitación de viewer: no es «familia» para c1_rls.
insert into public.invitaciones (colegio_id, email, role, accepted_at) values (pc.c('a'), 'c9@x.cl', 'viewer', now());

-- Fichas docentes
insert into public.docentes (id, colegio_id, nombre, user_id)
select pc.id('doc', x.col || x.n), pc.c(x.col), 'Docente ' || x.col || x.n, case when x.n > 0 then pc.u(x.n) end
from (values ('a',1),('a',2),('a',3),('a',4),('a',12),('a',13),('b',13),('a',14),('b',15),('a',17),('a',19),
             ('a',21),('a',22),('b',22),('a',23),('a',24),('b',24),('a',25),('a',26),('a',27),('a',0),('b',0)) as x(col, n);

-- Cursos (A2 tiene profesor jefe 04) y asignaturas
insert into public.cursos (id, colegio_id, nombre, prof_jefe_id) values
  (pc.id('curso','A1'), pc.c('a'), 'A1', null), (pc.id('curso','A2'), pc.c('a'), 'A2', pc.id('doc','a4')),
  (pc.id('curso','A3'), pc.c('a'), 'A3', null), (pc.id('curso','B1'), pc.c('b'), 'B1', null);
insert into public.asignaturas (id, colegio_id, nombre) values
  (pc.id('asig','Mat'), pc.c('a'), 'Matemática'), (pc.id('asig','Len'), pc.c('a'), 'Lenguaje'),
  (pc.id('asig','His'), pc.c('a'), 'Historia'), (pc.id('asig','BMat'), pc.c('b'), 'Mat-B'),
  (pc.id('asig','BLen'), pc.c('b'), 'Len-B');

-- Bloques: (colegio del bloque, curso, día, bloque, asignatura, docente, asistente)
insert into public.schedule_slots (colegio_id, curso_id, dia, slot, asignatura_id, docente_id, asistente_id)
select pc.c(x.col), pc.id('curso', x.curso), x.dia, x.slot, case when x.asig is not null then pc.id('asig', x.asig) end,
       case when x.doc is not null then pc.id('doc', x.doc) end, case when x.asis is not null then pc.id('doc', x.asis) end
from (values
  ('a','A1',1,1,'Mat','a1','a3'), ('a','A1',1,2,'Mat','a19',null), ('a','A1',2,1,'Len','a13',null),
  ('a','A1',2,2,null,'a23',null), ('a','A1',3,1,'Mat','a27',null),
  ('a','A2',1,1,'Mat','a14',null), ('a','A2',1,2,'His','a12',null), ('a','A2',3,1,'Mat','a24',null),
  ('a','A3',1,1,'His','a2','a26'), ('a','A3',2,1,'Len','a17',null),
  ('b','B1',1,1,'BMat','b15',null), ('b','B1',1,2,'BMat','b13',null), ('b','B1',2,1,'BLen','b24',null),
  ('b','A2',4,1,'Mat','b22',null)                       -- inconsistente: bloque de B en un curso de A
) as x(col, curso, dia, slot, asig, doc, asis);

-- Alumnos (2 por curso) y calificaciones (2 notas por par curso/asignatura)
insert into public.alumnos (id, colegio_id, curso_id, nombres, apellidos, apoderado)
select pc.id('alumno', x.curso || i), pc.c(lower(left(x.curso, 1))), pc.id('curso', x.curso), 'Alumno', x.curso || i,
       case when x.curso = 'A1' and i = 1 then 'Apoderado <familia@x.cl>' end
from (values ('A1'),('A2'),('A3'),('B1')) as x(curso), generate_series(1, 2) i;

insert into public.calificaciones (id, colegio_id, curso_id, alumno_id, asignatura_id, nota, descripcion)
select pc.id('calif', x.curso || x.asig || i), pc.c(lower(left(x.curso, 1))), pc.id('curso', x.curso),
       pc.id('alumno', x.curso || i), pc.id('asig', x.asig), 4.0 + i, 'Prueba ' || i
from (values ('A1','Mat'),('A1','Len'),('A2','Mat'),('A2','His'),('A3','Len'),('A3','Mat'),('B1','BMat'),('B1','BLen')) as x(curso, asig),
     generate_series(1, 2) i;

-- Reemplazo vigente: 21 reemplaza a 01 en todas sus asignaturas.
insert into public.reemplazantes (colegio_id, docente_id, titular_id, fecha_inicio, fecha_fin, asignaturas)
values (pc.c('a'), pc.id('doc','a21'), pc.id('doc','a1'), current_date - 1, current_date + 30, '{}'::jsonb);

-- Ficha de matrícula del curso A3 asignada al docente 25 (cursos_ficha_asignada).
insert into public.periodos_matricula (id, colegio_id, anio, nombre) values (pc.id('periodo','A'), pc.c('a'), 2027, 'Matrícula 2027');
insert into public.matriculas (id, colegio_id, periodo_id, curso_postula_id, codigo_seguimiento, estado,
  estudiante_nombres, estudiante_apellidos, apoderado_titular_nombres, apoderado_titular_apellidos,
  apoderado_titular_rut, apoderado_titular_telefono)
values (pc.id('matricula','A3'), pc.c('a'), pc.id('periodo','A'), pc.id('curso','A3'), 'CALIF-A3', 'solicitada',
        'Postulante', 'Uno', 'Apoderada', 'Uno', '11111111-1', '+56900000000');
insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id)
values (pc.id('matricula','A3'), pc.id('doc','a25'), pc.c('a'));
