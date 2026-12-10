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
   `public.is_superadmin`, `public.has_role` y `public.can_edit` no tienen EXECUTE para
   `authenticated` (confirmado en producción con 03). Toda consulta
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
    cualquier uuid y revelarían el colegio, los roles o los permisos de otras cuentas.
  - Se crean `c1_rls.c1_user_colegio_id`, `c1_rls.c1_is_superadmin`, `c1_rls.c1_has_role` y
    `c1_rls.c1_can_edit` (SECURITY DEFINER, `search_path=''`, solo delegan con los mismos
    argumentos en el mismo orden).
  - Cada política de `public` que usaba una de las cuatro pasa a usar su envoltorio. La condición
    no cambia; la migración lo verifica comparando la huella de todas las políticas.
  - **Esquema nuevo y dedicado `c1_rls`**, sin USAGE para anon, authenticated ni PUBLIC: las
    políticas pueden usar sus funciones, pero nadie puede llamarlas por nombre ni por `/rpc`.
  - **`private` no se toca.** En producción `authenticated` tiene USAGE sobre `private`. Retirarlo
    podría romper funciones SECURITY INVOKER o código que hoy usa `private` por nombre, así que la
    migración ni lo exige ni lo cambia. Ese permiso queda como hallazgo aparte.
  - `authenticated` recibe EXECUTE sobre los envoltorios. `anon` recibe en cada envoltorio
    exactamente el EXECUTE que hoy tenga sobre la función original (ni gana ni pierde).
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
- falta una de las cuatro funciones o su firma no coincide;
- alguna tabla no tiene RLS;
- hay una tabla con `alumno_id` legible por `authenticated` que la migración no restringe;
- ya está aplicada;
- ya existe un esquema `c1_rls`;
- postgres no tiene EXECUTE sobre las cuatro funciones o SELECT sobre `auth.users`;
- las tablas que leen las funciones auxiliares tienen FORCE RLS o no son de postgres (riesgo de recursión).

Al final verifica:
- que las políticas previas son idénticas, salvo la referencia a las funciones;
- que se crearon exactamente 108 políticas, todas RESTRICTIVE;
- que ninguna política de `public` depende ya de las cuatro funciones;
- los permisos de las funciones nuevas, que `c1_rls` no tiene USAGE para nadie salvo postgres ni
  otros objetos, y
  una llamada de prueba a cada envoltorio.

Al terminar guarda también una huella de integridad de las 108 políticas c1_* (esquema, tabla,
nombre, comando, RESTRICTIVE, roles, USING y WITH CHECK). Antes de cambiar nada, el rollback
la compara y se detiene sin cambios si alguna política c1_* se modificó, eliminó, agregó o
renombró después de 01.

Además guarda la huella (md5) y el número de políticas previas en el comentario de
`c1_rls.c1_user_colegio_id`. El rollback compara contra ese valor y aborta si el resultado no es
idéntico. Si avisa (NOTICE) de otras funciones sin EXECUTE usadas por políticas, esas
dependencias no son de las cuatro funciones y seguirán fallando: hay que revisarlas aparte.

## Pruebas en la réplica local

| Prueba | Resultado |
|---|---|
| Réplica con el estado real de producción | `can_edit` sin EXECUTE y `authenticated` con USAGE sobre `private` |
| Línea base | 33 políticas de `public` fallaban con `permission denied` (incluidas las de `can_edit`); el editor no podía modificar cursos ni el docente sus notas; la familia veía 4 alumnos (2 ajenos) |
| Después de 01 | 33 referencias actualizadas, 108 políticas nuevas; ninguna política de `public` depende de las cuatro funciones |
| Familia después | 2 alumnos (sus 2), 0 ajenos en todas las tablas; 2 matrículas; 0 registros administrativos; escritura 0 (salvo su perfil) |
| Escrituras reales de la familia | 0 matrículas, 0 notas, 0 asistencias; el alta de una anotación es rechazada por RLS; 1 perfil (el propio) |
| Admin, editor, docente, superadmin | Escritura idéntica antes y después; la lectura solo cambia donde antes había error |
| Editor | Modifica cursos (política con `can_edit`), notas y anotaciones normalmente |
| Viewer de personal | Sigue leyendo el colegio (4 alumnos); 0 escrituras |
| Cuenta mixta (docente en A, familia en B) | En A ve y escribe igual que un docente (antes daba error); en B solo ve a su hijo (1 de 2) y no escribe |
| Cuenta mixta (editor en A, viewer sin relación familiar en B) | Sin cambios en ningún colegio |
| `private` | Mismos permisos antes, después y tras el rollback; una función SECURITY INVOKER que usa `private` por nombre sigue funcionando |
| `anon` con EXECUTE sobre una función original | El envoltorio replica ese EXECUTE; los demás quedan sin él |
| Esquema `c1_rls` ya existente | La migración se detiene sin cambios |
| Objeto ajeno dentro de `c1_rls` | El rollback se detiene sin cambios |
| Política c1_* alterada tras 01 (USING, WITH CHECK, roles, comando, PERMISSIVE, renombrada, eliminada, eliminada + otra agregada) | El rollback se detiene antes de cambiar nada; el estado queda idéntico |
| Política original reescrita por 01 y alterada después | El rollback se detiene en la verificación final y deshace todo; el estado queda idéntico |
| Rollback sin migración aplicada | Se detiene sin cambios |
| Llamar `c1_rls.c1_*` por nombre como authenticated | `permission denied for schema c1_rls` (no expuestas) |
| Rollback | Huella de políticas idéntica a la previa (verificada por el propio script contra la guardada) y validación 03 idéntica a la línea base |
| Segunda aplicación | Se detiene: «la migración parece aplicada» |
| Salvaguardas | Se detiene con una tabla nueva con `alumno_id`, con una columna faltante y con una tabla sin RLS |

## Riesgos

1. **Políticas que vuelven a funcionar.** Las 4 funciones fallaban para `authenticated`. Al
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

## Dependencias que quedan tras 01 (04 y 05)

La validación posterior a 01 en producción mostró tres políticas con funciones sin EXECUTE.

| Política | Función | Diagnóstico |
|---|---|---|
| `public.anotaciones.anotaciones_insert_member` (INSERT) | `public.has_any_role` | **Error real.** PostgreSQL combina todas las políticas de INSERT, así que toda alta de anotaciones de un usuario autenticado falla con `permission denied for function has_any_role`. Afecta a Inspectoría › Convivencia, que inserta desde el navegador. La lectura no se ve afectada. |
| `realtime.messages` · «Tenant-scoped realtime read» | `public.is_superadmin` | **Sin efecto para los usuarios hoy.** Solo se evalúa al usar canales privados de Realtime (Broadcast o Presence con autorización). La aplicación no usa Realtime en ningún punto (no hay `.channel(` ni suscripciones en `src`). Fallaría si alguien la consultara, pero nadie lo hace. |
| `realtime.messages` · «Tenant-scoped realtime write» | `public.is_superadmin` | Igual que la anterior. |

**04 · Corrección acotada de `has_any_role`** (mismo patrón que 01):
- Crea `c1_rls.c1_has_any_role` (SECURITY DEFINER, solo delega) y cambia la referencia en las
  políticas de `public` que usan `public.has_any_role` (en producción, solo
  `anotaciones_insert_member`). No concede EXECUTE sobre la original ni toca `private`, las cuatro
  funciones de 01, las 108 políticas c1_* (lo verifica con la huella de 01) ni Realtime.
- Se detiene si 01 no está aplicada o alterada, si `authenticated` ya tiene EXECUTE o si ninguna
  política la usa.
- **05** la revierte y verifica la restauración exacta. Si se va a revertir todo: **05 antes que
  02**; 02 se detiene si 04 sigue aplicada.

**Realtime: no se corrige en C1.** `realtime.messages` es una tabla gestionada por Supabase y,
mientras la aplicación no use canales privados, la política no se evalúa. Si en el futuro se
usan, la corrección es la misma (envoltorio para `is_superadmin`), pero requiere ser dueño de
la tabla o usar el panel de Supabase, y debe probarse con Realtime real.

Pruebas en la réplica (estado de producción posterior a 01, con `has_any_role` sin EXECUTE y
las dos políticas de Realtime):

| Prueba | Antes de 04 | Después de 04 |
|---|---|---|
| Docente da de alta una anotación en su colegio | Error `has_any_role` | 1 alta |
| Docente da de alta en otro colegio | Error | 0 (aislamiento) |
| Mixto (docente A, familia B): alta en A / en B | Error / Error | 1 / rechazada por `c1_viewer_sin_alta` |
| Familia y viewer de personal: alta | Error | Rechazada por `c1_viewer_sin_alta` |
| `has_any_role` por nombre / `c1_rls.c1_has_any_role` por nombre | Denegado / denegado | Denegado / denegado |
| Mediciones de 03 (familia, mixta, roles: 160 filas) | — | Idénticas; familia con 2 alumnos y 0 ajenos |
| 04 por segunda vez, 04 sin 01, 05 sin 04, 02 con 04 aplicada | — | Se detienen sin cambios |
| 05 con la política alterada | — | Se detiene sin cambios |
| 05 y luego 02 | — | Huellas idénticas a antes de 04 y a antes de 01 |

## Ejecución (solo con autorización)

1. SQL Editor → HorarioES → rol postgres → pegar **03 completo** → Run → exportar CSV (línea base).
2. Pegar **01 completo** → Run. Debe terminar con «C1-RLS: correcto … Políticas nuevas: 108».
   Si aparece un error, no se aplicó nada.
3. Pegar **03 completo** → Run → exportar CSV. Comparar con la línea base:
   - **Familia:** `ajenos` = 0 y sin «FALLA».
   - **Demás roles:** las mismas cifras de escritura que antes; la lectura cambia solo donde antes había error.
   - **Estructura:** todas las filas en OK. Excepción: «funciones sin EXECUTE» queda en INFO si
     solo quedan políticas de realtime/storage, o en REVISAR si queda alguna de public (ver 04).
4. Probar la aplicación con admin, docente y un apoderado real.
5. Si algo falla: pegar **02 completo** → Run → 03 debe coincidir con la línea base.
6. Corrección de `has_any_role` (después de 01): **04 completo** → «C1-RLS 04: correcto …» →
   03 otra vez: la fila de funciones sin EXECUTE debe quedar en «INFO: solo esquemas de
   Supabase». Probar el alta de una anotación en Inspectoría › Convivencia. Reversión: **05**
   (siempre antes que 02).

## C2 · Anotaciones acotadas a los cursos del docente (06 y 07)

Decisiones aprobadas: gestión = admin, direccion, inspectoria, utp, editor; el docente consulta
las anotaciones (con todo su historial) de los alumnos que pertenecen **hoy** a sus cursos
asignados; cuentan profesor jefe (`cursos.prof_jefe_id`) y bloques de horario como titular o
asistente (`schedule_slots.docente_id` / `asistente_id`); el reemplazante recibe los cursos del
titular durante la vigencia del reemplazo (fecha de Chile); el docente puede crear y consultar,
pero no modificar ni eliminar. Dirección e inspectoría conservan sus permisos actuales (DELETE
exige `can_edit` = superadmin, admin, editor o utp); la interfaz oculta el botón cuando RLS no
permite eliminar.

**06-docente-anotaciones.sql** (requiere 01 y 04 aplicadas e intactas):
- Esquema nuevo `c2_rls` sin USAGE para nadie salvo postgres, con 6 funciones SECURITY DEFINER,
  STABLE, `search_path=''`, sin argumentos (se evalúan una vez por consulta):
  `c2_colegios_docente_solo()`, `c2_mis_cursos_docente()`, `c2_mis_alumnos_docente()`,
  `c2_slots_reemplazo()`, `c2_cursos_reemplazo()`, `c2_alumnos_reemplazo()`; y una auxiliar
  IMMUTABLE sin EXECUTE para nadie, `c2_asignaturas_reemplazo(jsonb)`.
- Reemplazos (decisión D), con las columnas reales de `public.reemplazantes`: cuentan solo si la
  cuenta es solo docente en ese colegio, la fila es de su ficha (`docente_id`) y del mismo
  `colegio_id`, tiene `titular_id` del mismo colegio y distinto de él, y la fecha de Chile está
  entre `fecha_inicio` y `fecha_fin` (inclusive). `asignaturas` vacía (`[]`, `{}`) o nula = toda la
  carga del titular (bloques como titular o asistente y su jefatura); lista de UUID = solo los
  bloques de esas asignaturas (sin jefatura); cualquier otro formato = nada.
- 4 políticas RESTRICTIVE en `public.anotaciones` para authenticated:
  `c2_docente_lectura` (SELECT), `c2_docente_alta` (INSERT: alumno propio, `curso_id` nulo o
  propio, `registrado_por` = la cuenta), `c2_docente_sin_modificacion` (UPDATE) y
  `c2_docente_sin_borrado` (DELETE). Fuera de los colegios donde la cuenta es solo docente no
  cambian nada.
- 3 políticas PERMISSIVE de solo lectura para authenticated, que solo añaden filas del reemplazo
  vigente (sin escritura): `c2_reemplazo_alumnos` (`public.alumnos`), `c2_reemplazo_cursos`
  (`public.cursos`) y `c2_reemplazo_horario` (`public.schedule_slots`). Sin ellas el reemplazante
  no ve los alumnos ni puede elegir el curso. No se modifican `members_select_*`.
- No modifica ninguna política existente (verificado con la huella de todas), ni las 108 `c1_*`,
  ni las funciones de `c1_rls`, `private` o `public`. Guarda huellas en el comentario de
  `c2_rls.c2_colegios_docente_solo`.

**07-rollback-docente-anotaciones.sql**: antes de cambiar nada exige que las 7 políticas `c2_*`
coincidan con su huella y que ninguna otra política dependa de `c2_rls`; elimina las 7 políticas,
las 7 funciones y el esquema, y verifica que todas las políticas queden idénticas a las previas
a 06. 05 y 02 se niegan a ejecutarse mientras 06 esté aplicada. Orden de reversión: **07 → 05 → 02**.

### Pruebas en la réplica (PG16, estado de producción: 01 + 04 y políticas reales de anotaciones)

Reproducibles con `pruebas/sql/c2/correr.sh` (réplica local; ver `pruebas/sql/c2/LEEME.md`). Las
funciones `public.*` y `private.*` de la réplica tienen el mismo cuerpo que producción (md5
verificado con consultas de solo lectura).

| Perfil (colegio activo) | Sin 06 (hoy) | Con 06 |
|---|---|---|
| Solo docente (jefe, titular, asistente, reemplazo vigente) | Ve las 6 del colegio, anota a cualquiera, edita las propias | Ve solo sus alumnos; anota solo a sus alumnos con `curso_id` propio o nulo y autoría propia; UPDATE 0, DELETE 0 |
| Solo docente sin cursos / reemplazo vencido / rol sin fila docentes | Igual que arriba | Ve 0, no anota |
| Docente A + dirección B | Activo A: como docente · Activo B: dirección | Activo A: acotado · Activo B: sin cambios |
| Docente + viewer | Ve todo el colegio | Acotado como docente (puede anotar a sus alumnos) |
| Docente + inspectoría, inspectoría, dirección | Ve 6, anota, UPDATE 0, DELETE 0 | Sin cambios |
| Admin, editor, UTP, superadmin | Ve 6, anota, UPDATE 6, DELETE 6 | Sin cambios |
| Familia (viewer apoderado), viewer de personal | C1 | Sin cambios |

Reemplazos (titular T: titular en X1 de Matemática, asistente en X2, jefe de X3; X4 ajeno; colegio B aparte):

| Reemplazo del docente | Sin 06 (hoy) | Con 06 |
|---|---|---|
| Vigente (desde hoy), toda la carga | No ve alumnos, cursos ni bloques de T; anota a cualquiera | Ve X1, X2, X3 y sus alumnos; anota solo a ellos; UPDATE 0, DELETE 0 |
| Vigente (hasta hoy), solo Matemática | Igual | Ve X1 y sus alumnos (sin jefatura) |
| Vencido, futuro, de otro colegio, titular de otro colegio, sin titular, titular = él mismo, asignaturas no válidas | Igual | Ve 0, no anota |
| Docente + inspectoría con reemplazo | Gestión | Sin cambios |

Admin, dirección, inspectoría, UTP, editor, superadmin, familia y viewer: resultados idénticos sin y
con 06. Las consultas reales de la pantalla Convivencia, ejecutadas como cada reemplazante,
devuelven exactamente esos cursos y alumnos.

También: 05 y 02 abortan con 06 aplicada; 06 repetida aborta; 07 aborta sin cambios si una
política `c2_*` fue alterada o si otra política usa `c2_rls`; cadena 01 → 04 → 06 → 07 → 05 → 02
restaura exactamente el estado inicial; 03 da el mismo resultado con y sin 06 salvo la
visibilidad de anotaciones del docente.

### Aplicación (solo con autorización)

1. SQL Editor → HorarioES → rol postgres → **03 completo** → exportar CSV (línea base).
2. **06 completo** → debe terminar con «C2 06: correcto…». Si aparece un error, no se aplicó nada.
3. **03 completo** → comparar: solo cambia la visibilidad de anotaciones de cuentas solo docente.
4. Desplegar la aplicación (módulo Convivencia en `/convivencia`) y probar con un docente con
   cursos, con un reemplazante vigente, con dirección y con admin.
5. Reversión: **07 completo** → «C2 07: correcto». Si también se revierte C1: 05 y luego 02.
