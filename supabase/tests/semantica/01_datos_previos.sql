-- Datos de prueba previos a M1a: dos colegios, roles, matrículas y documentos legados.
insert into public.colegios (id, nombre, slug) values
 ('aaaaaaaa-0000-0000-0000-000000000001','Colegio A','a'), ('bbbbbbbb-0000-0000-0000-000000000002','Colegio B','b');
insert into public.periodos_matricula (id, colegio_id) values
 ('aaaaaaaa-1111-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001'),
 ('bbbbbbbb-1111-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002');
insert into public.cursos (id, colegio_id, nombre) values
 ('aaaaaaaa-2222-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','1A'),
 ('bbbbbbbb-2222-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','1B');
-- usuarios: 1 admin A, 2 docente A, 3 admin B, 4 superadmin (colegio null), 5 inspectoria A, 6 utp A
insert into public.user_roles (user_id, colegio_id, role) values
 ('00000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-000000000001','admin'),
 ('00000000-0000-0000-0000-00000000000b','aaaaaaaa-0000-0000-0000-000000000001','docente'),
 ('00000000-0000-0000-0000-00000000000c','bbbbbbbb-0000-0000-0000-000000000002','admin'),
 ('00000000-0000-0000-0000-00000000000d', null,'superadmin'),
 ('00000000-0000-0000-0000-00000000000e','aaaaaaaa-0000-0000-0000-000000000001','inspectoria'),
 ('00000000-0000-0000-0000-00000000000f','aaaaaaaa-0000-0000-0000-000000000001','utp');
insert into public.matriculas (id, colegio_id, periodo_id, estado) values
 ('aaaaaaaa-3333-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-1111-0000-0000-000000000001','solicitada'),
 ('aaaaaaaa-3333-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-1111-0000-0000-000000000001','aprobada'),
 ('aaaaaaaa-3333-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-1111-0000-0000-000000000001','en_revision'),
 ('bbbbbbbb-3333-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','bbbbbbbb-1111-0000-0000-000000000002','solicitada');
-- Objetos legados (ruta con espacios y '/' del tipo, como getPublicUrl con encodeURI)
insert into storage.objects (bucket_id, name, metadata, version) values
 ('matriculas','aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/1700000000000_Certificado de Estudios / Notas.pdf','{"eTag":"e1","size":10}','v1'),
 ('matriculas','aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/1700000000001_Certificado de Nacimiento.pdf','{"eTag":"e2","size":10}','v1'),
 ('matriculas','bbbbbbbb-0000-0000-0000-000000000002/bbbbbbbb-3333-0000-0000-000000000001/1700000000002_Informe de Salud / PIE.pdf','{"eTag":"e3","size":10}','v1');
insert into public.matricula_documentos (id, matricula_id, tipo_documento, nombre_archivo, archivo_url) values
 -- L1: convertible (codificada con encodeURI)
 ('dddddddd-0000-0000-0000-000000000001','aaaaaaaa-3333-0000-0000-000000000001','Certificado de Estudios / Notas','notas.pdf',
  'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/1700000000000_Certificado%20de%20Estudios%20/%20Notas.pdf'),
 -- L2: convertible con query string
 ('dddddddd-0000-0000-0000-000000000002','aaaaaaaa-3333-0000-0000-000000000001','Certificado de Nacimiento','nac.pdf',
  'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/1700000000001_Certificado%20de%20Nacimiento.pdf?t=1'),
 -- L3: URL externa válida: NO se convierte, se conserva
 ('dddddddd-0000-0000-0000-000000000003','aaaaaaaa-3333-0000-0000-000000000001','Otro','externo.pdf','https://drive.example.com/archivo.pdf'),
 -- L4: apunta a objeto de colegio B desde matrícula de A (inyección H3): NO se convierte
 ('dddddddd-0000-0000-0000-000000000004','aaaaaaaa-3333-0000-0000-000000000001','Informe de Salud / PIE','x.pdf',
  'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/bbbbbbbb-0000-0000-0000-000000000002/bbbbbbbb-3333-0000-0000-000000000001/1700000000002_Informe%20de%20Salud%20/%20PIE.pdf'),
 -- L5: objeto inexistente: NO se convierte
 ('dddddddd-0000-0000-0000-000000000005','aaaaaaaa-3333-0000-0000-000000000001','Otro','no.pdf',
  'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/nada.pdf'),
 -- L6: codificación inválida: NO se convierte
 ('dddddddd-0000-0000-0000-000000000006','aaaaaaaa-3333-0000-0000-000000000001','Otro','bad.pdf',
  'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/aaaaaaaa-0000-0000-0000-000000000001/%ZZ.pdf'),
 -- L7: otro proyecto/bucket con el mismo camino: NO se convierte
 ('dddddddd-0000-0000-0000-000000000007','aaaaaaaa-3333-0000-0000-000000000001','Otro','o.pdf',
  'https://otroproyecto.supabase.co/storage/v1/object/public/matriculas/aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-3333-0000-0000-000000000001/1700000000001_Certificado%20de%20Nacimiento.pdf');
