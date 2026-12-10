# Diagnósticos de solo lectura · C1

Dos consultas para revisar producción antes de publicar C1. No son migraciones:
no se aplican con `supabase db push` ni están en `supabase/migrations` (carpeta excluida del repositorio).

| Archivo | Qué responde |
|---|---|
| `A-roles-y-rls-solo-lectura.sql` | Qué políticas RLS, funciones, vistas y disparadores dependen de `app_role` / `user_roles`, y qué política provoca `permission denied for function is_superadmin` |
| `C-permisos-efectivos-viewer-solo-lectura.sql` | Qué puede leer, y qué podría modificar o borrar, la cuenta familiar con rol `viewer`, comparado con una sesión sin roles |

## Por qué son de solo lectura

- La primera sentencia de cada archivo es `set transaction read only;`. Desde ahí PostgreSQL rechaza
  cualquier escritura o cambio de esquema en esa ejecución (comprobado: un borrado falla con
  `cannot execute DELETE in a read-only transaction`).
- No contienen `DROP`, `UPDATE`, `INSERT`, `DELETE`, `ALTER`, `CREATE`, `TRUNCATE`, `GRANT`, `REVOKE` ni `COPY`.
  En el archivo A, el patrón que *busca* esas sentencias dentro del cuerpo de las funciones se escribe
  `[i]nsert` / `[u]pdate`. Es solo texto de búsqueda.
- A solo lee el catálogo (`pg_policy`, `pg_proc`, `pg_depend`, `pg_class`…). No ejecuta funciones de la aplicación.
- C cambia de rol (`set local role authenticated`) y fija variables de sesión (`set_config(..., true)`) solo
  dentro de su propia transacción. Usa un bloque `DO` anónimo, que no crea objetos. Solo cuenta filas y no
  muestra contenido. Si una tabla falla (por ejemplo, por `is_superadmin`), la marca y sigue con las demás.

## Cómo ejecutarlos (cada uno por separado)

1. Supabase → proyecto **HorarioES** → **SQL Editor** → **New query**. Usa una pestaña nueva para cada archivo.
2. En el selector de rol del editor, deja el valor por defecto (**postgres**). No elijas `authenticated` ni `anon`.
3. Copia el archivo **completo** y pégalo. No selecciones solo una parte: si se ejecuta sin la primera
   línea, la transacción deja de ser de solo lectura.
4. Pulsa **Run** una sola vez. El editor muestra el resultado de la última consulta, que es la que importa.
5. Exporta el resultado (**Export → CSV**) o cópialo, y compártelo.
6. Cierra la pestaña y abre otra para el segundo archivo.

El orden recomendado es A y luego C. Los dos se pueden repetir sin efectos.

## Qué revisar

### A — una fila por objeto; columna `banderas`

1. **Fila `control`**: debe decir `current_user=postgres` y `read_only=on`. Si no, repetir con el rol por defecto.
2. **Filas `dependencia de politica` con `SIN_EXECUTE authenticated`**: son las políticas que producen
   `permission denied for function …`. Anotar la tabla, la política y la función.
3. **`membresia`** en funciones como `has_any_role` o `user_colegio_id`, y en políticas: aceptan
   *cualquier* rol del colegio. Hoy esto da acceso institucional al rol `viewer` de la familia, y lo daría
   a un futuro `apoderado`.
4. **`viewer` / `excluye`**: reglas que nombran o excluyen roles concretos (por ejemplo, `can_edit` con `<> 'viewer'`).
5. **`asigna_rol`** en disparadores o funciones: asignaciones automáticas de rol fuera de la aplicación.
6. Las políticas de **`intranet_lecturas`**: las familias marcan lecturas desde el navegador.

### C — una fila por tabla

| Columna | Qué buscar |
|---|---|
| `cuentas_identificadas` | Debe ser **1** (la familia con `viewer`). Si es 0, el resto de columnas del viewer queda vacío. |
| `lectura` = `VE OTROS COLEGIOS` | Exposición fuera de su colegio: **crítico**. |
| `lectura` = `VE ALUMNOS AJENOS` | Lee datos de estudiantes que no son sus 2 hijos (columna `ve_viewer_alumnos_ajenos`). |
| `lectura` = `AMPLIADA POR VIEWER` | El rol `viewer` le da más filas que una sesión sin rol (`ve_viewer` > `ve_sin_rol`). |
| `lectura` = `ESCRITURA POR VIEWER` | Las políticas le permitirían modificar (`modifica_viewer`) o borrar (`borra_viewer`) filas. |
| `lectura` = `NO MEDIBLE` / `error` | Tablas donde la política falla, por ejemplo por `is_superadmin`. Cruzar con las filas `SIN_EXECUTE` de A. |
| `ve_sin_rol` | Debe ser **0** en las tablas institucionales: es lo que verá la familia después de quitarle `viewer`. |

Las tablas más importantes son `alumnos`, `calificaciones`, `asistencias`, `anotaciones`, `atrasos`,
`matriculas`, `docentes`, `profiles`, `user_roles` y `intranet_*`.

## Después

Con los resultados se prepara la autorización final de C1. La cuenta `viewer` de la familia se corrige
de forma individual y solo con aprobación. Si se quiere confirmar que dejó de tener acceso, el
archivo C se vuelve a ejecutar después.
