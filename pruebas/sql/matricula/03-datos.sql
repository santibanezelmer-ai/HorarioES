-- Datos ficticios (@x.cl, RUN válidos inventados). Colegio A = …0a, colegio B = …0b.
-- Usuarios (a0…NN):
--   01 admin A · 02 dirección A · 03 UTP A · 04 docente A (ingresa fichas) · 05 otro docente A
--   06 docente B · 07 admin B · 08 familia A (fam@x.cl) · 09 otra familia A (otra@x.cl)
--   10 sin rol con colegio A en su perfil (hallazgo G) · 11 superadmin · 12 ex docente A (sin rol)
insert into public.colegios (id, nombre, slug, owner_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'Colegio A', 'colegio-a', 'a0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-00000000000b', 'Colegio B', 'colegio-b', 'a0000000-0000-0000-0000-000000000007');

insert into auth.users (id, email, email_confirmed_at)
select ('a0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       case n when 8 then 'fam@x.cl' when 9 then 'otra@x.cl' else 'u' || n || '@x.cl' end, now()
  from generate_series(1, 12) n;

insert into public.profiles (user_id, email, colegio_id)
select id, email, case when id = 'a0000000-0000-0000-0000-000000000006'::uuid or id = 'a0000000-0000-0000-0000-000000000007'::uuid
                       then 'c0000000-0000-0000-0000-00000000000b'::uuid
                       else 'c0000000-0000-0000-0000-00000000000a'::uuid end
  from auth.users;

insert into public.user_roles (user_id, colegio_id, role) values
  ('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'admin'),
  ('a0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-00000000000a', 'direccion'),
  ('a0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-00000000000a', 'utp'),
  ('a0000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-00000000000a', 'docente'),
  ('a0000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-00000000000a', 'docente'),
  ('a0000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-00000000000b', 'docente'),
  ('a0000000-0000-0000-0000-000000000007', 'c0000000-0000-0000-0000-00000000000b', 'admin'),
  ('a0000000-0000-0000-0000-000000000008', 'c0000000-0000-0000-0000-00000000000a', 'viewer'),
  ('a0000000-0000-0000-0000-000000000009', 'c0000000-0000-0000-0000-00000000000a', 'viewer'),
  ('a0000000-0000-0000-0000-000000000011', null, 'superadmin');

insert into public.periodos_matricula (id, colegio_id, anio, nombre) values
  ('d0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 2027, 'Matrícula 2027'),
  ('d0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000b', 2027, 'Matrícula 2027');
insert into public.cursos (id, colegio_id, nombre) values
  ('f0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', '1° A'),
  ('f0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000b', '1° B');
insert into public.alumnos (id, colegio_id, curso_id, nombres, apellidos, rut, apoderado) values
  ('b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000000a', 'Hijo', 'Fam', '15678901-1', 'Mamá fam@x.cl'),
  ('b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000000a', 'Otro', 'Alumno', '14567890-0', 'otra@x.cl'),
  ('b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-00000000000b', 'f0000000-0000-0000-0000-00000000000b', 'Alumno', 'B', '13456789-9', null);

-- Fichas (como postgres: los triggers de protección solo actúan sobre anon/authenticated).
-- Columnas obligatorias de la ficha, con datos válidos para verificar/oficializar.
create temp table base_ficha as select
  'Calle 1'::text dir, 'Comuna'::text com, 'M'::text gen, date '2020-05-01' nac,
  'Ana'::text apn, 'Pérez'::text apa, '12345678-5'::text aprut, 'Madre'::text par, '912345678'::text tel;

insert into public.matriculas (id, colegio_id, periodo_id, curso_postula_id, estado, estudiante_nombres,
  estudiante_apellidos, estudiante_rut, estudiante_genero, estudiante_direccion, estudiante_comuna,
  estudiante_fecha_nacimiento, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_rut,
  apoderado_titular_parentesco, apoderado_titular_telefono, apoderado_titular_email, motivo_observacion_publico,
  observaciones_internas, ingresada_por, alumno_id, numero_matricula, codigo_seguimiento)
select v.id::uuid, v.col::uuid, v.per::uuid, v.cur::uuid, v.est::public.matricula_estado, v.nom, 'Prueba', v.run,
       b.gen, b.dir, b.com, b.nac, b.apn, b.apa, b.aprut, b.par, b.tel, v.mail, v.motivo, 'nota interna', v.ing::uuid,
       v.alu::uuid, v.num, v.cod
  from base_ficha b, (values
  -- id                                       colegio  periodo curso   estado        nombre  run           correo        motivo                      ingresada_por                          alumno                                   n°   código
  ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','observada','M01','20123456-5','fam2@x.cl','Falta la comuna correcta','a0000000-0000-0000-0000-000000000004',null,null,'MAT-T-01'),
  ('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','observada','M02','20234567-0',null,'Revise el RUN','a0000000-0000-0000-0000-000000000005',null,null,'MAT-T-02'),
  ('e0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','solicitada','M03','20345678-6',null,null,'a0000000-0000-0000-0000-000000000004',null,null,'MAT-T-03'),
  ('e0000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','aprobada','M04','15678901-1','fam@x.cl',null,null,'b0000000-0000-0000-0000-000000000001',1,'MAT-T-04'),
  ('e0000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-00000000000b','d0000000-0000-0000-0000-00000000000b','f0000000-0000-0000-0000-00000000000b','observada','M05','20456789-1',null,'Falta dato','a0000000-0000-0000-0000-000000000006',null,null,'MAT-T-05'),
  ('e0000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','en_revision','M06','20567890-5',null,null,'a0000000-0000-0000-0000-000000000004',null,null,'MAT-T-06'),
  ('e0000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','f0000000-0000-0000-0000-00000000000a','observada','M07','20678901-8',null,'Observada','a0000000-0000-0000-0000-000000000012',null,null,'MAT-T-07')
  ) v(id, col, per, cur, est, nom, run, mail, motivo, ing, alu, num, cod);

-- Fichas docentes (d0c…NN): 04, 05 y 12 (ex docente, sin rol) en A con cuenta; 20 en A sin cuenta;
-- 06 en B con cuenta.
insert into public.docentes (id, colegio_id, nombre, user_id) values
  ('d0c00000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-00000000000a', 'Docente 04', 'a0000000-0000-0000-0000-000000000004'),
  ('d0c00000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-00000000000a', 'Docente 05', 'a0000000-0000-0000-0000-000000000005'),
  ('d0c00000-0000-0000-0000-000000000012', 'c0000000-0000-0000-0000-00000000000a', 'Ex docente 12', 'a0000000-0000-0000-0000-000000000012'),
  ('d0c00000-0000-0000-0000-000000000020', 'c0000000-0000-0000-0000-00000000000a', 'Docente sin cuenta', null),
  ('d0c00000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-00000000000b', 'Docente 06', 'a0000000-0000-0000-0000-000000000006');

-- Registros de convivencia en ambos colegios (para el aislamiento por colegio).
insert into public.anotaciones (colegio_id, alumno_id, descripcion) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-000000000001', 'A hijo fam'),
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-000000000002', 'A otro alumno'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000003', 'B alumno');
insert into public.atrasos (colegio_id, alumno_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-000000000003');
insert into public.retiros (colegio_id, alumno_id) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-000000000002');
-- La auditoría de las inserciones de arriba no deja filas (no hay auth.uid() como postgres).
