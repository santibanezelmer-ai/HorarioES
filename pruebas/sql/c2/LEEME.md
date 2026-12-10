# Pruebas SQL de C2 (anotaciones del docente y reemplazos)

Se ejecutan **solo en un PostgreSQL local** (probado en PG 16). Nunca contra Supabase: el script
crea y borra la base local `c2_prueba` y se niega a correr si `PGHOST` parece Supabase.

```bash
PGHOST=/ruta/al/socket PGPORT=5432 PGUSER=postgres pruebas/sql/c2/correr.sh
# PSQL=/usr/lib/postgresql/16/bin/psql si psql no está en el PATH
```

Termina con `RESULTADO: OK (26 comprobaciones)` o con código 1 y el detalle de cada FALLO.

## Archivos

| Archivo | Contenido |
|---|---|
| `00-replica.sql` | Réplica del esquema: tablas usadas, políticas reales de producción y funciones `public.*` / `private.*` con el **mismo cuerpo byte a byte que producción** (mismo md5 de `prosrc`, verificado con consultas de solo lectura). Datos ficticios (`@x.cl`). |
| `01-datos-c2.sql` | Perfiles de la matriz C2 (docente jefe, titular, asistente, mixtos, gestión, familia, viewer). |
| `02-datos-reemplazos.sql` | Titular T (titular de X1 en Matemática, asistente en X2 en Lenguaje, jefe de X3), X4 ajeno, colegio B con Y1, y los reemplazantes u31–u41. `asignaturas` es `jsonb NOT NULL DEFAULT '{}'`, como en producción. |
| `03-funciones-prueba.sql` | `prueba.perfil`, `prueba.reemp` y `prueba.app`: ejecutan como `authenticated` con el JWT del usuario y revierten todo. |
| `matriz-*-sin06.sql` / `matriz-*-con06.sql` | Matrices con expectativa explícita en **todas** las filas, para el estado actual de producción (01 + 04) y con 06. |
| `consultas-app-*.sql` | Las mismas consultas que hace `/convivencia` (reemplazos, bloques propios y del titular, cursos, alumnos), como cada reemplazante. |
| `correr.sh` | Secuencia completa con guardas, integridad de 07 y reversión hasta el estado inicial. |

## Columnas

- Matriz C2: `veA`/`veB` = anotaciones visibles en los colegios A/B; `propio` = anotar a un alumno
  propio con su curso; `cursoNulo` = sin curso; `ajeno` = alumno de otro curso; `cursoFalso` =
  alumno propio con un curso que **no** es del docente; `otroAutor` = con `registrado_por` ajeno;
  `upd`/`del` = filas que logra modificar o borrar.
- Matriz de reemplazos: alumnos, cursos y bloques del titular visibles; anotaciones visibles de esos
  alumnos; `altaX1` (curso del titular) y `altaX4` (curso ajeno); `upd`/`del` sobre el historial.

## Justificación de cada fila

### Matriz C2 (21 filas)

| Perfil | Sin 06 | Con 06 | Por qué |
|---|---|---|---|
| Docente solo: jefe, titular, asistente, reemplazo vigente | Ve las 10 del colegio, anota a cualquiera; el jefe modifica la suya (`upd=1`) | Ve solo las de sus alumnos (3, 3, 1, 3); anota solo a sus alumnos con curso propio o nulo y autoría propia; `upd=0 del=0` | Decisiones B, C, D y E. |
| Docente solo: reemplazo vencido, rol sin ficha `docentes`, sin cursos | Igual que arriba | Ve 0, no anota | Sin cursos asignados no hay alumnos propios. |
| Docente A + dirección B, activo A | Ve 10, anota a cualquiera | Acotado como docente (ve 1) | En A solo es docente. `cursoFalso` usa un curso que no es suyo. |
| Docente A + dirección B, activo B | Dirección en B | Sin cambios | En B es gestión. |
| Docente + viewer A | Ve 10 | Acotado como docente | El viewer no es rol de gestión (decisión A). |
| Docente A + viewer B | Ve 10 en A | Ve 0 en A | En A solo docente y sin cursos en ese colegio. |
| Docente + inspectoría A, inspectoría, dirección | Ve 10, anota, `upd=0 del=0` | Sin cambios | Gestión; DELETE exige `can_edit` (decisión F). |
| UTP, admin, editor, editor A + viewer B, superadmin | Ve 10 (superadmin también 2 de B), `upd`/`del` = todas | Sin cambios | `can_edit`. |
| Familia (viewer apoderado) | Ve 3 (las de su hijo), no escribe | Sin cambios | C1: `c1_familia_lectura` y `c1_viewer_*`. |
| Viewer de personal | Ve 10, no escribe | Sin cambios | C1: viewer de solo lectura. |

Antes, estas dos últimas filas no tenían expectativa porque C2 no las afecta: solo se comparaban
sin 06 y con 06. Ahora tienen expectativa explícita en ambos estados.

### Matriz de reemplazos (20 filas)

| Perfil | Sin 06 | Con 06 | Por qué |
|---|---|---|---|
| u31 vigente desde hoy, `{}` (DEFAULT real) | No ve alumnos, cursos ni bloques de T; anota a cualquiera | X1, X2, X3 y sus alumnos; anota solo a ellos (`altaX4=RLS`); `upd=0 del=0` | Toda la carga: bloques como titular o asistente y jefatura. |
| u41 vigente solo hoy, `[]` | Igual | Igual que u31 | `[]` también es toda la carga; período inclusivo de un día. |
| u32 vigente hasta hoy, `["<M>"]` | Igual | Solo X1 (sin jefatura) | Filtro por `asignatura_id`. |
| u33 vencido, u34 futuro, u35 de otro colegio, u36 titular de otro colegio, u37 sin titular, u38 asignaturas `["Matemática"]`, u39 titular = él mismo | Igual | Ve 0, no anota | Fuera de período, de colegio o de formato: se cierra por seguridad. |
| u40 docente + inspectoría con reemplazo | No ve alumnos, cursos ni bloques; anota a cualquiera | Sin cambios | Ver «Comportamiento previo de `private.is_docente_only`». 06 no cambia permisos de gestión. |
| Admin, UTP, editor | Todo A; `upd`/`del` = 4 | Sin cambios | `can_edit`. |
| Superadmin | Todo A y B (3 bloques) | Sin cambios | Superadmin global. |
| Inspectoría, dirección | Todo A; `upd=0 del=0` | Sin cambios | Decisión F. |
| Familia | Ve los cursos y bloques, no alumnos ni anotaciones; no escribe | Sin cambios | Comportamiento C1: `c1_familia_lectura` existe en alumnos y docentes, no en cursos ni horario. |
| Viewer de personal | Todo A, no escribe | Sin cambios | C1. |
| Docente titular A2, sin reemplazo | X2 y X4; anota a cualquiera | X2 y X4; ya no anota en X1 (`altaX1=RLS`) | Restricción C2 sobre cursos ajenos (decisión B). |

### Consultas de la pantalla (11 filas)

Sin 06, ningún reemplazante recibe bloques, cursos ni alumnos del titular. Con 06, u31 y u41
reciben los bloques de X1 (M) y X2 (L), los cursos X1, X2 y X3 (jefe T) y sus alumnos; u32 recibe
solo X1. Los demás no reciben nada, aunque `reemplazantes` les muestre su fila (36–40).

## Comportamiento previo de `private.is_docente_only` (no lo cambia C2)

En producción, `private.is_docente_only` (usada por `members_select_*`) **no** excluye
`direccion` ni `inspectoria`, a diferencia de `public.is_docente_only`. Por eso, una cuenta con
docente + dirección o docente + inspectoría en el mismo colegio ve hoy solo los alumnos, cursos,
bloques y fichas de sus propios cursos. En producción hay 0 cuentas en esa situación. 06 no modifica
esta función ni esas políticas: para C2 esa cuenta es gestión (no se restringen sus anotaciones) y
no recibe filas por reemplazo.
