-- Matriz de reemplazos con 06 aplicada
-- Generado desde la ejecución revisada; cada fila tiene expectativa explícita (ver LEEME.md).
begin; select prueba.reemp('vigente desde hoy · toda la carga','a0000000-0000-0000-0000-000000000031','alumnos=x1a,x2a,x3a cursos=X1,X2,X3 bloquesTitular=2 anot=x1a,x2a,x3a altaX1=OK altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('vigente solo hoy · toda la carga ([])','a0000000-0000-0000-0000-000000000041','alumnos=x1a,x2a,x3a cursos=X1,X2,X3 bloquesTitular=2 anot=x1a,x2a,x3a altaX1=OK altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('vigente hasta hoy · solo asig. M','a0000000-0000-0000-0000-000000000032','alumnos=x1a cursos=X1 bloquesTitular=1 anot=x1a altaX1=OK altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('vencido ayer','a0000000-0000-0000-0000-000000000033','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('futuro (desde mañana)','a0000000-0000-0000-0000-000000000034','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('reemplazo de otro colegio','a0000000-0000-0000-0000-000000000035','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('titular de otro colegio','a0000000-0000-0000-0000-000000000036','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('sin titular','a0000000-0000-0000-0000-000000000037','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('asignaturas formato no válido','a0000000-0000-0000-0000-000000000038','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('titular = él mismo','a0000000-0000-0000-0000-000000000039','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('docente+inspectoría (gestión)','a0000000-0000-0000-0000-000000000040','alumnos=- cursos=- bloquesTitular=0 anot=- altaX1=OK altaX4=OK upd=0 del=0'); rollback;
begin; select prueba.reemp('admin','a0000000-0000-0000-0000-000000000002','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=OK altaX4=OK upd=4 del=4'); rollback;
begin; select prueba.reemp('superadmin','a0000000-0000-0000-0000-000000000005','alumnos=x1a,x2a,x3a,x4a,y1a cursos=X1,X2,X3,X4,Y1 bloquesTitular=3 anot=x1a,x2a,x3a,x4a,y1a altaX1=OK altaX4=OK upd=4 del=4'); rollback;
begin; select prueba.reemp('inspectoria','a0000000-0000-0000-0000-000000000019','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=OK altaX4=OK upd=0 del=0'); rollback;
begin; select prueba.reemp('direccion','a0000000-0000-0000-0000-000000000020','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=OK altaX4=OK upd=0 del=0'); rollback;
begin; select prueba.reemp('utp','a0000000-0000-0000-0000-000000000021','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=OK altaX4=OK upd=4 del=4'); rollback;
begin; select prueba.reemp('editor','a0000000-0000-0000-0000-000000000006','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=OK altaX4=OK upd=4 del=4'); rollback;
begin; select prueba.reemp('familia (viewer apoderado)','a0000000-0000-0000-0000-000000000001','alumnos=- cursos=X1,X2,X3,X4 bloquesTitular=2 anot=- altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('viewer personal','a0000000-0000-0000-0000-000000000004','alumnos=x1a,x2a,x3a,x4a cursos=X1,X2,X3,X4 bloquesTitular=2 anot=x1a,x2a,x3a,x4a altaX1=RLS altaX4=RLS upd=0 del=0'); rollback;
begin; select prueba.reemp('docente titular A2 (sin reemplazo)','a0000000-0000-0000-0000-000000000011','alumnos=x2a,x4a cursos=X2,X4 bloquesTitular=1 anot=x2a,x4a altaX1=RLS altaX4=OK upd=0 del=0'); rollback;
