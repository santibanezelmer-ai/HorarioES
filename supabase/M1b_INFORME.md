# M1b y corrección de `aprobar_matricula` — informe y ejecución manual

Matrícula pública segura v7 · rama `ccr-d6671ce5-wn24nf`. Nada de esto se ha ejecutado en producción. Versión 2: incluye la revisión puntual posterior a `d3416fd`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `migrations/20261201120050_aprobar_matricula_autorizada.sql` | Corrige `aprobar_matricula` (independiente de M1b; va antes) |
| `rollback/aprobar_matricula_down.sql` | La revierte sin devolver EXECUTE a `anon` |
| `migrations/20261201120100_fase1b_privacidad_matriculas.sql` | M1b |
| `rollback/fase1b_down.sql` | Revierte lo reversible de M1b sin volver a exponer el bucket |
| `src/lib/portal-matricula.server.ts`, `src/routes/c.$slug.matricula.tsx` | El formulario público deja de ofrecer la subida cuando M1b ya se aplicó, y avisa de cualquier documento que no se pudo adjuntar |
| `tests/test_m1b_aprobar.py` | Prueba estática (AST de PostgreSQL) |
| `tests/semantica/` | Prueba **semántica** sobre PostgreSQL 16 real: réplica mínima de Supabase, M1a real, migraciones reales |
| `tests/comportamiento/` | Prueba de **comportamiento** del código TypeScript real (descarga firmada, secretaría, estado del portal), con el cliente Supabase sustituido |

M1a (`7eac1609…a101c63f`) y M1c no se modificaron.

## Cambios de la revisión puntual (v2)

| # | Hallazgo | Corrección |
|---|---|---|
| R-1 | `aprobar_matricula` llamaba a `public.is_superadmin(v_revisor)`. El repositorio solo tiene su firma (`types.ts`: `is_superadmin(_user_id uuid) → boolean`), no su cuerpo, así que no se puede saber qué considera superadmin | El envoltorio aplica directamente la regla que usa la aplicación (`src/lib/tenant.server.ts`): una fila de `user_roles` con `role = 'superadmin'` y `colegio_id` nulo. Ya no depende de `is_superadmin` |
| R-2 | Las funciones de M1a son `SECURITY INVOKER` y se ejecutan con los privilegios de `service_role`. M1a no le concede sus tablas explícitamente: en Supabase las recibe por los privilegios por defecto del esquema `public`. Si faltara alguno, tras M1b los flujos autorizados fallarían con el bucket ya privado | M1b añade la comprobación **0b**: si `service_role` no tiene exactamente lo que usan los flujos, M1b se detiene sin cambiar nada y nombra cada privilegio que falta |
| R-3 | Después de M1b el formulario público seguía mostrando la subida de archivos, cada subida fallaba en silencio y el apoderado veía «antecedentes enviados exitosamente» | `estadoPortalMatricula` devuelve `documentosEnLinea`, calculado con `bucket_matriculas_privado()` de M1a. Con el bucket privado, el formulario oculta la subida y deriva los documentos a Secretaría. Si alguna subida falla, lo dice en el aviso y en la pantalla final |
| R-4 | Las tres funciones internas de M1b conservaban EXECUTE para `service_role` por los privilegios por defecto de Supabase. Se detectó al ejecutar las consultas de verificación de este informe sobre la base local | También se revocan a `service_role`. El trigger convierte igual, porque no necesita EXECUTE del llamador; está probado con inserciones hechas por `service_role` |

## Vulnerabilidades corregidas

| # | Problema | Corrección |
|---|---|---|
| V-A1 | `aprobar_matricula` ejecutable por `anon` | Sin EXECUTE para `anon` ni `public` |
| V-A2 | Cualquier `authenticated` aprobaba matrículas de cualquier colegio | Exige admin, dirección o UTP en el colegio de la matrícula, o superadmin de plataforma |
| V-A3 | `p_revisor_id` lo decidía el cliente | El revisor es siempre `auth.uid()`; si se envía otro, se rechaza. `service_role` debe indicarlo y se valida |
| V-A4 | Curso de otro colegio | Se exige `cursos.colegio_id` igual al de la matrícula |
| V-A5 | Estado no validado | Solo `solicitada`, `en_revision` u `observada`, con bloqueo de fila |
| V-B1 | Subida anónima al bucket | Política eliminada |
| V-B2 | Lectura de todo el bucket para cualquier autenticado | Política eliminada |
| V-B3 | INSERT abierto en `matricula_documentos` (inyección de enlaces) | Política eliminada y `revoke insert … from anon` |
| V-B4 | Políticas residuales | M1b se detiene si queda alguna que aplique a `matriculas`, o si `storage.objects` no tiene RLS |
| V-C1 | La conversión antigua vaciaba URLs que no podía convertir | Solo convierte si la ruta es válida; si no, la URL se conserva |
| V-C2 | No decodificaba `%XX` (las rutas antiguas tienen espacios y `/`) | Decodificación UTF-8 y comprobación de que el objeto existe |
| V-C3 | Sin registro de la URL original | `matricula_documentos_url_legada` |

## Respuestas a la revisión puntual

### 1. `public.is_superadmin`

- **Lo que hay en el repositorio:**
  - `src/integrations/supabase/types.ts:1804` declara `is_superadmin: { Args: { _user_id: string }; Returns: boolean }`, es decir `public.is_superadmin(_user_id uuid) returns boolean`.
  - `03_intranet_docentes_y_apoderados.sql` la usa como `public.is_superadmin(auth.uid())`.
  - Su **cuerpo no está en ningún archivo**. `types.ts` además se sincronizó a mano (commit `3b2f700`). Por tanto, su comportamiento real (si exige `colegio_id` nulo, si es `SECURITY DEFINER`, etc.) **no es verificable desde aquí**.
- **La regla verificable** es la de la aplicación. `src/lib/tenant.server.ts` (`requireSuperadmin`, `requireAdminOf` y otras dos funciones) define superadmin como `user_roles.role = 'superadmin'` con `colegio_id IS NULL`.
- **Corrección:** el envoltorio aplica esa regla directamente. Probado sobre PostgreSQL:
  - el superadmin de plataforma aprueba en cualquier colegio;
  - una fila `superadmin` ligada a un colegio **no** aprueba en otro.
- **Consulta opcional en producción** (solo lectura, para comparar): `select pg_get_functiondef('public.is_superadmin(uuid)'::regprocedure);`

### 2. `service_role` y `storage.objects`

- **Por qué hace falta:** las funciones de M1a que leen Storage son `SECURITY INVOKER` y las ejecuta `service_role` por RPC. Ninguna escribe en tablas de `storage`. La subida, el movimiento y el borrado los hace la API de Storage, no estas funciones.

| Función | Necesita |
|---|---|
| `identidad_objeto_matricula`, `registrar_documento_postulacion`, `liberar_subida_postulacion`, `reconciliar_reservas`, `auditar_integridad_documentos`, `confirmar_borrados` | `USAGE` en el esquema `storage` y `SELECT` en `storage.objects` |
| `bucket_matriculas_privado` (la usan `emitir_subida_secretaria`, `crear_postulacion_publica` y ahora el portal) | `SELECT` en `storage.buckets` |
| `ruta_legada_valida` y el trigger de M1b | Nada de `service_role`: son `SECURITY DEFINER` y la conversión se ejecuta como `postgres` desde el SQL Editor |

- **Demostrado en PostgreSQL local:**
  - sin `SELECT` en `storage.objects`, `identidad_objeto_matricula` falla con 42501;
  - sin `SELECT` en `storage.buckets`, o sin `USAGE` en `storage`, falla `bucket_matriculas_privado`;
  - sin INSERT, UPDATE ni DELETE en `storage.objects` todo sigue funcionando: basta con `SELECT`.
- **Cómo se comprueba en producción:** la consulta previa nº 5 (abajo), y la comprobación 0b de M1b, que se ejecuta automáticamente.
- **No está verificado en producción:** no tengo acceso a esa base. En Supabase estos privilegios vienen por defecto, pero esta entrega no lo da por hecho: M1b lo comprueba antes de cambiar nada.

### 3. R1 antes de M1b

Probado sobre el estado real tras M1a y la corrección de `aprobar` (base `pre_m1b` en la prueba semántica). Todo lo que usa R1 ya existe y funciona:
- la lectura de `portal_matricula_control`;
- las 12 columnas que lee la descarga firmada, incluidos `colegio_id` y `origen = 'legado'`, rellenados por M1a;
- la inserción en `documento_accesos` con los resultados `url_emitida`, `denegado` e `integridad_fallida`;
- la actualización de `integridad`, permitida por el trigger de M1a;
- la columna `motivo_observacion_publico`;
- `identidad_objeto_matricula` y `bucket_matriculas_privado`.

Dos efectos de la ventana entre desplegar R1 y ejecutar M1b, ambos de **cierre seguro**:
- **Subida de secretaría desactivada:** `emitir_subida_secretaria` responde `documentos_no_disponibles` mientras el bucket siga público. La ficha muestra «La recepción de documentos no está disponible en este momento», sin efectos.
- **Documentos legados sin abrir:** los que solo tienen `archivo_url` no se abren desde la ficha («Disponible después del mantenimiento»), porque R1 ya no muestra la URL pública. Por eso **M1b debe ejecutarse justo después de validar R1**, en la misma sesión.
- **Después de M1b:** las URLs que no se pudieron convertir (externas o que no superan la validación) se conservan en la base, pero la ficha no las abre. Es intencionado: pudieron inyectarse por la antigua política abierta (V-B3). La consulta previa nº 4 dice cuántas son antes de ejecutar.

### 4. Descarga firmada sin acceso entre colegios, y revalidación de secretaría

**Descarga firmada.** Prueba de comportamiento del código real `obtenerUrlDocumentoImpl`, 14 casos. Se deniega y **no se emite URL** cuando:
- el usuario es admin de otro colegio;
- es superadmin sin rol en el colegio (D11);
- es docente;
- es inspectoría y el documento es sensible;
- el colegio del documento no coincide con el de su matrícula;
- la ruta de Storage es de otro colegio, aunque el rol sea válido;
- el token es inválido;
- el documento no existe;
- la integridad está marcada `alterado`;
- el objeto cambió de versión (además se marca `alterado`);
- no se pudo registrar el acceso.

Los intentos denegados quedan en `documento_accesos`. Inspectoría con un documento no sensible sí recibe la URL. Además, tres mutaciones del código (quitar la comprobación de ruta, la de colegio de la matrícula y el filtro de rol por colegio) hacen fallar la prueba: la prueba detecta esas regresiones.

**Secretaría: se revalida dos veces**, probado en PostgreSQL:
1. **Al confirmar** (`reservar_subidas_secretaria`) no se reserva nada si:
   - confirma otro usuario;
   - el emisor perdió el rol;
   - el colegio se desactivó;
   - la autorización venció.
2. **Al registrar** (`registrar_documento_postulacion`), el rol se vuelve a exigir. Si se retiró entre la reserva y el registro, el resultado es `rechazado` y la autorización queda `anulada / rol_revocado`, sin documento.

El usuario siempre sale del token validado por Supabase Auth, nunca del cliente; la prueba de comportamiento lo comprueba. La ruta final siempre está en el colegio de la autorización: lo impone también una restricción `CHECK` de M1a.

**Observación sin corrección (M1a no se modifica):** la reserva de secretaría no vuelve a comprobar el **estado** de la matrícula. Si en las ≤ 2 h de vigencia de la autorización la matrícula pasa a rechazada o retirada, el documento se registra igualmente. Impacto bajo: el documento queda en su colegio, accesible solo a quien ya tenía acceso.

### 5. Portal público sin adjuntos hasta R2: impacto y secuencia

**Impacto real:**
- Los documentos son **opcionales** en el formulario («podrás presentarlos directamente en Secretaría»), así que M1b **no impide matricular**.
- El riesgo era otro (R-3): el apoderado creía haber enviado documentos que se perdían en silencio. Corregido.
- Con esta versión, en cuanto se ejecuta M1b el formulario pasa a decir «presenta los certificados en Secretaría», **sin redesplegar nada**. Secretaría los incorpora desde la ficha («Adjuntar documento»).
- Pendiente de verificar en producción: si el formulario funciona hoy para usuarios sin sesión. Hace `insert().select().single()` sobre `matriculas` (V4), y la consulta previa nº 6 lo dice. Si hoy ya falla, M1b no cambia esa situación.

**Secuencia propuesta**, sin modo mantenimiento ni interrupción de las matrículas:

| Paso | Qué | Efecto en el portal |
|---|---|---|
| 1 | Consultas previas (solo lectura) | Ninguno |
| 2 | Configurar en Vercel `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF` y `SEGUIMIENTO_SALT`; desplegar R1 desde `main`; comprobar `diagnosticoConfiguracion` | Igual que hoy: el bucket sigue público y `documentosEnLinea` es `true` |
| 3 | **En la misma sesión:** ejecutar la migración `…050` y comprobar con un admin y con un docente | Ninguno |
| 4 | **En la misma sesión:** ejecutar M1b | El formulario sigue aceptando solicitudes y pide los documentos en Secretaría. Secretaría ya puede adjuntar y abrir documentos |
| 5 | Avisar a los colegios: hasta R2 los documentos se reciben en Secretaría | — |
| 6 | R2 (fuera de esta etapa) | Vuelve la subida en línea, con autorización individual |

B1 (modo mantenimiento) no hace falta. Sigue disponible como recuperación.

## Matriz de permisos (después de M1b y de la corrección)

| Objeto | anon | authenticated | service_role |
|---|---|---|---|
| Bucket `matriculas` por la API (lectura, subida, borrado) | — | — | Sí (omite RLS) |
| Subida con token firmado | Solo a la ruta del token emitido por el servidor | Ídem | Emite los tokens |
| `storage.objects` / `storage.buckets` (SQL) | Sin políticas de `matriculas` | Sin políticas de `matriculas` | `SELECT` (comprobado por 0b) |
| `matricula_documentos` INSERT | — | Sin cambios en M1b (M1c lo revoca) | Sí |
| `matricula_documentos` UPDATE | — | Solo `estado` y `observacion` (M1a) | Sí; contenido inmutable por trigger |
| `aprobar_matricula(uuid, uuid, uuid)` | — | Sí, con validación interna | Sí, con revisor válido |
| `aprobar_matricula_nucleo` | — | — | — |
| Funciones internas de M1b | — | — | — |
| `matricula_documentos_url_legada` | — | — | Sí |

## Antes de ejecutar (solo lectura)

```sql
-- 1. Definición y dependencias actuales de aprobar_matricula (y, para comparar, is_superadmin)
select pg_get_functiondef('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure);
select pg_get_function_result('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure);
select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where p.prosrc ilike '%aprobar_matricula%' and p.proname <> 'aprobar_matricula';
select pg_get_functiondef('public.is_superadmin(uuid)'::regprocedure);

-- 2. Roles de quienes aprobaron hasta hoy. Si aparecen inspectoria, docente u otros,
--    la corrección les quitará esa capacidad: decidir antes.
select coalesce(r.role::text, '(sin rol en ese colegio)') rol, count(*)
  from public.matriculas m
  left join public.user_roles r on r.user_id = m.revisado_por and r.colegio_id = m.colegio_id
 where m.estado = 'aprobada' group by 1 order by 2 desc;
-- Superadmins de plataforma (pueden aprobar en cualquier colegio)
select user_id from public.user_roles where role = 'superadmin' and colegio_id is null;

-- 3. Políticas de storage.objects (M1b se detiene si alguna aplica a matriculas)
select policyname, cmd, roles, qual, with_check from pg_policies
 where schemaname = 'storage' and tablename = 'objects' order by 1;

-- 4. Documentos y URLs actuales
select count(*) total,
       count(*) filter (where archivo_url like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%') del_bucket,
       count(*) filter (where archivo_url is not null
                          and archivo_url not like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%') otras_urls,
       count(*) filter (where archivo_path is not null) con_ruta
  from public.matricula_documentos;

-- 5. Privilegios de service_role que usan los flujos (todo debe ser true; M1b lo vuelve a comprobar)
select has_schema_privilege('service_role', 'storage', 'USAGE')                          usage_storage,
       has_table_privilege('service_role', 'storage.objects', 'SELECT')                   objects_select,
       has_table_privilege('service_role', 'storage.buckets', 'SELECT')                   buckets_select,
       has_table_privilege('service_role', 'public.matricula_subidas_autorizadas', 'SELECT,INSERT,UPDATE') autorizaciones,
       has_table_privilege('service_role', 'public.matricula_storage_borrados', 'SELECT,INSERT,UPDATE')    borrados,
       has_table_privilege('service_role', 'public.limite_contadores', 'SELECT,INSERT,UPDATE')            limites,
       has_table_privilege('service_role', 'public.cron_ejecuciones', 'SELECT,INSERT,UPDATE')             cron,
       has_table_privilege('service_role', 'public.documento_accesos', 'SELECT,INSERT')                   accesos,
       has_table_privilege('service_role', 'public.portal_matricula_control', 'SELECT')                   portal;

-- 6. ¿El formulario público funciona hoy sin sesión? (V4) Políticas de matriculas para anon,
--    y solicitudes recibidas en los últimos 30 días
select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'matriculas';
select count(*) from public.matriculas where created_at > now() - interval '30 days' and estado = 'solicitada';
```

Si la consulta 5 devuelve algún `false` en tablas de `public`, corregirlo **antes** de M1b concediendo solo lo que falte a `service_role`. Por ejemplo: `grant select, insert, update on public.matricula_subidas_autorizadas to service_role;`. Si falta algo en `storage`, no se puede conceder desde el SQL Editor: es configuración de Supabase.

## Orden de ejecución

1. Consultas previas de arriba.
2. Desplegar R1 con las variables de Vercel y validar `diagnosticoConfiguracion`.
3. SQL Editor: `20261201120050_aprobar_matricula_autorizada.sql` completo. Comprobar que un admin aprueba y un docente no.
4. SQL Editor, **a continuación**: `20261201120100_fase1b_privacidad_matriculas.sql` completo. Ambos archivos van entre `begin` y `commit`: si algo falla, no se aplica nada.
5. Verificaciones de abajo, y abrir el formulario público para confirmar que muestra el aviso de Secretaría.

**No ejecutar M1a** (ya aplicada). **No ejecutar M1c.**

## Verificación después de M1b

```sql
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'matriculas';
-- esperado: public = false, 10485760, los 5 MIME

select policyname, cmd from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
   and (coalesce(qual,'') ilike '%matriculas%' or coalesce(with_check,'') ilike '%matriculas%');
-- esperado: 0 filas

select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'matricula_documentos';
-- esperado: ninguna INSERT/ALL para anon o public

select has_table_privilege('anon', 'public.matricula_documentos', 'INSERT');      -- esperado: false

select p.proname, p.prosecdef,
       has_function_privilege('anon', p.oid, 'EXECUTE') anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') auth,
       has_function_privilege('service_role', p.oid, 'EXECUTE') service
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('aprobar_matricula', 'aprobar_matricula_nucleo', 'decodificar_porcentaje_url',
                     'ruta_legada_valida', 'normalizar_url_legada_documento');
-- esperado: aprobar_matricula (t, f, t, t); el resto (*, f, f, f)

select tgname from pg_trigger where tgrelid = 'public.matricula_documentos'::regclass and not tgisinternal order by 1;
-- esperado: clasificar_documento_matricula, normalizar_url_legada_documento, proteger_documento_matricula

select count(*) convertidas from public.matricula_documentos_url_legada;
select count(*) no_convertidas_del_bucket from public.matricula_documentos
 where archivo_path is null
   and archivo_url like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%';
-- las no convertidas conservan su URL; revisarlas a mano
```

Prueba de rechazo sin sesión, dentro de una transacción que se deshace:

```sql
begin;
set local role anon;
select public.aprobar_matricula(gen_random_uuid(), gen_random_uuid(), null);  -- esperado: permission denied
rollback;
```

## Evidencia obtenida en esta revisión

| Prueba | Qué ejecuta | Resultado |
|---|---|---|
| `tests/semantica/test_semantico_m1b.py` | PostgreSQL 16.15 **local** (solo socket, sin TCP): réplica mínima de Supabase con roles `anon`, `authenticated`, `service_role` y `authenticator`, `auth.uid()` y `auth.role()` como los de Supabase, RLS en `storage.objects` y las 3 políticas antiguas; M1a real; las migraciones reales. Cada caso corre como el rol correspondiente | **85/85** |
| `tests/comportamiento/` | Código TypeScript real; solo se sustituye el cliente Supabase | **24/24** |
| `tests/test_m1b_aprobar.py` | AST | **70/70** |
| `tests/test_aislamiento_origen.py` | AST | OK |
| Controles negativos | La suite SQL falla contra la M1b antigua (`cfbd486`) y contra un envoltorio sin la comprobación de curso; la de comportamiento falla con 3 mutaciones del código de descarga | Detectados |
| `tsc --noEmit` / `vite build` | Repositorio | 0 / 0 |
| `eslint` | Mis cambios no añaden hallazgos. El formulario ya tenía 46 y ahora tiene 45; el total del repositorio pasó de 4160 a 4140 | Sin regresión |
| Paquete del cliente | Busca en el bundle público código o variables de servidor | Ninguno |

Las consultas previas, las de verificación y la prueba sin sesión de este informe se ejecutaron sobre esas bases locales y devuelven lo indicado como «esperado».

La prueba semántica reproduce además las dos vulnerabilidades antes de corregirlas: `anon` aprobaba con un curso de otro colegio, y `anon` subía al bucket.

## Qué sigue sin verificar

- **Producción:** no tengo acceso a esa base, así que no he comprobado los privilegios reales (lo hace la comprobación 0b), las políticas reales de Storage (M1b se detiene si hay otras), el formato real de las URLs legadas ni el cuerpo real de `aprobar_matricula` e `is_superadmin`.
- **La réplica local no es Supabase:** la API de Storage (tokens firmados, `move`, `createSignedUrl`) y PostgREST no se ejecutaron. Las tablas previas se construyeron a partir de `types.ts` y la `aprobar_matricula` original se simuló.
- **El formulario público y la ficha no se probaron en un navegador contra Supabase.** Se probaron el estado del portal (`documentosEnLinea`) y los tipos.
