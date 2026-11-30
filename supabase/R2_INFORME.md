# R2 — Matrícula Pública Segura v7: informe de implementación

**Rama:** `ccr-d6671ce5-wn24nf`. **Base:** `eabfbd3`, que es lo que está en producción: R1 + M1a + M1b.

**Qué no se hizo:**
- No se desplegó en producción ni se ejecutó SQL en producción.
- M1c sigue pendiente.

**Qué tocó y qué no:**
- R2 no requiere migraciones nuevas: usa solo funciones de M1a.
- No se modificaron `client.server.ts`, `client.ts`, `auth-middleware.ts`, `tenant.*` ni `wrangler.jsonc`.
- Las migraciones existentes (M1a, `…050`, M1b y M1c) tampoco cambiaron.

## Archivos

| Archivo | Estado | Qué hace |
|---|---|---|
| `src/lib/matricula-publica.shared.ts` | Nuevo | Validación compartida entre navegador y servidor:<br>• lista blanca de los campos que acepta `crear_postulacion_publica` (Zod `.strict()`);<br>• RUT normalizado igual que `normalizar_rut` de SQL;<br>• fecha de nacimiento real dentro de los últimos 30 años;<br>• documentos declarados (tipo, MIME, tamaño, nombre). |
| `src/lib/matricula-publica.server.ts` | Nuevo | `enviarPostulacionImpl`, `confirmarDocumentosPostulacionImpl` y `consultarSeguimientoImpl` |
| `src/lib/matricula-publica.functions.ts` | Nuevo | Funciones de servidor `enviarPostulacion`, `confirmarDocumentosPostulacion` y `consultarSeguimientoPostulacion` |
| `src/lib/limite-intentos.server.ts` | Modificado | Claves HMAC con separación de dominio:<br>• `ip:` para seguimiento por cliente;<br>• `env:` para envíos;<br>• `rut:` para seguimiento por RUT y colegio;<br>• `sec:` para secretaría.<br>Además: la IP de Vercel con IPv6 agrupada por /64, y error si el salt falta o tiene menos de 32 caracteres. |
| `src/lib/errores-servidor.server.ts` | Nuevo | `ServicioNoDisponible`, respondido con HTTP 503 y mensaje genérico; `ErrorPublico`; `errorParaCliente` |
| `src/lib/mantenimiento-matriculas.server.ts` | Nuevo | Reconciliación y rescate de subidas, limpieza de autorizaciones, cola de borrados, auditoría de identidad y, una vez al día, verificación de contenido de una muestra y recuento de objetos ajenos (no los borra) |
| `src/lib/cron-matriculas.server.ts` | Nuevo | Autenticación del cron, exclusión mutua (`iniciar_cron` / `terminar_cron`) y registro en `cron_ejecuciones` |
| `src/routes/api/cron.matriculas.ts` | Nuevo | Ruta `GET /api/cron/matriculas`; cualquier otro método responde 405 |
| `vercel.json` | Nuevo | Solo `$schema`, sin `crons`, para evitar la duplicación |
| `vite.config.ts` | Modificado | Única declaración del cron: `/api/cron/matriculas`, `17 7 * * *` UTC, diario, en `nitro.vercel.config.crons` |
| `eslint.config.js` | Modificado | Ignora `.vercel`, el artefacto de compilación, igual que `.output` |
| `src/routes/c.$slug.matricula.tsx` | Modificado | Formulario público nuevo:<br>• envío por función de servidor;<br>• subida con URL firmada;<br>• confirmación;<br>• estado de cada documento;<br>• seguimiento con código y RUN;<br>• el portal no se muestra si su estado no se puede leer. |
| `src/lib/portal-matricula.server.ts` | Modificado | `documentosEnLinea` pasa a significar «bucket privado», que es la condición para la subida autorizada |
| `src/lib/secretaria-documentos.{server,functions}.ts` | Modificado | Sin salt o sin configuración responde 503; los mensajes para el usuario se envían como `ErrorPublico` |
| `src/lib/firma-archivos.shared.ts` + `.server.ts` | Nuevo / modificado | La comprobación de firma de formato pasa a un módulo compartido, para avisar en el navegador antes de subir. La validación que cuenta sigue en el servidor. |
| `src/routeTree.gen.ts` | Regenerado | Incluye `/api/cron/matriculas` |
| `src/routes/matricula.$id.tsx` | Sin cambios | La función «Adjuntar documento» de secretaría ya estaba y es compatible |
| `supabase/tests/integracion/*` | Nuevo | Prueba de integración: el código real contra PostgreSQL local |
| `supabase/tests/comportamiento/*` | Modificado | Doble de `@tanstack/react-start/server` y expectativas de `documentosEnLinea` según R2 |

## Seguridad

| Requisito | Cómo se cumple | Prueba |
|---|---|---|
| Solo `getSupabaseAdminEstricto()` | Todas las funciones nuevas lo usan; ninguna usa `supabaseAdmin` | Lectura de código |
| Sesión validada con `admin.auth.getUser(token)` | Secretaría (sin cambios) | Integración |
| Roles y pertenencia al colegio validados en SQL | `emitir_subida_secretaria`, `reservar_subidas_secretaria`, `registrar_documento_postulacion` | Integración y semántica |
| No se confía en ids, roles, colegios ni rutas del navegador | Zod `.strict()`. El colegio sale del slug en SQL, las rutas las genera la base y los tokens se ligan a una ruta | Integración |
| No se guardan URLs públicas | Los documentos nuevos solo tienen `archivo_path` | Integración |
| Sin acceso anónimo directo ni SELECT público | El formulario ya no inserta ni sube por su cuenta: solo `uploadToSignedUrl` con un token emitido por el servidor. Las lecturas anónimas de `periodos_matricula` y `cursos` se mantienen, como indica el diseño. | Lectura de código y del paquete del navegador |
| Sin `upsert` | `createSignedUploadUrl(ruta)` sin opciones | Integración y mutación |
| El seguimiento no expone datos sensibles | Lista blanca explícita: código, estado, «Nombres A.», cursos, número, motivo público y fechas. No incluye RUT, salud, PIE, apoderados ni notas internas. | Integración y mutación |
| Sin `SEGUIMIENTO_SALT`: 503 | Seguimiento, envío y secretaría responden 503 antes de tocar la base | Integración y **HTTP real** |
| Cron con `Authorization: Bearer CRON_SECRET` en tiempo constante | Se comparan los SHA-256 de ambos valores con `timingSafeEqual`. Respuestas: 503 sin secreto, 401 si no coincide, 404 fuera de producción, 405 con otro método. | Integración, mutación y **HTTP real** |
| Sin rutas ni datos personales en los registros | El cron registra solo conteos y códigos de paso; los errores de configuración, solo el código de motivo | Integración |
| Sin B2 ni reapertura de permisos | No hay SQL nuevo ni cambios de permisos | — |

## Pruebas ejecutadas

| Prueba | Qué ejecuta | Resultado |
|---|---|---|
| Integración R2 (`supabase/tests/integracion`, nueva) | El código real de `src/` contra PostgreSQL 16 **local** con M1a, `…050` y M1b reales. Las llamadas se ejecutan como `service_role`, igual que PostgREST, y Storage se emula sobre `storage.objects`. Cubre: entradas, paridad del RUT con SQL (2000 casos), claves HMAC e IP, salt, honeypot, envío con y sin documentos, tokens de subida, confirmación, contenido inválido, seguimiento y límites, límite de envíos, mantenimiento, secretaría, autenticación del cron, rescate, limpieza, borrados, auditoría y contenido. | **81/81** |
| Controles negativos | La prueba de integración contra cinco mutaciones del código: honeypot desactivado, seguimiento con toda la fila, subida con `upsert`, IP falsificable y cron que acepta cualquier autorización | **Las 5 detectadas** |
| HTTP real (compilación `node-server` en 127.0.0.1) | Cron: 401, 401, 404 fuera de producción, 405 con POST o DELETE.<br>`consultarSeguimientoPostulacion` y `enviarPostulacion` sin salt: **503** con mensaje genérico.<br>Campo extra: rechazado.<br>Sin cabeceras del mismo origen: 403 (protección de TanStack).<br>`/`, `/login`, `/matricula` y `/c/<slug>/matricula`: 200. | OK |
| Comportamiento (`supabase/tests/comportamiento`) | Descarga firmada, secretaría y estado del portal | 24/24 |
| Semántica M1b (`supabase/tests/semantica`) | PostgreSQL local | 85/85 |
| Estáticas | `test_m1b_aprobar` y `test_aislamiento_origen` | OK |
| Firmas de archivo | — | 12/12 |
| `tsc --noEmit` | — | 0 errores |
| `vite build` | — | 0 errores |
| Paquete del navegador | Ningún nombre de secreto, RPC del circuito ni HMAC | OK |
| `eslint` | Archivos nuevos y modificados: 0 hallazgos. Formulario: 25, frente a 45 en la base (todos anteriores). Repositorio: 4120, frente a 4140. | Sin regresión |

**Cómo reproducirlo** (como root, en Linux con PostgreSQL 16):
```bash
npm install --prefix /tmp/pgdeps pg@8.23.1
bash supabase/tests/integracion/preparar.sh "$PWD"
PG_MODULE_DIR=/tmp/pgdeps/node_modules bash supabase/tests/integracion/ejecutar.sh "$PWD"
```

## Variables de entorno

| Variable | Estado en Vercel (`horario-es`, Production) | Necesaria para |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF`, `SEGUIMIENTO_SALT` | Existen (verificado el 29-11) | Todo R2 |
| **`CRON_SECRET`** | **Falta** | Cron. Sin ella la ruta responde 503 y no se hace ningún mantenimiento: no se reconcilian reservas ni se rescatan subidas sin confirmar, no se limpia y no se audita. Debe tener 32 caracteres o más. Vercel la envía sola en la cabecera `Authorization` del cron. |

## Pendientes y decisiones

- **SQL:** ninguna migración nueva. **M1c** sigue pendiente y se ejecuta solo cuando R2 esté desplegado y estable. Hasta entonces la RPC antigua `consultar_seguimiento_matricula` sigue concedida a `anon`, aunque el formulario ya no la usa (M1c la revoca).
- **Frecuencia del cron:** diaria, la única válida en todos los planes de Vercel. No pude ver el plan del equipo. Si el plan lo permite, conviene subirla (por ejemplo, cada hora) para que el rescate de subidas sin confirmar no tarde hasta un día.
- **Registro del cron en Vercel:** hay **una sola declaración**, en `vite.config.ts` (`nitro.vercel.config.crons`), que Nitro escribe en `.vercel/output/config.json`. `vercel.json` ya no declara `crons`: Vercel combina los de `vercel.json` con los de `config.json`, y tener ambos causó el error de build «A scheduled task was found duplicated» del commit `236ec9c`.
  - **Verificado en el artefacto de Vercel:** una sola entrada `/api/cron/matriculas` con `17 7 * * *`.
  - **Respuestas de la función:** 401, 401, 404, 405 y 503, iguales que antes.
  - **Tras desplegar:** confirmar el registro en Vercel → Settings → Cron Jobs.
- **D1:** sin RUN del estudiante no hay seguimiento en línea; la pantalla final lo dice.
- **No implementado — comprobación MD5 del eTag (V36):** el diseño la marca como opcional, depende de una verificación pendiente, y con eTags que no sean MD5 dejaría todas las subidas en revisión. La integridad sigue protegida por la identidad leída antes de descargar, el SHA-256 y las auditorías.
- **No implementado — límite fino de la confirmación pública:** el ticket es un secreto de 256 bits, de un solo uso y ligado al slug.

## Qué no se verificó

- La API de Storage y PostgREST reales de Supabase: en las pruebas, Storage se emula sobre `storage.objects`.
- Las cabeceras de IP reales de Vercel (I5).
- El registro del cron en Vercel.
- El formulario en un navegador contra Supabase.
- Nada de esto se ejecutó en producción.

## Cierre de R2 y M1c preparada

**Estado de R2:** implementada en la rama. Vercel compiló la vista previa de `cc98438` (`dpl_E9TB7wa8FhTYRFYRdhGyYgYhr7Fc`, READY). Producción sigue en `eabfbd3` (R1). `CRON_SECRET` está configurada en Production.

### M1c (`20261201120200_fase1c_cierre_anonimo.sql`), reescrita para una sola ejecución

**Antes de cambiar nada comprueba** que estén M1a, M1b, el bucket privado y las funciones SQL de R2. Si falta algo, se detiene sin aplicar nada.

**Qué modifica:**

| Objeto | Cambio |
|---|---|
| `public.consultar_seguimiento_matricula` (todas sus firmas) | Revoca EXECUTE a `public`, `anon` y `authenticated`. La función no se borra. |
| `public.matriculas` | Revoca **todo** a `anon`, a nivel de tabla y de columna, y elimina las políticas dirigidas solo a `anon`. **No toca a `authenticated`:** secretaría crea matrículas desde `/matricula`. |
| `public.matricula_documentos` | Revoca todo a `anon` y el INSERT de `authenticated`. Se conservan SELECT y UPDATE (`estado`, `observacion`). |

**Verificación final:** si alguna condición no queda como se espera, se deshace toda la transacción.

**Qué no toca:** funciones de M1a o M1b, triggers, Storage, el bucket, datos, ni ningún permiso que se conceda. Las líneas de la versión anterior que repetían M1b (políticas de Storage y de documentos) pasan a ser comprobaciones. Los marcadores sin resolver (V1, V3) se sustituyen por búsquedas en el catálogo.

**Pruebas sobre PostgreSQL local:**
- `supabase/tests/semantica/test_m1c.py`: **20/20**.
- Integración de R2 **con M1c aplicada** (`APLICAR_M1C=1`): **81/81**. El portal público, el seguimiento, las subidas, la confirmación, secretaría y el cron siguen funcionando.

**Requisito de ejecución:** solo con R2 desplegado en producción y estable. Con R1 en producción, el formulario y el seguimiento antiguos dejarían de funcionar, porque insertan como `anon` y llaman a la RPC antigua.

**No hay rollback que devuelva permisos anónimos.** La recuperación es B1.
