# M1b y corrección de `aprobar_matricula` — informe y ejecución manual

Matrícula pública segura v7 · rama `ccr-d6671ce5-wn24nf`. Nada de esto se ha ejecutado en producción.

## Archivos

| Archivo | Qué hace |
|---|---|
| `migrations/20261201120050_aprobar_matricula_autorizada.sql` | Corrige `aprobar_matricula` (nuevo, independiente de M1b) |
| `rollback/aprobar_matricula_down.sql` | Revierte lo anterior sin devolver EXECUTE a `anon` |
| `migrations/20261201120100_fase1b_privacidad_matriculas.sql` | M1b corregido |
| `rollback/fase1b_down.sql` | Revierte lo reversible de M1b sin volver a exponer el bucket |
| `tests/test_m1b_aprobar.py` | Prueba estática (AST de PostgreSQL) de los cuatro archivos |

M1a (`7eac1609…a101c63f`) y M1c no se modificaron.

## Vulnerabilidades encontradas y corregidas

| # | Problema | Corrección |
|---|---|---|
| V-A1 | `aprobar_matricula` ejecutable por `anon` | Sin EXECUTE para `anon` ni `public` |
| V-A2 | Cualquier `authenticated` podía aprobar matrículas de cualquier colegio | Exige rol admin, dirección o UTP en el colegio de la matrícula (o superadmin) |
| V-A3 | `p_revisor_id` lo decidía el cliente | El revisor es siempre `auth.uid()`; si se envía otro, se rechaza. `service_role` debe indicarlo y se valida |
| V-A4 | Curso de otro colegio | Se exige `cursos.colegio_id` igual al de la matrícula |
| V-A5 | Estado no validado | Solo `solicitada`, `en_revision` u `observada`, con bloqueo de fila |
| V-B1 | `Public can upload to matriculas`: INSERT anónimo sin condiciones | Eliminada en M1b (en la v7 estaba para M1c) |
| V-B2 | `Staff can view matriculas files`: lectura de cualquier autenticado | Eliminada |
| V-B3 | `Public can insert matricula_documentos` (`WITH CHECK true`) | Eliminada en M1b, más `revoke insert … from anon` |
| V-B4 | Políticas residuales o sin `bucket_id` podrían seguir aplicando | M1b se detiene si queda alguna, o si `storage.objects` no tiene RLS |
| V-C1 | La conversión vaciaba `archivo_url` aunque no pudiera convertir | Solo se vacía si hay ruta válida; si no, la fila queda intacta |
| V-C2 | La conversión no decodificaba la URL: `getPublicUrl` aplica `encodeURI` y las rutas antiguas tienen espacios, así que se habrían creado rutas incorrectas | Decodificación UTF-8 de `%XX` y exigencia de que el objeto exista en `storage.objects` |
| V-C3 | Sin registro de la URL original | Tabla `matricula_documentos_url_legada` |
| V-D1 | Secretaría no tenía endpoint de subida: las funciones SQL de M1a existían, pero no el servidor | `incorporarDocumentoSecretaria` y `confirmarDocumentoSecretaria`, más interfaz en la ficha |

## Matriz de permisos después de M1b y de la corrección

| Objeto | anon | authenticated | service_role |
|---|---|---|---|
| Bucket `matriculas` (lectura, subida y borrado por API) | — | — | Sí (omite RLS) |
| Subida con token firmado | Solo a la ruta del token (emitido por el servidor) | Ídem | Emite los tokens |
| `matricula_documentos` INSERT | — | Sin cambios en M1b (M1c lo revoca) | Sí |
| `matricula_documentos` UPDATE | — | Solo `estado` y `observacion` (M1a) | Sí; contenido inmutable por trigger |
| `aprobar_matricula(uuid, uuid, uuid)` | — | Sí, con validación interna | Sí, exige revisor válido |
| `aprobar_matricula_nucleo` | — | — | — (solo el propietario) |
| `decodificar_porcentaje_url`, `ruta_legada_valida`, `normalizar_url_legada_documento` | — | — | — (internas) |
| `matricula_documentos_url_legada` | — | — | Sí |
| Funciones de M1a | — | — | Sí |

## Flujos

**Subida pública autorizada (R2, todavía sin desplegar).** El servidor crea la postulación y una autorización por documento (`crear_postulacion_publica`). Luego emite `createSignedUploadUrl` sin upsert. El navegador sube solo a esa ruta. Al confirmar: reserva (`origen = 'postulacion_publica'`), mueve el archivo a una ruta final, lee la identidad, descarga y valida firma, tamaño y SHA-256, y registra con `p_origen = 'postulacion_publica'`. **Mientras R2 no esté desplegado, el portal público no puede adjuntar documentos**: M1b elimina la subida anónima. Según V4, el formulario antiguo probablemente ya no funcionaba sin sesión.

**Subida de secretaría (código en la rama).**
1. `incorporarDocumentoSecretaria`: valida la sesión con `auth.getUser`.
2. `emitir_subida_secretaria`: comprueba rol en el colegio, que inspectoría solo suba documentos no sensibles, que la matrícula no esté en borrador, el tope de documentos y el bucket privado.
3. El servidor emite el token firmado.
4. El navegador sube con `uploadToSignedUrl`.
5. `confirmarDocumentoSecretaria`: `reservar_subidas_secretaria` vuelve a comprobar emisor y rol, y luego mover, validar y registrar con `p_origen = 'secretaria'`.

Requiere `SEGUIMIENTO_SALT` (para el límite por usuario) y las variables del cliente estricto.

**Descarga firmada (R1, en la rama).** `obtenerUrlDocumentoMatricula`:
1. Sesión validada con `auth.getUser`.
2. El documento y su matrícula deben ser del mismo colegio.
3. Rol en ese colegio: sensibles solo admin, dirección o UTP; no sensibles, además inspectoría.
4. La ruta debe empezar por el colegio del documento.
5. Se deniega si la integridad está marcada `alterado` o `faltante`, o si la identidad no coincide.
6. La solicitud se registra en `documento_accesos` y después se emite una URL de 60 s con `download`.

Requiere `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_PROJECT_REF` en Vercel.

## Antes de ejecutar (solo lectura)

```sql
-- 1. Definición y dependencias actuales de aprobar_matricula
select pg_get_functiondef('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure);
select pg_get_function_result('public.aprobar_matricula(uuid, uuid, uuid)'::regprocedure);
select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where p.prosrc ilike '%aprobar_matricula%' and p.proname <> 'aprobar_matricula';

-- 2. Roles de quienes aprobaron hasta hoy (si aparecen inspectoria o docente, la corrección
--    les quitará esa capacidad: decidir antes)
select r.role, count(*) from public.matriculas m
  join public.user_roles r on r.user_id = m.revisado_por and r.colegio_id = m.colegio_id
 where m.estado = 'aprobada' group by 1 order by 2 desc;

-- 3. Políticas de storage.objects (M1b se detiene si alguna aplica a matriculas)
select policyname, cmd, roles, qual, with_check from pg_policies
 where schemaname = 'storage' and tablename = 'objects' order by 1;

-- 4. Documentos y URLs actuales
select count(*) total,
       count(*) filter (where archivo_url like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%') del_bucket,
       count(*) filter (where archivo_path is not null) con_ruta
  from public.matricula_documentos;

-- 5. service_role puede leer storage.objects (lo necesitan identidad_objeto_matricula y la conversión)
select has_table_privilege('service_role', 'storage.objects', 'SELECT');
```

## Orden de ejecución

1. Ejecutar las consultas anteriores y revisar los resultados.
2. **Desplegar R1** (fusionar la rama en `main`) con estas variables en Vercel: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF` y `SEGUIMIENTO_SALT`. Validar `diagnosticoConfiguracion`. Sin R1, después de M1b secretaría no puede abrir documentos (D10).
3. SQL Editor: ejecutar `20261201120050_aprobar_matricula_autorizada.sql` completo. Comprobar en la aplicación que un admin aprueba una matrícula de prueba y que un docente no puede.
4. SQL Editor: ejecutar `20261201120100_fase1b_privacidad_matriculas.sql` completo. Ambos archivos van entre `begin` y `commit`: si algo falla, no se aplica nada.
5. Ejecutar las verificaciones de abajo.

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
-- esperado: aprobar_matricula (f, t, t); el resto (f, f, f)

select tgname from pg_trigger where tgrelid = 'public.matricula_documentos'::regclass and not tgisinternal order by 1;
-- esperado: clasificar_documento_matricula, normalizar_url_legada_documento, proteger_documento_matricula

select count(*) convertidas from public.matricula_documentos_url_legada;
select count(*) no_convertidas_del_bucket from public.matricula_documentos
 where archivo_path is null
   and archivo_url like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%';
-- las no convertidas conservan su URL (no se pierde la referencia); revisarlas a mano
```

Prueba opcional del rechazo de `aprobar_matricula` sin sesión. Se ejecuta dentro de una transacción que se deshace:

```sql
begin;
set local role anon;
select public.aprobar_matricula(gen_random_uuid(), gen_random_uuid(), null);  -- esperado: permission denied
rollback;
```

## Qué no se pudo verificar

- **El comportamiento real del SQL:** ningún archivo se ejecutó en una base. Las pruebas son estáticas: sintaxis con libpg_query y comprobaciones sobre el AST.
- **El cuerpo original de `aprobar_matricula`:** no está en el repositorio. El envoltorio no depende de él, salvo en que devuelva `json` o `jsonb` (se comprueba al inicio).
- **El formato real de las URLs legadas:** las tablas no tenían URLs de Storage al 27-11.
- **Los endpoints de secretaría y de descarga:** compilan y pasan el lint, pero no se probaron contra Supabase.
