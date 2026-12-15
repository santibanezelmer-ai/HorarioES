# Pruebas de `20261215150000_rendimiento_rls_calificaciones` (PostgreSQL local, sin costo)

La migración reescribe las 2 políticas permisivas de `public.calificaciones`:
`members_select_calificaciones` y `write_calificaciones`. Lo que cambia es cómo se calcula el
permiso, no quién lo tiene.

- Migración: `supabase/migrations/20261215150000_rendimiento_rls_calificaciones.sql`
- Rollback: `supabase/rollback/rendimiento_rls_calificaciones_down.sql`

## Ejecución

```bash
PGHOST=/var/tmp/horarioes-pg/sock PGPORT=54998 PGUSER=postgres \
  PSQL=/usr/lib/postgresql/16/bin/psql pruebas/sql/calificaciones/correr.sh
```

Con `MEDIR=0` se omiten las mediciones. El clúster local se arma igual que en
`pruebas/sql/matricula/LEEME.md`. El script se niega a correr contra hosts remotos.

## Archivos

| Archivo | Qué es |
|---|---|
| `construir.sh` | Arma la réplica: la de matrícula (misma cadena de migraciones), más `01-base.sql`. Verifica `huellas-produccion.txt`. |
| `01-base.sql` | Tablas, índices, triggers, funciones (`private.*`, `c2_rls.*`) y las 23 políticas de `cursos`, `schedule_slots` y `calificaciones`, copiadas del catálogo de producción. |
| `huellas-produccion.txt` | md5 de 24 funciones y 23 políticas de producción (SELECT de solo lectura sobre el catálogo, 2026-12-15). Si una sola difiere, no se prueba nada. |
| `00-utilidades.sql`, `02-datos.sql` | 27 cuentas ficticias en 2 colegios, con todos los roles y los casos límite (lista en la cabecera del archivo). |
| `03-foto.sql` | `pc.foto(cuenta)`: todo lo que la cuenta puede hacer con calificaciones. Ver detalle abajo. |
| `resumen-esperado.txt` | Resumen por cuenta del estado actual, revisado a mano. |
| `04-escala.sql`, `05-medir.sql` | Datos ficticios con el volumen y la forma de producción, más la medición reproducible. |
| `resultados/` | Medición y planes `EXPLAIN ANALYZE` antes y después de la última ejecución. |

`pc.foto(cuenta)` registra, para cada fila y destino:
- si la fila es visible con SELECT;
- si se puede actualizar, borrar o mover a cada combinación de colegio, curso y asignatura;
- si se puede insertar en cada una de las 40 combinaciones.

## Qué se comprueba

1. **Réplica fiel:** funciones y políticas idénticas a producción, por md5.
2. **Permisos idénticos:** la foto de las 27 cuentas es igual línea por línea antes de la
   migración, después de ella y después del rollback. Son 19.358 comportamientos.
3. **Sensibilidad:** 4 mutantes, cada uno un debilitamiento deliberado, y la foto debe detectar los 4:
   - lectura sin exigir rol en el colegio;
   - bloques cruzados leídos sin el RLS del usuario;
   - escritura sin exigir rol en el colegio del perfil;
   - docente que ve todo su colegio.
4. **Guardas:** si la política, una función o el índice único no son los esperados, la migración
   aborta sin cambios. También hay guardas contra la doble aplicación y el doble rollback.
5. **Cambio acotado:** solo cambian las 2 políticas y aparece el esquema `calif_rls`. No cambian
   datos ni las 4 políticas restrictivas (`c1_*`). No se borra ni se crea ninguna política.
6. **Escala de producción:** la huella de acceso de 24 cuentas es igual antes y después. Cubre filas
   visibles, actualizables, borrables y 637 destinos de INSERT.
7. **Rendimiento:** medición antes y después, secuencial y con 8 sesiones simultáneas. Se exige que
   ningún docente supere 200 ms después de la migración.

## Por qué las políticas nuevas son equivalentes

Notación:
- `u` es la cuenta; `K` es el `colegio_id` de la fila.
- `H(K)` = `private.has_any_role(u, K)` = `is_superadmin(u)` ∨ ∃ `user_roles(u, K)`.
- `DO(K)` = `private.is_docente_only(u, K)`.
- `myd(K)` = `private.my_docente_id(u, K)`: la única ficha de `u` en `K`. El índice único
  `docentes_user_id_colegio_unique` garantiza que haya a lo sumo una; la migración lo exige.

### Lectura (`members_select_calificaciones`)

Política original: `H(K) ∧ (¬DO(K) ∨ X)`, donde `X` es «existe un curso visible `c` (`c.id` = curso,
`c.colegio` = K) con `c.prof_jefe = myd(K)`, o existe un bloque visible `s` del curso, de la
asignatura, con `myd(s.colegio)` ∈ {`s.docente`, `s.asistente`}».

**Superadmin.** La política nueva lo acepta en su primera rama. La original da `H` = verdadero y
`DO` = falso, así que también lo acepta.

**Resto de las cuentas.** Para `u` no superadmin, `H(K)` equivale a `K` ∈ `colegios_con_rol()`. Además,
`H(K) ∧ ¬DO(K)` equivale a `K` ∈ `colegios_lectura_total()`. Ambas funciones evalúan las mismas
`private.has_any_role` e `is_docente_only`. Queda probar que `X` equivale a las tres claves:

- **Jefatura:** si `c.prof_jefe = myd(K)` y `H(K)`, la política `members_select_cursos` deja ver `c`.
  Por eso leer `c` sin RLS (`claves_jefatura`) no cambia el resultado.
- **Bloque del mismo colegio** (`s.colegio = c.colegio = K`):
  - `members_select_schedule_slots` deja ver `s`, porque se cumple `H(K)` y `myd(K)` ∈ {docente, asistente}.
  - `members_select_cursos` deja ver `c` por ese mismo bloque.

  Por eso `claves_slot_curso` lee sin RLS.
- **Bloque cruzado** (`s.colegio` ≠ `c.colegio`): no hay garantía de visibilidad.
  `claves_slot_curso_cruzado` es SECURITY INVOKER y lee `cursos` y `schedule_slots` con el RLS del
  usuario, exactamente como la subconsulta original. Solo se ejecuta si la cuenta tiene un bloque
  así; hoy hay 0 en producción.

`X` es un «existe» sobre cursos y bloques. Separar los bloques en «mismo colegio» y «cruzado» es una
disyunción exacta.

### Escritura (`write_calificaciones`, FOR ALL, misma expresión en USING y WITH CHECK)

Política original: `can_edit(K)` ∨ (`K = user_colegio_id(u)` ∧ existe un bloque visible `s` con
`s.colegio = K`, el curso, la asignatura y `myd(K)` ∈ {docente, asistente}).

**`can_edit`.** Para no superadmin, `can_edit(K)` equivale a `K` ∈ `colegios_edicion()`.

**Visibilidad del bloque.** Ese bloque es visible exactamente cuando se cumple `H(K)`. Las otras dos
vías ya implican `H(K)`:
- `c2_reemplazo_horario` exige rol docente en `K`;
- la rama `¬DO` exige `H`.

**Por qué hace falta `K ∈ colegios_con_rol()`.** La política nueva exige
`K = user_colegio_id(u)` ∧ `K` ∈ `colegios_con_rol()` ∧ clave ∈ `claves_slot_propio()`. La condición
`K` ∈ `colegios_con_rol()` es necesaria porque `public.user_colegio_id` acepta como superadmin a
cualquier fila con `role = 'superadmin'`, aunque tenga colegio. `private.is_superadmin` exige
`colegio_id IS NULL`. La cuenta 27 de las pruebas cubre ese caso, y el tercer mutante demuestra que
sin esa condición la escritura se ampliaría.

### Claves de texto

`uuid::text` es canónico y `|` no aparece en un uuid, así que la clave es inyectiva. `asignatura_id`,
`curso_id` y `colegio_id` de calificaciones son NOT NULL. Los bloques sin asignatura se excluyen,
como en el original, donde `NULL = x` nunca es verdadero.

## Observaciones del estado actual (no cambian con la migración)

- **Fila superadmin con colegio** (cuenta 27): una fila `superadmin` con `colegio_id` no nulo cuenta
  como rol cualquiera en ese colegio. Da lectura de todo el colegio, pero no escritura.
- **Asistentes:** pueden insertar notas en el curso y la asignatura de su bloque, igual que el
  docente.
- **Docente en dos colegios:** solo escribe en el colegio de su perfil (`user_colegio_id`), aunque
  lea en ambos.

## Límites de la réplica

- La réplica usa PostgreSQL 16; producción usa 17.6. Los planes pueden diferir en detalles. La
  equivalencia lógica no depende del planificador.
- La tabla `docentes` no es legible para `authenticated` en la réplica. La migración no la lee como
  usuario: solo la lee mediante funciones SECURITY DEFINER.
- md5 de las políticas nuevas en la réplica PG16:
  - `members_select_calificaciones`: `47009c411c7f74de4ee38a89d9f5f7fa`.
  - `write_calificaciones`: `9896e845abddc12c9fb38fa628fe197c`, igual en USING y WITH CHECK.

  Si en producción difieren solo por formato, no afecta. El rollback verifica la estructura, no el
  md5 de las políticas nuevas.

## Equivalencia verificada en producción (solo lectura)

`equivalencia-produccion.sql` corre en una transacción `read only`, por tandas, y no crea nada. Para
cada cuenta real compara:
- las expresiones originales, evaluadas como el usuario y con el RLS real de cursos y bloques;
- las expresiones nuevas, con el contexto calculado igual que las funciones de la migración.

Resultado del 2026-12-15:
- 28 cuentas × 541 destinos × 2 expresiones = **30.296 comparaciones, 0 diferencias**.
- 0 cuentas con bloques cruzados.
- Coincide con los conteos medidos antes con el RLS real: admin 1330, docente 413, docente sin notas 0.

Detalle en `resultados/equivalencia-produccion.txt`.
