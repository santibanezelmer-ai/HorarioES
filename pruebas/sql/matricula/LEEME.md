# Pruebas locales de matrícula (PostgreSQL local, sin costo)

Réplica local de las tablas, funciones, triggers y políticas RLS de matrícula de producción.
Sirve para probar las migraciones `20261214174847` (ya aplicada en producción) y
`20261215120000` (aplicada en producción el 2026-12-14) y `20261215130000`, con sus rollbacks en
`supabase/rollback/`. No usa ramas de Supabase ni producción.

## Requisitos y ejecución

Se necesita PostgreSQL 16 local (servidor + `psql`). Ejemplo con un clúster desechable:

```bash
PGB=/usr/lib/postgresql/16/bin
mkdir -p /var/tmp/horarioes-pg && chown postgres /var/tmp/horarioes-pg
su postgres -c "$PGB/initdb -D /var/tmp/horarioes-pg/data -A trust"
mkdir -p /var/tmp/horarioes-pg/sock && chown postgres /var/tmp/horarioes-pg/sock
su postgres -c "$PGB/pg_ctl -D /var/tmp/horarioes-pg/data -o '-k /var/tmp/horarioes-pg/sock -p 54998 -c listen_addresses=' -l /var/tmp/horarioes-pg/log start"
PGHOST=/var/tmp/horarioes-pg/sock PGPORT=54998 PGUSER=postgres pruebas/sql/matricula/correr.sh
```

El script se niega a correr contra hosts que no parezcan locales y reconstruye la base
`matricula_prueba` en cada ejecución. Termina con `RESULTADO: OK (n comprobaciones)` o con la
lista de fallos y código de salida distinto de cero.

## Qué hace

1. `00-base.sql`: roles `anon`/`authenticated`/`service_role`, esquema `auth` mínimo
   (`auth.uid()` lee `request.jwt.claims` como en Supabase), enums, tablas y funciones previas.
2. Carga las funciones `c1_rls` desde `docs/seguridad/c1-rls/` y la cadena **real** de
   migraciones del repositorio (050, 120000, 120100, 120200), luego `02-politicas.sql`
   (políticas copiadas de producción) y `20261214174847`.
3. Compara huellas con producción: `md5(prosrc)` de 39 funciones (`huellas-produccion.txt`) y
   las políticas de `matriculas`, `matricula_correcciones` y `matricula_aprobadores`
   (`huellas-politicas-produccion.txt`). Esas huellas se obtuvieron con SELECT de solo lectura
   sobre el catálogo de producción; no se leyeron ni modificaron datos.
4. Carga datos ficticios (`03-datos.sql`: colegios A y B, admin, dirección, UTP, docentes,
   familia, cuenta sin rol, superadmin, ex-docente) y utilidades (`04-prueba.sql`).
5. Matrices: `12-comun.sql` (roles, permisos, aislamiento entre colegios y familias, flujo
   observar → verificar → aprobar), `10-antes.sql` (documenta el hallazgo G en el estado actual)
   y `11-despues.sql` (G corregido; el docente corrige y reenvía su ficha observada; límites).
6. Migración `20261215120000`: guarda que aborta sin cambios si hay perfiles con colegio sin rol,
   aplicación, guarda de doble aplicación, verificación de que no altera políticas.
7. Rollback: huella completa (funciones, permisos, políticas, triggers y tablas) igual al estado
   inicial, md5 iguales a producción, guarda de doble rollback, matrices otra vez y reaplicación con
   la misma huella.
8. Migración `20261215130000` (asignación de fichas a docentes para ver e imprimir): guardas,
   aplicación, verificación de que solo cambia lo previsto, `13-asignacion.sql` (el docente
   asignado ve, abre e imprime solo sus fichas y el curso de ellas; no edita, no verifica, no
   oficializa; nadie más gana acceso; docente sin cuenta; integridad entre colegios), rollback y
   reaplicación.

Cada sesión de usuario se simula con `set local role authenticated` y
`set_config('request.jwt.claims', …)`, igual que PostgREST.

## Qué no cubre (y cómo validarlo sin costo)

| No reproducible aquí | Validación gratuita |
|---|---|
| Envío y confirmación de correos de Supabase Auth (GoTrue) | Pruebas unitarias con dobles (`pruebas/vinculacion.test.ts`, `pruebas/correo.test.ts`); comprobación manual con una cuenta propia tras el despliegue autorizado |
| PostgREST/GoTrue reales (traducción HTTP → SQL) | `supabase start` local con Docker (gratuito) si se dispone de Docker |
| Storage | No lo toca esta migración |
| Políticas C2 | Arnés propio en `pruebas/sql/c2` |
| Políticas docentes específicas de `alumnos`/`cursos` | Simplificadas en `02-politicas.sql` (documentado allí); no las modifica la migración |
| Interfaz completa contra backend real | Revisión manual en Preview con variables de entorno de un proyecto local o de pruebas |
