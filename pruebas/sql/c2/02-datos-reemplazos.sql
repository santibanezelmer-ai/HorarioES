-- Escenarios de reemplazo (colegio A = ...0a, B = ...0b). Hoy = fecha de Chile.
create temp table hoy as select (now() at time zone 'America/Santiago')::date d;
-- asignaturas M y L en A
insert into public.asignaturas(id,colegio_id,nombre) values ('ab000000-0000-0000-0000-00000000000a','c0000000-0000-0000-0000-00000000000a','M'),('ab000000-0000-0000-0000-00000000000b','c0000000-0000-0000-0000-00000000000a','L');
-- titular T en A (sin cuenta) y titular TB en B
insert into public.docentes(id,colegio_id,nombre) values ('e0000000-0000-0000-0000-0000000000a1','c0000000-0000-0000-0000-00000000000a','T'),('e0000000-0000-0000-0000-0000000000b1','c0000000-0000-0000-0000-00000000000b','TB');
-- cursos: X1 (T titular, M) · X2 (T asistente, L) · X3 (T jefe) · X4 (ajeno) en A; Y1 en B (TB)
insert into public.cursos(id,colegio_id,nombre,prof_jefe_id) values
 ('f1000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','X1',null),
 ('f1000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','X2',null),
 ('f1000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','X3','e0000000-0000-0000-0000-0000000000a1'),
 ('f1000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-00000000000a','X4',null),
 ('f1000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-00000000000b','Y1',null);
insert into public.schedule_slots(colegio_id,curso_id,docente_id,asistente_id,asignatura_id) values
 ('c0000000-0000-0000-0000-00000000000a','f1000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-0000000000a1',null,'ab000000-0000-0000-0000-00000000000a'),
 ('c0000000-0000-0000-0000-00000000000a','f1000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000011','e0000000-0000-0000-0000-0000000000a1','ab000000-0000-0000-0000-00000000000b'),
 ('c0000000-0000-0000-0000-00000000000a','f1000000-0000-0000-0000-000000000004','e0000000-0000-0000-0000-000000000011',null,'ab000000-0000-0000-0000-00000000000a'),
 ('c0000000-0000-0000-0000-00000000000b','f1000000-0000-0000-0000-000000000009','e0000000-0000-0000-0000-0000000000b1',null,null);
insert into public.alumnos(id,colegio_id,nombres,curso_id) values
 ('b1000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','x1a','f1000000-0000-0000-0000-000000000001'),
 ('b1000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','x2a','f1000000-0000-0000-0000-000000000002'),
 ('b1000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','x3a','f1000000-0000-0000-0000-000000000003'),
 ('b1000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-00000000000a','x4a','f1000000-0000-0000-0000-000000000004'),
 ('b1000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-00000000000b','y1a','f1000000-0000-0000-0000-000000000009');
insert into public.anotaciones(colegio_id,alumno_id,curso_id,valor) select colegio_id,id,curso_id,'hist' from public.alumnos where id::text like 'b1%';
-- reemplazantes u31..u41: docente solo en A, con ficha en A
insert into auth.users(id,email) select ('a0000000-0000-0000-0000-0000000000'||n)::uuid,'r'||n||'@x.cl' from generate_series(31,41) n;
insert into public.profiles(user_id,colegio_id) select ('a0000000-0000-0000-0000-0000000000'||n)::uuid,'c0000000-0000-0000-0000-00000000000a' from generate_series(31,41) n;
insert into public.user_roles(user_id,colegio_id,role) select ('a0000000-0000-0000-0000-0000000000'||n)::uuid,'c0000000-0000-0000-0000-00000000000a','docente' from generate_series(31,41) n;
insert into public.docentes(id,colegio_id,nombre,user_id) select ('e0000000-0000-0000-0000-0000000000'||n)::uuid,'c0000000-0000-0000-0000-00000000000a','R'||n,('a0000000-0000-0000-0000-0000000000'||n)::uuid from generate_series(31,41) n;
-- u40 también es inspectoría (gestión): no debe cambiar nada para él
insert into public.user_roles(user_id,colegio_id,role) values ('a0000000-0000-0000-0000-000000000040','c0000000-0000-0000-0000-00000000000a','inspectoria');
insert into public.reemplazantes(colegio_id,docente_id,titular_id,fecha_inicio,fecha_fin,asignaturas)
select v.col::uuid, ('e0000000-0000-0000-0000-0000000000'||v.n)::uuid, v.tit::uuid, (select d from hoy)+v.ini, (select d from hoy)+v.fin, v.asig::jsonb
from (values
 ('31','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1',  0, 5,'{}'),                                       -- vigente desde hoy, toda la carga ({} = DEFAULT real)
 ('32','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1', -5, 0,'["ab000000-0000-0000-0000-00000000000a"]'), -- vigente hasta hoy, solo M
 ('33','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1',-10,-1,'{}'),                                       -- vencido ayer
 ('34','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1',  1, 9,'{}'),                                       -- futuro (desde mañana)
 ('35','c0000000-0000-0000-0000-00000000000b','e0000000-0000-0000-0000-0000000000b1', -1, 1,'{}'),                                       -- reemplazo registrado en otro colegio
 ('36','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000b1', -1, 1,'{}'),                                       -- titular de otro colegio
 ('37','c0000000-0000-0000-0000-00000000000a',null,                                    -1, 1,'{}'),                                       -- sin titular
 ('38','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1', -1, 1,'["Matemática"]'),                           -- asignaturas en formato no válido
 ('39','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-000000000039', -1, 1,'{}'),                                       -- titular = él mismo
 ('40','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1', -1, 1,'{}'),  -- docente + inspectoría
 ('41','c0000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-0000000000a1',  0, 0,'[]')   -- vigente solo hoy, toda la carga ([])
) v(n,col,tit,ini,fin,asig);
