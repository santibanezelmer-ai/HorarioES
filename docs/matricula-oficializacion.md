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
- Los antecedentes que la planilla pide y la postulación no recoge (fono, año de ingreso,
  estudiante nuevo, enfermedad crónica, Ed. Física, carpeta PIE, credencial, movilización,
  ascendencia indígena, proceso judicial, retiro, almuerzo, con quién vive, madre, padre,
  autorizados y autorizaciones) se completan en «Antecedentes». Las listas desplegables son las
  mismas de la planilla.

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
9. **Madre y padre.** Si no se completaron en Antecedentes, se usan los datos del apoderado titular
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

## 4. Corregir una matrícula ya oficializada sin perder el historial

La ficha oficializada sigue sin poder editarse directamente: el trigger lo impide. La corrección es
una acción explícita, en `supabase/migrations/20261210120200_matricula_correcciones.sql`:

- `corregir_matricula_oficializada(matrícula, cambios, motivo)`:
  - la usan quienes pueden oficializar;
  - exige un motivo de 10 a 500 caracteres;
  - acepta solo 33 datos personales, de apoderados y antecedentes. **Nunca** cambia número, colegio,
    período, curso, estado, estudiante vinculado, fecha de aprobación ni quién aprobó;
  - valida el RUN e impide que quede repetido en el período o en la nómina;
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
  - UTP y editor: botón «Correcciones», que solo muestra el historial.
- Una ficha que aún no está oficializada se sigue corrigiendo directamente, como antes.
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

Por eso **no se puede oficializar tal como está**. Hay que corregir ambos RUN; como la ficha aún
está en revisión, se editan directamente.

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
    - Administración: Ficha, Antecedentes, Verificar, Aprobar y oficializar, Observar;
    - UTP y editor: Ficha, Antecedentes, Verificar, Observar;
    - docente: Ficha, Antecedentes, Observar;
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
- `supabase/migrations/20261210120000_matricula_estado_verificada.sql`: agrega el estado
  `verificada`. Va aparte porque un valor nuevo de enum no se puede usar en la misma transacción
  que lo crea.
- `supabase/migrations/20261210120100_matricula_oficializacion.sql`: permisos, verificación,
  oficialización, autorizaciones y protección, con prechecks.
- `supabase/migrations/20261210120200_matricula_correcciones.sql`: corrección auditada.
- `supabase/rollback/matricula_correcciones_down.sql`: rollback de la corrección. Si se revierten
  ambas, se aplica primero este.
- `supabase/rollback/matricula_oficializacion_down.sql`: rollback de la oficialización.
  - Restaura textualmente la función `aprobar_matricula` actual (md5
    `ae98cfee52eaee787ade45af24c6e035`) y la política de inserción original.
  - Las fichas `verificada` vuelven a `en_revision`.
  - Conserva las columnas nuevas, el valor de enum y las autorizaciones (renombradas a
    `matricula_aprobadores_rollback`).

**Aplicación:**
- `src/lib/matricula-revision.ts`: estados, permisos, verificación, revisión previa, búsqueda y
  filtros.
- `src/lib/matricula-plantilla-cuarto.ts` (generado) y `src/lib/matricula-ficha.ts`: plantilla y
  modelo de la ficha, y antecedentes complementarios.
- `src/lib/matricula-correccion.ts`: campos corregibles, diferencias y validación.
- `src/lib/use-permisos-matricula.ts`: permisos según `mis_permisos_matricula`.
- `src/components/matricula/`:
  - `FichaMatriculaPdf.tsx` y `FichaMatriculaVista.tsx`;
  - `VerificacionPanel.tsx`, `AprobadoresDialog.tsx` y `AntecedentesDialog.tsx`;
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
| Rollback de la corrección, rollback de la oficialización y reaplicación (dos veces) | rc=0; el historial se conserva |
| Navegador por perfil (5 perfiles, 14 pasos) | sin errores; 0 peticiones a Supabase |
| Comparación visual con Cuarto.xlsx | ver la sección 3 |

## 8. Pasos para producción (cuando se autorice)

1. Respaldar la base según la sección 9.1.
2. Aplicar `20261210120000_matricula_estado_verificada.sql`.
3. Aplicar `20261210120100_matricula_oficializacion.sql`. Si un precheck falla, la transacción
   completa se revierte.
4. Aplicar `20261210120200_matricula_correcciones.sql`.
5. Desplegar la aplicación de la rama.
6. En Configuración, completar la dirección y el teléfono del establecimiento para el encabezado de
   la ficha.
7. Ficha `e02e0bc7…`:
   - corregir los dos RUN con el documento del estudiante y del apoderado;
   - verificarla (UTP o editor);
   - oficializarla (Administración). Se le asignará el N° 4002 si nadie oficializa antes.
8. Si secretaría o UTP deben oficializar, un admin o Dirección las autoriza en Matrícula →
   «Autorizaciones para oficializar».
9. Rollback, en este orden: `matricula_correcciones_down.sql` y luego
   `matricula_oficializacion_down.sql`.

## 9. Respaldo y recuperación de Supabase

Las tres migraciones no modifican filas existentes: agregan columnas, tablas, funciones, un índice,
un trigger y políticas. Aun así, antes de aplicarlas se toma un respaldo verificable, y otro
inmediatamente antes de cada rollback.

### 9.1 Antes de aplicar

1. **Respaldo de la plataforma.** En el panel de Supabase, Database → Backups: confirmar que existe
   un respaldo diario de hoy o que Point-in-Time Recovery está activo, y anotar la hora exacta
   (UTC) de inicio de la ventana. Si no hay ninguno de los dos, no continuar sin el respaldo
   lógico del paso 2.
2. **Respaldo lógico propio**, desde un equipo con `pg_dump` 15 o superior y la cadena de conexión
   directa del proyecto. La contraseña se ingresa al ejecutar y no se guarda en archivos:
   ```bash
   F=$(date -u +%Y%m%dT%H%MZ)
   # Esquema completo: funciones, políticas, triggers y tipos
   pg_dump "$DB_URL" --schema-only --schema=public --no-owner -f esquema_$F.sql
   # Datos de las tablas que leen o escriben las funciones de matrícula
   pg_dump "$DB_URL" --data-only --no-owner -Fc -f datos_matricula_$F.dump \
     -t public.matriculas -t public.alumnos -t public.change_log \
     -t public.periodos_matricula -t public.cursos -t public.user_roles
   ```
   Guardar ambos archivos fuera del repositorio: contienen datos personales.
3. **Fotografía de control** (consulta de solo lectura; guardar el resultado):
   ```sql
   select (select count(*) from public.matriculas)                       as matriculas,
          (select count(*) from public.alumnos)                          as alumnos,
          (select max(updated_at) from public.matriculas)                as ult_matricula,
          (select md5(string_agg(m::text, '' order by id)) from public.matriculas m) as md5_matriculas,
          (select md5(string_agg(a::text, '' order by id)) from public.alumnos a)    as md5_alumnos,
          (select md5(prosrc) from pg_proc
            where oid = 'public.aprobar_matricula(uuid,uuid,uuid)'::regprocedure)    as md5_aprobar;
   ```
   Valor esperado hoy de `md5_aprobar`: `ae98cfee52eaee787ade45af24c6e035`. Si es otro, detenerse:
   el precheck de la migración 2 también lo rechazará.

### 9.2 Después de aplicar (sin usar la aplicación todavía)

- Repetir la consulta 9.1.3: `matriculas`, `alumnos`, `ult_matricula` y `md5_alumnos` deben ser
  iguales. `md5_matriculas` cambia, porque cada fila gana las columnas nuevas con
  `ficha_complementaria = '{}'`, y `md5_aprobar` cambia por la versión nueva.
- Comprobar que existen `trg_proteger_matricula`, `matricula_aprobadores`, `matricula_correcciones`
  y las funciones `verificar_matricula`, `mis_permisos_matricula` y
  `corregir_matricula_oficializada`.
- Ejecutar `get_advisors` (seguridad) y confirmar que no hay avisos nuevos de RLS.

### 9.3 Recuperación

| Situación | Acción |
|---|---|
| Un precheck falla al aplicar | Nada que hacer: la migración es una sola transacción y no deja cambios. Revisar el mensaje. |
| La aplicación nueva falla, pero los datos están bien | Volver a desplegar la versión anterior en Vercel (Instant Rollback) **y** revertir la base (fila siguiente). Con la base nueva, la aplicación anterior no puede registrar fichas presenciales con «aprobar inmediato» (su opción por defecto), porque el trigger rechaza `curso_asignado_id` al insertar. Por eso la base y la aplicación se publican y se revierten juntas. |
| Hay que quitar las reglas nuevas | 1) `matricula_correcciones_down.sql`. 2) `matricula_oficializacion_down.sql`. 3) Volver a desplegar la aplicación anterior. Cada script verifica su precondición y es una sola transacción. |
| Daño en datos (no esperado) | Restaurar desde el respaldo lógico solo las tablas afectadas (`pg_restore --data-only -t ...` sobre una base de prueba, comparar y luego copiar las filas). Usar la restauración completa o PITR de Supabase solo como último recurso, porque reemplaza toda la base, incluidos los cambios posteriores de Inspectoría y notas. |

Los rollback no borran datos: el historial de correcciones y las autorizaciones se renombran a
`*_rollback`; las columnas nuevas se conservan; las fichas «verificada» vuelven a «en_revision»; las
matrículas ya oficializadas siguen oficializadas. El valor `verificada` queda en el enum: Postgres
no permite quitarlo y la aplicación anterior lo ignora.

Notas:
- `supabase/` está en `.gitignore`: los archivos SQL se agregan con `git add -f`.
- Cuarto.xlsx tiene datos reales de estudiantes: no se incluye en el repositorio. Solo se usa la
  hoja en blanco para generar la plantilla.
- Los cambios de Convivencia siguen aparte, sin commit, en la rama `publicar-c2` del clon
  principal.
