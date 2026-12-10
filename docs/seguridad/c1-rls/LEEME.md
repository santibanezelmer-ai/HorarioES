# C1-RLS · Corrección de acceso del rol viewer familiar

Estado: **preparado, NO ejecutado**. Requiere autorización expresa. Probado solo en una réplica
local de PostgreSQL 16 con políticas que imitan las de producción.

| Archivo | Tipo | Uso |
|---|---|---|
| `03-validacion-solo-lectura.sql` | solo lectura | Ejecutar **antes** (línea base) y **después** de 01; comparar |
| `01-migracion-correctiva.sql` | modifica | Migración en una transacción, con comprobaciones previas y verificación final |
| `02-rollback.sql` | modifica | Deshace 01 por completo |

## Hallazgos y causa

1. **Viewer familiar con lectura de todo el colegio (174 alumnos, 1.185 notas, 2.615 asistencias).**
   Las políticas de lectura deciden por *pertenencia* (`has_any_role` o equivalente: cualquier rol
   del colegio). El código anterior a C1 asignó `viewer`, un rol de personal, a una familia, y con
   eso cumple la condición de pertenencia.
2. **Políticas que fallan con `permission denied for function`.** `public.user_colegio_id`,
   `public.is_superadmin` y `public.has_role` no tienen EXECUTE para `authenticated`. Toda consulta
   desde el navegador sobre una tabla cuya política las usa falla (no devuelve vacío). La aplicación
   lo disimula porque casi todo se lee desde el servidor con service_role.
3. **Escritura potencial (2 matrículas, 1 perfil).** En la réplica, el patrón que reproduce esos números es:
   - una política de modificación de matrículas por correo del apoderado (sus 2 matrículas);
   - la política de «perfil propio».

   Ninguna es una escritura amplia sobre el colegio. En producción se confirma con las filas
   `modifica`/`borra` de 03 antes de aplicar.

## Cambios propuestos (01)

- **Funciones sin EXECUTE: envoltorios, sin exponerlas.**
  - No se concede EXECUTE sobre las funciones de `public`: quedarían invocables por `/rpc` con
    cualquier uuid y revelarían el colegio o los roles de otras cuentas.
  - Se crean `private.c1_user_colegio_id`, `private.c1_is_superadmin` y `private.c1_has_role`
    (SECURITY DEFINER, `search_path=''`, solo delegan).
  - Cada política de `public` que usaba una de las tres pasa a usar su envoltorio. La condición
    no cambia; la migración lo verifica comparando la huella de todas las políticas.
  - `authenticated` recibe EXECUTE solo sobre los envoltorios, sin USAGE sobre `private`. Es el
    mismo patrón que la corrección 4b aplicó en atrasos y retiros.
- **Viewer familiar: 19 políticas RESTRICTIVE de lectura.**
  - Una política RESTRICTIVE se combina con AND con las existentes: solo puede quitar acceso.
  - En el colegio donde la cuenta es viewer familiar, ve:
    - **alumnos**: solo sus estudiantes;
    - **calificaciones, asistencias, anotaciones, atrasos, retiros y eventos_bloque**: solo filas de sus estudiantes;
    - **matrículas y matricula_documentos**: solo las suyas;
    - **invitaciones**: solo las de su correo;
    - **profiles y user_roles**: solo los propios;
    - **intranet**: lo mismo que le entrega el portal;
    - **documento_accesos, change_log, docentes, libro_clases y planificaciones**: nada.
  - «Sus estudiantes» se define con la misma regla que C1 en la aplicación: correo exacto.
- **Viewer sin escritura: 89 políticas RESTRICTIVE.**
  - Abarcan alta, modificación y borrado en 30 tablas académicas y administrativas (en `colegios`, solo modificación y borrado).
  - Se aplican en el colegio donde la cuenta solo tiene `viewer`, sea familia o personal.
  - Excepción: su propio perfil.
- **Lo que no cambia:**
  - datos, cuentas, roles y privilegios de tabla;
  - las políticas existentes, que no se eliminan, salvo la referencia a las funciones;
  - `anon`, `service_role` y storage. Si una política de `storage.objects` usa las funciones, solo
    se informa; ver Riesgos.

### Definiciones (por colegio)

- **Solo viewer:** tiene `viewer` en ese colegio, ningún rol de personal (admin, editor, utp,
  docente, direccion, inspectoria, superadmin) en ese mismo colegio, y no es superadmin en
  ningún colegio. La lista de personal es explícita: un rol nuevo no convierte a nadie en familia.
- **Roles mixtos:** la restricción se calcula por colegio. Una cuenta docente en A y viewer en B
  conserva todo en A; solo en B queda limitada a sus estudiantes.
- **Viewer familiar:** es solo viewer, tiene una relación exacta de apoderado en ese colegio y no
  tiene una invitación `viewer` aceptada para su correo. Es la misma identificación que usa el
  diagnóstico C, que encontró 1 cuenta.
- **Roles no afectados:** admin, editor, utp, docente, direccion, inspectoria y superadmin nunca
  son «solo viewer».

### Salvaguardas de la ejecución

La migración se detiene sin cambiar nada si:
- falta una columna o su tipo no es el esperado;
- falta una de las tres funciones o su firma no coincide;
- alguna tabla no tiene RLS;
- hay una tabla con `alumno_id` legible por `authenticated` que la migración no restringe;
- ya está aplicada;
- `anon` o `authenticated` tienen USAGE sobre `private`, PUBLIC tiene privilegios sobre
  `private` o su dueño no es postgres;
- postgres no tiene EXECUTE sobre las tres funciones o SELECT sobre `auth.users`;
- las tablas que leen las funciones auxiliares tienen FORCE RLS o no son de postgres (riesgo de recursión).

Al final verifica:
- que las políticas previas son idénticas, salvo la referencia a las funciones;
- que se crearon exactamente 108 políticas, todas RESTRICTIVE;
- que ninguna política de `public` depende ya de las tres funciones;
- los permisos de las funciones nuevas, que `private` sigue sin USAGE para anon y authenticated, y
  una llamada de prueba a cada envoltorio.

Además guarda la huella (md5) y el número de políticas previas en el comentario de
`private.c1_user_colegio_id`. El rollback compara contra ese valor y aborta si el resultado no es
idéntico. Si avisa (NOTICE) de otras funciones sin EXECUTE usadas por políticas, esas
dependencias no son de las tres funciones y seguirán fallando: hay que revisarlas aparte.

## Pruebas en la réplica local

| Prueba | Resultado |
|---|---|
| Línea base | 9 políticas fallaban con `permission denied`; la familia veía 4 alumnos (2 ajenos) |
| Familia después | 2 alumnos (sus 2), 0 ajenos en todas las tablas; 2 matrículas; 0 registros administrativos; escritura 0 (salvo su perfil) |
| Escrituras reales de la familia | 0 matrículas, 0 notas, 0 asistencias; el alta de una anotación es rechazada por RLS; 1 perfil (el propio) |
| Admin, editor, docente, superadmin | Escritura idéntica antes y después; la lectura solo cambia donde antes había error |
| Editor | Modifica notas y da de alta anotaciones normalmente |
| Viewer de personal | Sigue leyendo el colegio (4 alumnos); 0 escrituras |
| Cuenta mixta (docente en A, familia en B) | En A ve y escribe igual que un docente (antes daba error); en B solo ve a su hijo (1 de 2) y no escribe |
| Cuenta mixta (editor en A, viewer sin relación familiar en B) | Sin cambios en ningún colegio |
| `authenticated` con USAGE sobre `private` | La migración se detiene sin cambios |
| Rollback sin migración aplicada | Se detiene sin cambios |
| Llamar `private.c1_*` por nombre | `permission denied for schema private` (no expuestas) |
| Rollback | Huella de políticas idéntica a la previa (verificada por el propio script contra la guardada) y validación 03 idéntica a la línea base |
| Segunda aplicación | Se detiene: «la migración parece aplicada» |
| Salvaguardas | Se detiene con una tabla nueva con `alumno_id`, con una columna faltante y con una tabla sin RLS |

## Riesgos

1. **Políticas que vuelven a funcionar.** Las 3 funciones fallaban para `authenticated`. Al
   corregirlo, esas políticas vuelven a aplicarse según su diseño original, y para el personal
   puede aparecer lectura que hoy falla. Las condiciones no cambian, pero hay que revisar en 03
   (antes y después) cada tabla que antes daba error y confirmar que el resultado es el esperado.
2. **Viewer de personal que además es apoderado en el mismo colegio** y no tiene invitación
   aceptada: queda tratado como familia y pierde la lectura institucional en ese colegio. La
   restricción es más estricta, no más amplia. La validación 03 lo mostraría.
   El viewer de personal tampoco puede borrar su propio perfil (sí editarlo).
3. **Storage.** Si una política de `storage.objects` usa las funciones, sigue fallando como hoy. La
   migración lo informa y no lo corrige: esas políticas pertenecen a otro dueño.
4. **Rendimiento.** Las funciones auxiliares se evalúan una vez por consulta (`(select …)`). En
   `matricula_documentos` se evalúa una por fila, porque esa tabla no tiene `colegio_id`. Son
   volúmenes pequeños.
5. **Bloqueos.** `CREATE POLICY` y `ALTER POLICY` toman un bloqueo breve por tabla.
   `lock_timeout` es de 5 s: si una tabla está ocupada, la migración falla y se reintenta.
6. **La solución de raíz es individual:** quitar `viewer` a la cuenta familiar, que no pierde el
   portal (C1). Esta migración es la defensa en profundidad y no reemplaza esa decisión.

## Ejecución (solo con autorización)

1. SQL Editor → HorarioES → rol postgres → pegar **03 completo** → Run → exportar CSV (línea base).
2. Pegar **01 completo** → Run. Debe terminar con «C1-RLS: correcto … Políticas nuevas: 108».
   Si aparece un error, no se aplicó nada.
3. Pegar **03 completo** → Run → exportar CSV. Comparar con la línea base:
   - **Familia:** `ajenos` = 0 y sin «FALLA».
   - **Demás roles:** las mismas cifras de escritura que antes; la lectura cambia solo donde antes había error.
   - **Estructura:** todas las filas en OK. Excepción: «funciones sin EXECUTE» puede quedar en
     REVISAR si hay políticas de storage que usan esas funciones.
4. Probar la aplicación con admin, docente y un apoderado real.
5. Si algo falla: pegar **02 completo** → Run → 03 debe coincidir con la línea base.
