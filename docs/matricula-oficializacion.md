# Matrícula: permisos, verificación, oficialización y ficha imprimible

Rama local: `matricula-oficializacion` (sin commit). No se aplicó nada en producción.

## 1. Causa del error «No autorizado para aprobar matrículas de este colegio»

Los registros de Supabase muestran un `POST /rest/v1/rpc/aprobar_matricula` → 403 el
2026-12-10 a las 15:20:04. Lo envió un usuario cuyo único rol es `docente` en Colegio Porvenir.

- La función denegó correctamente: solo admin, dirección, utp y superadmin podían aprobar.
- El problema era la pantalla. Mostraba «Aprobar» y la casilla «Aprobar e inscribir de inmediato»
  (marcada por defecto) a todos los usuarios, sin consultar sus permisos.
- La ficha presencial se guardó a las 15:20:00 y la aprobación falló. Por eso quedó una matrícula
  huérfana en `en_revision` (`e02e0bc7…`).

En la misma revisión aparecieron estos agujeros, ya cerrados en la migración:

| Hallazgo (producción) | Corrección |
|---|---|
| La política «Staff can update matriculas» deja que cualquier miembro del colegio cambie `estado`, `numero_matricula`, `alumno_id` y `revisado_por` con un UPDATE directo. Un docente podía «aprobar» sin pasar por la función. | Trigger `trg_proteger_matricula`: las columnas oficiales solo cambian dentro de las funciones. No se puede poner `aprobada` ni `verificada` a mano. Una matrícula oficializada solo pasa a `retirada`, y solo quien puede oficializar. |
| «Public can insert matriculas» (anon y authenticated) permitía insertar fichas ya aprobadas o con número. | Se cambia por `matriculas_insert_personal`: solo personal del colegio, estado inicial y sin datos oficiales. El portal público sigue usando su función de servidor. |
| Número correlativo con MAX+1 sin bloqueo: dos aprobaciones simultáneas podían repetir el número. | Bloqueo `pg_advisory_xact_lock` por colegio y año, más un índice único `(colegio, período, número)`. |
| El duplicado se comparaba por texto (`upper(trim(rut))`), así que `21.333.444-1` y `21333444-1` no se detectaban. | Se compara con `public.normalizar_rut`. |
| Se aprobaban RUN con dígito verificador inválido. | La verificación lo impide. |
| `consultar_seguimiento_matricula` (anon) devolvía nombre, RUN, apoderado y observaciones internas a quien conociera un RUN. La app no la usa. | Se revoca su EXECUTE para anon y authenticated. |
| UTP oficializaba por su rol. | UTP verifica. Oficializa solo si Dirección o Administración la autoriza expresamente. |


## 2. Quién puede hacer qué (validado en la base de datos)

| Acción | Quién |
|---|---|
| Ver fichas, imprimir la ficha | Personal del colegio (RLS existente) |
| Marcar «observada», observaciones internas, antecedentes de fichas no oficializadas | Personal del colegio, salvo quien solo es `viewer` (la política `c1_viewer_sin_modificacion` lo impide y la pantalla ya no le muestra esas acciones) |
| Verificar | Admin, dirección, utp, editor, autorizados y superadmin |
| Rechazar o retirar (no oficializadas) | Quien puede verificar |
| Aprobar y oficializar, y retirar una oficializada | Admin, dirección, superadmin y personas autorizadas expresamente |
| **Corregir datos de una matrícula oficializada** (con motivo, queda historial) | Quien puede oficializar |
| Ver el historial de correcciones | Quien puede verificar |
| Autorizar o revocar a otras personas | Admin, dirección y superadmin del mismo colegio |

Una autorización vale solo si la persona todavía tiene un rol en ese colegio. Cada autorización y
cada revocación quedan en `matricula_aprobadores` (nunca se borran) y en `change_log`.

## 3. Ficha imprimible fiel a Cuarto.xlsx

La ficha ya no es una plantilla genérica: se genera **desde la propia planilla**.

- `scripts/ficha-matricula/generar_plantilla.py` lee la hoja en blanco «16» de Cuarto.xlsx. Esa hoja no
  tiene datos de estudiantes; la planilla con datos reales **no** se guarda en el repositorio.
  Escribe `src/lib/matricula-plantilla-cuarto.ts` con:
  - anchos de las 9 columnas A:I y altos de las 106 filas;
  - rellenos verdes (#34A853), con las celdas combinadas pintadas completas;
  - los 47 bordes horizontales y 69 verticales, como segmentos;
  - los 77 rótulos con su fuente, tamaño, color, alineación y ajuste;
  - el logo (posición y tamaño);
  - las celdas que reciben datos y las 12 casillas de verificación.
- `FichaMatriculaPdf.tsx` dibuja esa grilla a escala 0,83, la misma que usa Excel al ajustar al
  ancho de página. El papel es Carta vertical, con márgenes de 0,25" a los lados y 0,75" arriba y
  abajo, centrado. Cada ficha ocupa 2 páginas.
- Secciones, en el orden de la planilla: encabezado verde (nombre, dirección y teléfono del
  establecimiento, «FICHA MATRICULA ADMISIÓN <año>» y logo), Antecedentes del estudiante, Salud,
  Académicos, Socioeconómicos, Personas autorizadas para retirar, Padres/apoderados/tutor legal
  (madre y padre), Autorizaciones (4 casillas), declaración PEI/RICE/SAE y firmas «Nombre
  apoderado» y «Firma apoderado».
- Los datos del encabezado se toman de Configuración → «Datos para informes de notas». Se agregaron
  los campos «Dirección del establecimiento» y «Teléfono del establecimiento». El logo es el mismo de
  los informes.
- Los antecedentes que la planilla pide y que no tienen columna propia (fono, año de ingreso,
  estudiante nuevo, salud detallada, Ed. Física, carpeta PIE, credencial, movilización, ascendencia
  indígena, proceso judicial, retiro, almuerzo, con quién vive, madre, padre, autorizados y
  autorizaciones) se guardan en `matriculas.datos_ficha`, el modelo de la Ficha Admisión 2026 que
  incorporó el establecimiento (ver sección 10). Se registran en el formulario presencial, en el
  portal público y en «Editar Ficha» («Antecedentes» si la matrícula está oficializada).

### Comparación visual con el original

Para comparar, la planilla original se renderizó con LibreOffice usando su misma configuración:
Carta, ajuste al ancho y área A1:I106. Se compararon la hoja de un estudiante real con su ficha
generada desde los mismos datos (cargados solo en local) y la hoja en blanco con la ficha en blanco.
Las imágenes lado a lado y superpuestas están en las evidencias.

Coincidencia de trazos, con tolerancia de 2 px a 110 ppp:

| Página | Trazos del original presentes en HorarioES | Trazos de HorarioES presentes en el original |
|---|---|---|
| 1 con datos | 90,1 % | 99,2 % |
| 1 en blanco | 89,2 % | 99,3 % |
| 2 con datos (alineada) | 98,1 % | 76,6 % |
| 2 en blanco (alineada) | 98,2 % | 76,2 % |

El 10 % que falta en la página 1 y el 23 % que sobra en la página 2 son la misma barra «Personas
autorizadas». Se movió a propósito de página (ver la diferencia 1).

**Diferencias que quedan, todas intencionales:**

1. **Corte de página.** Excel corta después de la fila 61, dejando la barra «Personas autorizadas»
   sola al pie de la página 1 y su tabla en la página 2. HorarioES corta antes de la fila 61.
2. **Cuadrícula de impresión.** El .xlsx trae «imprimir líneas de cuadrícula» activado, pero la
   hoja la oculta en pantalla. Ese diseño (solo bordes) es el que se reproduce; con la cuadrícula,
   Excel imprimiría además una rejilla gris completa.
3. **Casillas.** Excel y LibreOffice imprimen las casillas de Google Sheets como TRUE/FALSE.
   HorarioES dibuja la casilla, marcada o vacía, como se ve en Google Sheets.
4. **Texto largo.** Excel recorta el texto que no cabe (por ejemplo «IMPEDIMENTO PARA REALIZAR
   EDUCACIÓN FÍ…» o «TIENE CREDENCIAL DE DISCAPA…»). HorarioES reduce la letra hasta que cabe, para
   no perder información.
5. **Franja A5.** La fila verde vacía bajo el encabezado se usa para «CURSO · N° MATRÍCULA» y, si
   corresponde, «FICHA NO OFICIALIZADA».
6. **Pie.** Se agrega una línea pequeña bajo la grilla con la fecha de emisión, el código de
   seguimiento y la página.
7. **A1.** El número de hoja de la planilla («16») no se imprime.
8. **«JUANEB».** La lista de almuerzo usa «JUNAEB». Los rótulos se copian tal cual, incluida la
   errata «SOCIECONÓMICOS».
9. **Madre y padre.** Si no se completaron en la ficha, se usan los datos del apoderado titular
   cuando su parentesco es madre o padre.
10. **Campos que la planilla no tiene** (género, región, previsión, apoderado suplente): no se
    imprimen; siguen en la ficha en pantalla.

Correcciones hechas durante la comparación:
- las celdas combinadas no se pintaban completas: faltaba el verde de las barras y del título;
- los títulos de las filas de 12 pt desaparecían porque react-pdf omite el texto que no cabe;
  ahora desbordan como en Excel;
- el logo ahora respeta el desplazamiento de su ancla;
- la fecha de nacimiento y el año de ingreso van a la derecha, como los números en Excel;
- el establecimiento de procedencia desborda hacia las celdas vacías.

## 4. Corrección auditada (matrículas oficializadas y fichas pendientes)

La ficha oficializada sigue sin poder editarse directamente: el trigger lo impide. La corrección es
una acción explícita, en `supabase/migrations/20261211120200_matricula_correcciones.sql`:

- `corregir_matricula_oficializada(matrícula, cambios, motivo)`:
  - en una matrícula oficializada (aprobada o retirada) la usan quienes pueden oficializar;
  - en una ficha pendiente (solicitada, en revisión, observada o verificada) la usan quienes pueden
    verificar (Administración, Dirección, UTP, editor). Una ficha «verificada» corregida vuelve a
    «en revisión» y debe verificarse otra vez. No toca la nómina, porque aún no hay estudiante
    vinculado;
  - una ficha rechazada no admite correcciones;
  - exige un motivo de 10 a 500 caracteres;
  - acepta solo 33 datos personales, de apoderados y antecedentes. **Nunca** cambia número, colegio,
    período, curso, estado, estudiante vinculado, fecha de aprobación ni quién aprobó;
  - valida el RUN e impide que quede repetido en el período. En una matrícula oficializada también
    impide que coincida con otro estudiante de la nómina; en una ficha pendiente un RUN que ya está
    en la nómina es una rematrícula y la oficialización reutiliza a ese estudiante;
  - registra solo lo que realmente cambia;
  - corrige en la ficha del estudiante (`alumnos`) solo los datos que la oficialización copió allí
    (nombres, apellidos, RUN, fecha de nacimiento, apoderado, teléfono). No crea otro alumno.
- `matricula_correcciones` guarda el antes y el después de la matrícula y del alumno, el motivo, el
  autor y la fecha. Es **solo inserción**:
  - sin permisos de escritura para la API;
  - con un trigger que impide UPDATE y DELETE, incluso al dueño de la tabla;
  - lo lee quien puede verificar.
- Cada corrección queda también en `change_log`.
- En la pantalla:
  - con permiso de oficializar: botón «Corregir datos». Muestra los cambios marcados, el resumen
    «antes → después», el aviso de que también se actualiza la nómina y el historial;
  - UTP y editor: botón «Correcciones», que solo muestra el historial;
  - en una ficha pendiente, quien puede verificar ve «Corrección auditada» (mismo formulario y
    mismo historial). Docente y viewer no lo ven.
- La edición directa de una ficha pendiente sigue existiendo para completar datos, pero **no queda
  auditada campo a campo** (el registro histórico solo anota cambios de estado). Para corregir un
  dato con respaldo documental, como un RUN, se usa la corrección auditada.
- Rollback: `supabase/rollback/matricula_correcciones_down.sql`. Quita la función. No deshace
  correcciones legítimas y conserva el historial como `matricula_correcciones_rollback`, sin acceso
  desde la API.

## 5. Usuarios reales y la matrícula pendiente

Se hizo en una réplica local. En producción solo se ejecutaron consultas de lectura.

La réplica usa los UUID y roles reales de Colegio Porvenir: 4 administración, 2 UTP, 2 editor,
4 docente y 1 viewer. Colegio Porvenir **no tiene usuarios de Dirección**; ese rol se probó con
usuarios ficticios. También trae el período, los cursos, la numeración real (última N° 4001) y los
números de lista del 1° Básico. Los nombres y RUN son seudónimos.

**Estado real de la ficha pendiente `e02e0bc7…`:**
- en revisión, curso 1° Básico, sin alumno ni número;
- **el RUN del estudiante y el del apoderado tienen el dígito verificador incorrecto**: el número
  está bien formado y no son dígitos repetidos;
- no hay nadie en la nómina ni en otras fichas con ese RUN o ese nombre.

Por eso **no se puede oficializar tal como está**. Hay que corregir ambos RUN, exclusivamente con
los valores de los documentos (certificado de nacimiento del estudiante y cédula del apoderado) y
mediante la corrección auditada (sección 8.6).

Resultado en la réplica (41/41 casos):
- **Antes de la migración:** se reproduce el error, «No autorizado para aprobar matrículas de este
  colegio».
- **Permisos de los 13 usuarios reales:**
  - Administración: aprobar, verificar y delegar;
  - UTP y editor: verificar;
  - docente y viewer: nada.
- **Flujo de la ficha pendiente:**
  - docente y viewer no verifican; el editor verifica y la ficha queda rechazada por los dos RUN;
  - administración intenta oficializar y la base de datos lo impide sin cambiar nada;
  - UTP corrige los RUN y verifica, y la ficha queda verificada;
  - docente, UTP sin autorización y editor no oficializan;
  - administración autoriza a una persona de UTP, que entonces puede oficializar, y luego le revoca
    la autorización;
  - administración oficializa: N° 4002, alumno nuevo, número de lista 23. Un segundo intento es
    rechazado;
  - queda un solo alumno con ese RUN (+1 en la nómina) y las otras matrículas del período quedan
    idénticas (md5).
- **Después:** administración corrige el apellido y se actualizan la ficha y la nómina; UTP ve el
  historial y el docente no; el número y el estado no cambian.
- **Prueba en el navegador por perfil** (Playwright, sin conexión a Supabase):
  - mismo recorrido en pantalla, sin errores de página;
  - botones según perfil:
    - Administración: Ficha, Editar Ficha, Verificar, Aprobar y oficializar, Observar;
    - UTP y editor: Ficha, Editar Ficha, Verificar, Observar;
    - docente: Ficha, Editar Ficha, Observar;
    - viewer: solo Ficha.
  - Ya oficializada:
    - Administración: «Corregir datos»;
    - UTP: «Correcciones»;
    - docente: solo Ficha.
  - Si el docente llama la función por la API, queda rechazado.

Hallazgo de datos en producción, solo informativo y no se modificó:
- la matrícula `9971810c…` está aprobada sin número;
- el 1° Básico tiene números de lista repetidos (3 y 12).

## 6. Archivos

**Base de datos (para revisar; no aplicados):**
- `supabase/migrations/20261211120000_matricula_estado_verificada.sql`: agrega el estado
  `verificada`. Va aparte porque un valor nuevo de enum no se puede usar en la misma transacción
  que lo crea.
- `supabase/migrations/20261211120100_matricula_oficializacion.sql`: permisos, verificación,
  oficialización, autorizaciones y protección, con prechecks.
- `supabase/migrations/20261211120200_matricula_correcciones.sql`: corrección auditada de
  matrículas oficializadas y de fichas pendientes.
- `supabase/rollback/matricula_correcciones_down.sql`: rollback de la corrección. Si se revierten
  ambas, se aplica primero este.
- `supabase/rollback/matricula_oficializacion_down.sql`: rollback de la oficialización.
  - Restaura textualmente la función `aprobar_matricula` actual (md5
    `ae98cfee52eaee787ade45af24c6e035`) y la política de inserción original.
  - Las fichas `verificada` vuelven a `en_revision`.
  - Conserva las columnas nuevas, el valor de enum y las autorizaciones (renombradas a
    `matricula_aprobadores_rollback`).

**Publicación y respaldo (`scripts/respaldo/`, ver secciones 8 y 9):**
- `huella.sql`: huella de solo lectura (filas y md5 por tabla, más estructura) para comparar.
- `respaldar_y_verificar.sh`: respaldo externo con la CLI de Supabase y restauración de prueba.
- `instantanea_interna.sql` y `restaurar_instantanea.sql`: copia en la propia base de las tablas
  que toca la publicación, y su restauración por tabla.
- `ventana_inicio.sql` y `ventana_fin.sql`: ventana de mantenimiento de Matrícula.
- `pruebas_post_despliegue.sql`: pruebas por perfil con usuarios reales, todas con ROLLBACK.

**Aplicación:**
- `src/lib/matricula-revision.ts`: estados, permisos, verificación, revisión previa, búsqueda y
  filtros.
- `src/lib/matricula-plantilla-cuarto.ts` (generado) y `src/lib/matricula-ficha.ts`: plantilla y
  traducción de `datos_ficha` a las celdas de la planilla.
- `src/lib/ficha-matricula-datos.ts` (del establecimiento): modelo de la Ficha Admisión 2026
  (`datos_ficha`), cursos Pre-Kínder a 8° y lectura del respaldo antiguo.
- `src/lib/ficha-matricula-pdf.ts` y `src/components/FichaMatriculaSecciones.tsx` (del
  establecimiento): PDF en formato web y secciones del formulario.
- `src/lib/matricula-correccion.ts`: campos corregibles, diferencias y validación.
- `src/lib/use-permisos-matricula.ts`: permisos según `mis_permisos_matricula`.
- `src/components/matricula/`:
  - `FichaMatriculaPdf.tsx` y `FichaMatriculaVista.tsx`;
  - `VerificacionPanel.tsx` y `AprobadoresDialog.tsx`;
  - `CorregirMatriculaDialog.tsx`.
- `src/routes/matricula.tsx` y `src/routes/matricula.$id.tsx`:
  - acciones según permiso, Verificar, Corregir datos y Correcciones;
  - el viewer ya no ve acciones de escritura.
- `src/lib/informes-config.ts` y `src/routes/configuracion.tsx`: dirección y teléfono del
  establecimiento.
- `src/routes/c.$slug.matricula.tsx`, `src/routes/dashboard.tsx` e `institucional/StatusPill.tsx`:
  agregan el estado `verificada`.
- `src/integrations/supabase/types.ts` y `src/lib/matricula.types.ts`: tablas, columnas y funciones
  nuevas.
- `pruebas/matricula-revision.test.tsx`: 61 casos, incluido el PDF real (Carta, 2 páginas por
  ficha). También comprueba que los campos corregibles sean los mismos en la app y en la migración.

## 7. Pruebas finales

| Prueba | Resultado |
|---|---|
| `tsc --noEmit` | sin errores |
| `vite build` | correcto |
| `pruebas/matricula-revision.test.tsx` | 61/61 |
| Regresión: anotaciones-docente, convivencia-permisos, convivencia-reemplazos, informes-notas, informes-pdf, informes-permisos, navegacion, orden-alumnos, portal-publico, recuperacion, periodos-matricula (8/8) y periodos-matricula-server (bun, 9/9) | todas OK |
| SQL, migración 0100 (réplica con datos ficticios) | 75/75 |
| SQL, corrección auditada | 24/24 |
| SQL, usuarios reales de Porvenir y ficha pendiente | 41/41 |
| SQL, corrección auditada de la ficha pendiente (usuarios reales, flujo completo hasta N° 4002) | 21/21 |
| Regresión SQL tras extender la corrección a fichas pendientes | 75/75 idénticos; 24/24 (casos 86 y 92 actualizados al nuevo comportamiento); 41/41 idénticos |
| Respaldo: huella → `pg_dump` → restauración en base vacía → huella | idénticas (38 líneas); un cambio de 1 carácter se detecta |
| Ensayo completo: respaldo, ventana, 3 migraciones, cierre, rollbacks, comparación | solo cambian los objetos previstos (sección 9.2) |
| Instantánea interna: copia, daño simulado, rollbacks y restauración | alumnos idénticos; matrículas idénticas en sus columnas originales |
| Ventana de mantenimiento: bloqueos y reapertura | aprobar, verificar, corregir y editar quedan bloqueados para la aplicación; las migraciones pasan; al cerrar vuelve el estado previo |
| `pruebas_post_despliegue.sql` en réplica de Porvenir | resultados esperados en los 6 perfiles y las 10 negativas; huella sin cambios |
| Navegador: corrección auditada de la ficha pendiente como UTP; docente sin el botón | correcto; 0 errores; 0 peticiones a Supabase |
| Rollback de la corrección, rollback de la oficialización y reaplicación (dos veces) | rc=0; el historial se conserva |
| Navegador por perfil (5 perfiles, 14 pasos) | sin errores; 0 peticiones a Supabase |
| Comparación visual con Cuarto.xlsx | ver la sección 3 |

## 8. Publicación en producción: procedimiento definitivo

Nada de esta sección se ha ejecutado en producción. Cada paso dice quién lo hace, cómo se comprueba
y cuándo detenerse. Si un paso falla, se sigue la sección 9.3 y no se continúa.

### 8.1 Antes del día de publicación

- **Preview de Vercel.** Cada push a `matricula-oficializacion` crea una Preview que usa la base de
  producción. Las Preview del proyecto exigen inicio de sesión en Vercel (SSO, «todas salvo dominios
  propios»). Aun así, cada Preview de esta rama creada antes de las migraciones se cancela en cuanto
  aparece. La del commit `5a37318` se canceló el 10-12-2026.
- **Aviso al personal** de Colegio Porvenir (4 Administración, 2 UTP, 2 editor, 4 docente,
  1 viewer): durante la ventana no podrán registrar, verificar ni oficializar matrículas, y el
  portal público mostrará «mantenimiento».
- **Documentos de la ficha `e02e0bc7…`:** certificado de nacimiento del estudiante y cédula del
  apoderado, en poder de quien hará la corrección.

### 8.2 Ventana de mantenimiento

Fuera del horario escolar; duración estimada 45 a 60 minutos. Se abre con
`scripts/respaldo/ventana_inicio.sql` y se cierra con `scripts/respaldo/ventana_fin.sql`:

- el portal público pasa a «mantenimiento» con un mensaje (interruptor existente
  `portal_matricula_control`); al cerrar vuelve exactamente al modo y mensaje previos;
- un trigger temporal en `matriculas` rechaza INSERT, UPDATE y DELETE hechos con sesiones de la
  aplicación (anon o authenticated), también a través de `aprobar_matricula`, `verificar_matricula`
  y la corrección. Mensaje: «Matrícula en mantenimiento: intente nuevamente en unos minutos»;
- las migraciones y los scripts (rol postgres) no se bloquean; RLS no se toca; no cambia ninguna
  fila de matrículas ni alumnos;
- abrirla dos veces o cerrarla sin abrir falla con un mensaje claro.

Mientras la ventana está abierta, la aplicación anterior y la nueva siguen funcionando para todo lo
demás (horarios, notas, asistencia, Inspectoría).

### 8.3 Paso de la rama a `main` sin Convivencia

`main` avanzó con 7 commits del establecimiento (`6199887..1ac851e`, Ficha Admisión 2026), ya en
producción. Esos commits están **integrados** en `matricula-oficializacion` mediante un merge
(sección 10), así que la rama vuelve a contener a `main` y la publicación sigue siendo un avance
rápido, sin `--force`. Los cambios de Convivencia existen solo como cambios **sin commit** en el
clon principal (rama `publicar-c2`) y no pueden viajar en un push.

```bash
cd /home/user/HorarioES-matricula            # worktree; rama matricula-oficializacion
git fetch origin main matricula-oficializacion
git status --porcelain                       # debe estar vacío
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/matricula-oficializacion)"
git merge-base --is-ancestor origin/main HEAD    # main no avanzó desde 1ac851e: avance rápido
git diff --name-only origin/main HEAD | grep -iE 'convivencia|buscar-alumnos' && echo DETENER
git push origin HEAD:main                    # avance rápido; Vercel despliega producción
```

- Si `main` vuelve a avanzar desde `1ac851e`, **no** se fusiona sin revisión: se detiene y se
  consulta.
- Después se comprueba que `git diff --name-only 1ac851e origin/main` lista solo archivos de
  Matrícula, y que `/home/user/HorarioES` sigue en `publicar-c2` con sus 3 archivos sin commit.

### 8.4 Pruebas después del despliegue

`scripts/respaldo/pruebas_post_despliegue.sql` toma un usuario real de cada rol desde `user_roles` (no
inventa UUID) y cada prueba termina en ROLLBACK, así que no deja cambios. Comprueba:

1. Que están publicados las funciones nuevas y el trigger de protección, y que la ventana está
   cerrada.
2. Los permisos de cada perfil:

   | Perfil | Oficializar | Verificar | Autorizar a otros |
   |---|---|---|---|
   | Administración | sí | sí | sí |
   | Dirección | sí | sí | sí |
   | UTP | no | sí | no |
   | Editor | no | sí | no |
   | Docente | no | no | no |
   | Viewer | no | no | no |

   **Porvenir no tiene usuarios de Dirección**: esa fila sale «sin usuarios». Dirección se validó
   en la réplica con usuarios ficticios. No se crean cuentas ni roles en producción para probarla.
3. Diez intentos que deben fallar:
   - el docente oficializa, verifica, hace un UPDATE directo a «aprobada» o corrige;
   - el editor o UTP oficializan;
   - UTP autoriza a otra persona;
   - el viewer edita;
   - anon inserta una ficha aprobada;
   - anon consulta el seguimiento por RUN.
4. Que UTP verifica sin guardar y que Administración lista las autorizaciones.

A continuación, prueba en pantalla con cuentas reales, hecha por las mismas personas:

- **Administración:**
  - en la lista, ve el filtro «Pendientes», «Ficha en blanco» y «Autorizaciones para oficializar»;
  - abre la ficha pendiente y ve «Corrección auditada», «Verificar» y «Aprobar y oficializar»;
  - descarga el PDF de la ficha, carta de 2 páginas.
- **UTP y editor:**
  - ven «Corrección auditada» y «Verificar»;
  - no ven «Aprobar y oficializar».
- **Docente:**
  - ve Ficha, Editar Ficha (solo fichas pendientes) y Observar;
  - no ve verificar, oficializar ni corregir.
- **Viewer:** solo Ficha.

### 8.5 Lista de operaciones

| # | Operación | Quién | Comprobación / criterio de detención |
|---|---|---|---|
| 1 | Respaldo externo verificado: `bash scripts/respaldo/respaldar_y_verificar.sh <carpeta segura>` | Responsable del proyecto, en su equipo (este entorno no tiene conexión directa a la base) | «RESPALDO VERIFICADO». Si no, detener. |
| 2 | Instantánea interna: `scripts/respaldo/instantanea_interna.sql` | Claude (SQL en producción) | Las 5 tablas «idéntica». |
| 3 | Huella previa: `scripts/respaldo/huella.sql` | Claude | Se guarda para comparar en el paso 6. |
| 4 | Abrir la ventana: `ventana_inicio.sql` | Claude | «Ventana abierta. Portal: mantenimiento». |
| 5 | Migraciones en orden: `20261210120000_ficha_matricula_extendida`, `20261211120000`, `20261211120100`, `20261211120200` | Claude | Cada una termina sin error. Un precheck que falla revierte su transacción completa: detener. |
| 6 | Verificación de la base (9.2): huella, objetos nuevos, `aprobar_matricula`, avisos de seguridad | Claude | Solo cambian los objetos previstos. |
| 7 | Paso a `main` (8.3) y despliegue automático de Vercel | Claude | Deployment de producción READY con el commit esperado; sin errores de ejecución. |
| 8 | Pruebas posteriores (8.4, SQL) | Claude | Todo según lo esperado. Si algo no coincide: rollback (9.3). |
| 9 | Cerrar la ventana: `ventana_fin.sql` | Claude | «Ventana cerrada. Portal: activo». |
| 10 | Prueba en pantalla por perfil (8.4) | Personal de Porvenir | Botones según la tabla. |
| 11 | Configuración → dirección y teléfono del establecimiento | Administración | Aparecen en el encabezado de la ficha. |
| 12 | Ficha `e02e0bc7…`: corrección auditada de los dos RUN | UTP o Administración, con los documentos en la mano | El historial muestra antes y después, motivo y autor. |
| 13 | Verificar la ficha | UTP o editor | Verificación sin errores; estado «Verificada». |
| 14 | Oficializar | Administración | N° 4002 si nadie oficializó antes; un solo alumno con ese RUN; nómina del 1° Básico +1. |
| 15 | Comprobación final (solo lectura) y eliminación de la instantánea interna cuando se dé por cerrada la publicación (con autorización aparte) | Claude | Informe al responsable. |

### 8.6 Ficha pendiente `e02e0bc7…`

- Hoy: en revisión, 1° Básico, sin alumno ni número, con el dígito verificador incorrecto en el
  RUN del estudiante y en el del apoderado. No coincide con nadie de la nómina ni de otras fichas.
- **Los RUN se corrigen exclusivamente con los valores de los documentos** (certificado de
  nacimiento y cédula), **mediante la corrección auditada**: botón «Corrección auditada», motivo
  obligatorio con el documento usado (ejemplo: «RUN del estudiante según certificado de
  nacimiento; RUN del apoderado según cédula»).
- Nadie inventa ni «arregla» el dígito verificador: si el documento no está disponible, la ficha
  queda en revisión.
- La función rechaza un RUN mal formado o repetido en el período. Guarda el antes, el después, el
  motivo y el autor en un historial que no se puede editar ni borrar, y anota la corrección en
  `change_log`.
- No se edita la ficha directamente para este fin, porque esa vía no registra el valor anterior.
- En la réplica con los UUID reales, este mismo flujo dio 21/21:
  - corrección auditada;
  - verificación;
  - nueva corrección que devolvió la ficha a revisión;
  - nueva verificación;
  - oficialización con N° 4002, alumno nuevo, sin duplicados, y las otras fichas intactas.

## 9. Respaldo y recuperación de Supabase

### 9.1 Situación real de los respaldos

- El proyecto `horarioes` está en el **plan Free**. Según la documentación de Supabase, ese plan no
  tiene respaldos automáticos diarios ni recuperación a un punto en el tiempo, que son de los
  planes Pro en adelante. Por eso **no hay un respaldo de plataforma que verificar**: el respaldo
  tiene que ser lógico y hecho por nosotros.
- Este entorno no tiene conexión directa a la base: solo sale HTTPS, y su `pg_dump` es la versión
  16, mientras que producción usa Postgres 17. Por eso el respaldo externo lo ejecuta el responsable
  en su equipo con `respaldar_y_verificar.sh`.
- Alternativa: pasar temporalmente al plan Pro antes de la ventana activa los respaldos diarios.
  No reemplaza la verificación.

### 9.2 Cómo se verifica que el respaldo sirve

`scripts/respaldo/huella.sql` es una única consulta SELECT. No escribe nada y no muestra datos
personales. Para cada tabla de `public` devuelve filas y md5 del contenido, y además una huella de
funciones, políticas, triggers y permisos. La misma huella tomada en producción y en la copia
restaurada debe coincidir línea por línea.

`respaldar_y_verificar.sh` hace todo el ciclo:

1. huella de producción;
2. `supabase db dump` de roles, estructura y datos (procedimiento oficial);
3. nueva huella, para detectar escrituras ocurridas durante el respaldo;
4. restauración en un Supabase local vacío con Postgres 17;
5. huella de la copia restaurada y comparación.

Si no coinciden, termina con error y no se publica.

Qué se probó aquí, en la réplica local:

- huella → `pg_dump` → restauración en una base vacía → huella: idénticas, 38 líneas;
- un cambio de un solo carácter en un nombre se detecta en la tabla correcta;
- respaldo → ventana → 3 migraciones → cierre → rollbacks → comparación con el respaldo:
  - alumnos y el resto de las tablas quedan idénticos;
  - `matriculas` difiere solo por las 4 columnas nuevas que el rollback conserva a propósito;
  - en funciones, solo cambia que anon ya no ejecuta `consultar_seguimiento_matricula`;
  - las tablas renombradas `*_rollback` se excluyen de la huella;
- instantánea interna → daño simulado (5 alumnos borrados y nombres alterados) → rollbacks →
  `restaurar_instantanea.sql`: alumnos idénticos y matrículas idénticas en sus columnas
  originales.

La parte que usa la CLI de Supabase (`db dump` y `supabase start`) no se pudo ejecutar aquí por
falta de conexión y de Docker. Su verificación es el propio resultado del script en el paso 1.

Huella de referencia de producción, tomada el 10-12-2026 a las ~19:40 UTC (solo hashes):
- 38 tablas en `public`;
- `matriculas` 3 filas, `1daf444650de008998bd760e0981f30c`;
- `alumnos` 174 filas, `94781543c41e2ebcfd6c11e1d767a2d4`;
- funciones 50, `63597bb1e808982948be64dc6fbdf786`;
- políticas 222, `9c11b501498cc579bc651967f8264804`.

Las tablas con actividad diaria (asistencia, notas) cambian, así que la huella válida es la del
día de la ventana.

### 9.3 Recuperación

| Situación | Acción |
|---|---|
| Un precheck de una migración falla | No queda ningún cambio, porque cada migración es una transacción. Cerrar la ventana (`ventana_fin.sql`) y revisar. |
| Falla una prueba posterior o el despliegue | 1) Instant Rollback en Vercel al deployment anterior de producción (`dpl_F4JD…`, commit `6199887`). 2) `matricula_correcciones_down.sql`. 3) `matricula_oficializacion_down.sql`. 4) Cerrar la ventana. La base y la aplicación se revierten juntas, porque con la base nueva la aplicación anterior no registra fichas presenciales con «aprobar inmediato». |
| Error de datos (no esperado) | Con la ventana abierta: rollbacks si corresponde y luego `restaurar_instantanea.sql -v tabla=<tabla>` para la tabla afectada; comparar con la huella previa. |
| Pérdida o daño general (no esperado) | Restaurar el respaldo externo en un proyecto nuevo (procedimiento oficial «Backup and Restore using the CLI») o, si se contrató Pro, desde Database → Backups. Afecta a toda la base: último recurso. |

### 9.4 Las cuatro migraciones y sus rollback

| Migración | Qué hace | Rollback | Qué no se deshace, a propósito |
|---|---|---|---|
| `20261210120000_ficha_matricula_extendida` (del establecimiento, sin cambios) | Columna `datos_ficha jsonb not null default '{}'` y `crear_postulacion_publica` que la guarda. | `supabase/rollback/ficha_matricula_extendida_down.sql`, **el último**: exige que 0200 y 0100 ya estén revertidas; copia los `datos_ficha` no vacíos a `matriculas_datos_ficha_rollback`, restaura `crear_postulacion_publica` (md5 `5fa438a5…`, igual al de producción, comprobado en la réplica) y quita la columna. | Los antecedentes no se pierden: quedan en `matriculas_datos_ficha_rollback`, sin acceso desde la API. |
| `20261211120000_matricula_estado_verificada` | Agrega el valor `verificada` al enum `matricula_estado`. | **No tiene.** PostgreSQL no permite quitar un valor de un enum sin reconstruir el tipo y todas las columnas que lo usan. | El valor `verificada` **queda en el enum para siempre**. Es inocuo: tras el rollback 0100 ninguna ficha queda en ese estado, porque las «verificada» vuelven a «en revisión», y la aplicación anterior no lo usa. Comprobado en la réplica: después de ambos rollbacks el enum mantiene `verificada`, sin fichas en ese estado. |
| `20261211120100_matricula_oficializacion` | Permisos, verificación, oficialización con bloqueo, autorizaciones, trigger de protección, política de inserción, revocación de `consultar_seguimiento_matricula`. Copia a `datos_ficha` los antecedentes que versiones anteriores dejaron como bloque `---FICHA_MATRICULA_V2---` en `observaciones_apoderado` (sin tocar ese texto). Prechecks: requiere `datos_ficha`, 0000, el envoltorio actual de `aprobar_matricula` (md5 `ae98…`), `normalizar_rut` y que no haya números de matrícula repetidos. | `supabase/rollback/matricula_oficializacion_down.sql`: restaura `aprobar_matricula` (md5 `ae98…` comprobado) y la política de inserción original; elimina funciones, trigger e índice; las fichas «verificada» vuelven a «en revisión». | Conserva las columnas `verificacion`, `verificado_por` y `verificado_en`, y la copia a `datos_ficha`; renombra `matricula_aprobadores` a `*_rollback`; no devuelve a anon la consulta por RUN; las matrículas oficializadas siguen oficializadas. |
| `20261211120200_matricula_correcciones` | Corrección auditada (oficializadas y pendientes) e historial inmutable. Precheck: requiere 0100. | `supabase/rollback/matricula_correcciones_down.sql`: elimina la función, la política y el trigger. **Se ejecuta antes** del rollback 0100, porque este borra el esquema `matricula_priv` del que depende la política del historial. | No deshace correcciones hechas; el historial se renombra a `matricula_correcciones_rollback`, sin acceso desde la API. |

Notas:
- `supabase/` está en `.gitignore`: los archivos SQL se agregan con `git add -f`.
- Cuarto.xlsx tiene datos reales de estudiantes: no se incluye en el repositorio. Solo se usa la
  hoja en blanco para generar la plantilla.
- Los cambios de Convivencia siguen aparte, sin commit, en la rama `publicar-c2` del clon
  principal.

## 10. Integración con la Ficha Admisión 2026 del establecimiento (merge de `main`)

### 10.1 Qué publicó el establecimiento (`6199887..1ac851e`)

| Commit | Cambio |
|---|---|
| `f8f8478` | Planilla Admisión 2026: salud detallada, académicos, socioeconómicos, retiro, padres, autorizaciones. |
| `cbc7ccc` | Formulario en 7 secciones visibles y edición completa de la ficha. |
| `bfa7107` | Exportación del libro de matrícula con todas las columnas de la ficha. |
| `baff28f`, `d16d48f` | Preguntas Sí/No explícitas (PIE, salud) con su detalle. |
| `eae3cc4` | «Exportar PDF» dentro del formulario (`ficha-matricula-pdf.ts`). |
| `1ac851e` | Lista de cursos Pre-Kínder, Kínder y 1° a 8°, enlazada al curso real cuando existe. |

Migración `20261210120000_ficha_matricula_extendida.sql`: columna `datos_ficha` y
`crear_postulacion_publica` que la guarda. **No estaba aplicada en producción** (comprobado solo
lectura el 11-12-2026): mientras tanto, la aplicación guardaba la ficha como bloque
`---FICHA_MATRICULA_V2---` al final de `observaciones_apoderado` (0 filas con ese bloque en
producción a esa fecha).

### 10.2 Un solo documento oficial

Cuarto.xlsx es la «FICHA MATRICULA ADMISIÓN 2026» de Escuela Estación Nuevo Porvenir: el mismo
documento que reproduce el formulario del establecimiento. Hay un solo documento con varias
presentaciones. Por eso hay **un solo modelo de datos** (`datos_ficha`, estructura
`FichaMatriculaExtendidaSchema` del establecimiento, sin cambios) y se conservan **todas** las
salidas impresas, sin eliminar ninguna hasta que el establecimiento confirme cuál usa:

- **«Imprimir Ficha Oficial»** (establecimiento): bloque `#ficha-matricula-print` de la página de
  detalle, impreso con `printFit`. Se conserva tal cual; solo se añadió en `styles.css` la regla de
  impresión que lo hace visible (la regla global `body * { visibility: hidden }` lo dejaba en blanco
  también en `main`) y lo imprime en A4 vertical con fondo blanco (página con nombre `hoja-vertical`,
  solo cuando `printFit` pide orientación vertical).
- **«Exportar PDF»** (formulario presencial, editor y portal; establecimiento):
  `ficha-matricula-pdf.ts`, sin cambios.
- **«Ficha: imprimir / PDF»** (rama): planilla fiel a la hoja Excel (Carta, 2 páginas,
  `FichaMatriculaPdf`), que lee `datos_ficha` mediante el adaptador `antecedentesPlanilla`. Sobre
  «NOMBRE APODERADO» imprime el nombre y RUN del apoderado titular (celda `B104`, que la hoja Excel
  deja para escribir a mano).

### 10.3 Decisiones de la unificación

Regla: una arquitectura, una fuente de datos y todas las funcionalidades del establecimiento
conservadas. Donde chocaban, se integraron las dos metas; no se eliminó ninguna funcionalidad.

| Tema | Establecimiento | Rama de oficialización | Solución única |
|---|---|---|---|
| Antecedentes | `datos_ficha` (+ respaldo en observaciones) | `ficha_complementaria` (nunca publicada) | `datos_ficha`. `ficha_complementaria` se eliminó de la migración y `AntecedentesDialog` (editor duplicado de la rama) se retiró; la planilla lee `datos_ficha` con un adaptador. |
| Editor | «Editar Ficha» con sus 7 secciones y «Exportar PDF» | «Antecedentes» según permiso | «Editar Ficha» del establecimiento, con su nombre y secciones. Visible para quien puede escribir (no viewer); en oficializadas solo para quien verifica y **solo guarda antecedentes**: un cambio de previsión, PIE, procedencia, repitencia, salud declarada o comentario se rechaza con aviso y remite a «Corregir datos» (auditado). Solo envía lo que la persona cambió. |
| Ficha presencial | 7 secciones, catálogo de cursos, casilla «Aprobar e Inscribir de Inmediato» **marcada por defecto**, estado «solicitada» si no se aprueba | Inserta en revisión y oficializa con el RPC seguro | Formulario, catálogo, casilla marcada por defecto y textos del establecimiento. La casilla se muestra a quien puede oficializar; con ella la ficha entra «en revisión» y se oficializa con `aprobar_matricula` seguro (verificación previa). Sin ella, o sin permiso, queda «solicitada». Si la verificación encuentra faltantes o el curso no existe aún, la ficha **queda guardada** y se explica por qué no se oficializó. El curso asignado lo fija la oficialización (la base no permite enviarlo al insertar). |
| Respaldo en observaciones | Escribía siempre el bloque además de `datos_ficha` | — | Se conserva como **compatibilidad**: si la base aún no tiene `datos_ficha` (antes de las migraciones), el formulario, el editor y el portal guardan la ficha en el bloque, como en `main`. Con la columna, se guarda solo en `datos_ficha` (una fuente). El bloque se sigue leyendo y la migración 0100 lo copia a `datos_ficha` sin borrar `observaciones`. El comentario del portal mantiene el límite de 8000 caracteres del establecimiento. |
| Libro de Matrícula | «Exportar libro (Excel)» con 57 columnas; exporta la lista visible, «Todos los estados» por defecto | Filtros con «Pendientes» por defecto | Exportación sin cambios. El filtro vuelve a «Todos los estados» por defecto para que el libro salga completo; «Pendientes» sigue disponible. |
| Aprobación | `aprobar_matricula(…, p_revisor_id)` | Verificación + oficialización con bloqueo | Un solo flujo: el de la rama, llamado desde la casilla del establecimiento. |
| Versiones de migración | `20261210120000` | `20261210120000/0100/0200` (choque) | Del establecimiento queda `20261210120000` sin cambios; las de la rama pasan a `20261211120000/0100/0200`. |

### 10.4 Pruebas de la integración

- SQL en réplica (4 migraciones en el orden nuevo): permisos 75/75, correcciones, Porvenir 41/41 y
  ficha pendiente 21/21 con resultados idénticos a los previos; integración 23/23 (portal con
  `datos_ficha`, edición por rol, verificación, oficializada, copia del respaldo, bloque incompleto).
- Cadena de rollback 0200 → 0100 → 0000 → ficha extendida y nueva aplicación: sin errores; el
  rollback de la ficha extendida rechaza ejecutarse antes de tiempo.
- Base sin migraciones (como producción hoy): fichas presenciales, «Editar Ficha» y portal guardan
  en el respaldo; al aplicar las 4 migraciones, el respaldo se copia a `datos_ficha` (2 de 2) con
  `observaciones` idéntico (md5).
- Unitarias de Matrícula 65/65 (incluye catálogo, respaldo y límite de 8000) y del resto de
  módulos; TypeScript y build de producción.
- Navegador (réplica), funcionalidades del establecimiento: 7 secciones, catálogo de 10 cursos,
  Sí/No con detalle, «Exportar PDF» (formulario, editor y portal), «Matricular y Oficializar»
  (ficha completa → N° correlativo y alumno en la nómina; incompleta → en revisión con aviso),
  curso sin registro, «Guardar Solicitud» del docente, «Exportar libro (Excel)» con todas las
  fichas, «Imprimir Ficha Oficial», «Editar Ficha» y portal público de 7 pasos con envío.
  Permisos: docente edita una ficha pendiente; viewer sin edición; UTP no puede cambiar la
  previsión de una oficializada y sí sus antecedentes. Sin errores de página ni llamadas a
  Supabase real.
