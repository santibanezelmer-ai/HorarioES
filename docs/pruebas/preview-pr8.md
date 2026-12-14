# Prueba funcional en Preview — PR #8

Este documento sirve para validar el PR #8 (acceso de docentes, matrícula docente y selector de colegios) **antes de autorizar el merge**.

## 0. Requisito previo (hoy NO se cumple)

El Preview de la rama `claude/jolly-wright-h62x0g` (Vercel, proyecto `horario-es`) **no tiene variables de Supabase** para el entorno Preview:

- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SERVICE_ROLE_KEY` solo existen para Production, o para otra rama de Preview.
- `src/integrations/supabase/client.server.ts` usa por defecto la **URL de producción**. Como `supabaseAdmin` usa la **clave pública**.

Consecuencias en el Preview actual:

| Función | Resultado esperado hoy | Por qué |
|---|---|---|
| Selector de colegios | Muestra los colegios **de producción** | `colegios` es legible por `anon` (política «Public can view active colegios»). |
| Inicio de sesión de funcionarios | **Falla** («No perteneces a este colegio») | `auth.admin.getUserById` y la lectura de `user_roles` requieren la clave de servicio. |
| Portal de apoderados, invitaciones | **Fallan** | Usan la API de administración. |

**Recomendación:** antes de probar, crear una **rama de Supabase** (base aislada) con datos sintéticos. Luego definir en Vercel, solo para la rama Git `claude/jolly-wright-h62x0g` y el entorno Preview, las variables `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` de esa rama. Por último, redesplegar.

**No** se deben poner las claves de producción en el Preview: las pruebas de escritura crearían datos reales.

### Datos sintéticos mínimos en la base de prueba

- **Colegio A** (`tipo='produccion'`, activo) y **Colegio B** (`tipo='produccion'`, activo).
- **Colegio P** (`tipo='prueba'`, activo): no debe aparecer en el selector.
- **Colegio I** (`activo=false`): no debe aparecer.
- **Usuarios** (correo confirmado):
  - `admin-a@…`: `admin` en A.
  - `docente-a@…`: `docente` en A, con ficha en `docentes`.
  - `docente-b@…`: `docente` en B.
  - `apoderado-a1@…`: `viewer` en A. Es titular de una matrícula de A.
  - `apoderado-a2@…`: `viewer` en A. Es titular de otra matrícula de A.
- Un período de matrícula activo en A y al menos un curso en A.

## 1. Prueba automática (solo lectura)

```bash
PREVIEW_URL=https://<preview>.vercel.app \
VERCEL_BYPASS=<token de protección, si aplica> \
COLEGIO=<slug A> COLEGIO_AJENO=<slug B> OCULTOS=<slug P>,<slug I> \
DOCENTE_EMAIL=docente-a@… DOCENTE_PASS=… \
APODERADO_EMAIL=apoderado-a1@… APODERADO_PASS=… \
node pruebas/preview/pr8-preview.mjs
```

La prueba cubre:
- **Selector:** muestra A y B, no muestra P ni I, y Continuar lleva a `/c/A/login`.
- **Rutas de acceso existentes:** responden sin errores de JavaScript.
- **Docente:** entra en A, ve Matrícula sin el botón Oficializar y es rechazado en B.
- **Apoderado:** el ingreso de funcionarios no le da acceso de personal.

## 2. Selector de colegios (manual)

| # | Paso | Esperado |
|---|---|---|
| 2.1 | Abrir `/login` | Lista con A y B (por nombre). Sin P ni I. |
| 2.2 | Elegir A → Continuar | Navega a `/c/A/login`. |
| 2.3 | Volver a `/login` | A aparece preseleccionado (último usado). |
| 2.4 | DevTools → Network → offline → recargar | Mensaje «No se pudo cargar…» con botón Reintentar. Continuar deshabilitado. |
| 2.5 | Volver online → Reintentar | Aparece la lista. |
| 2.6 | Abrir `/c/P/login` directamente | El colegio de prueba sigue accesible por su enlace. |
| 2.7 | En Network, revisar la respuesta del selector | Solo `nombre`, `slug` y `logo_url`. |

## 3. Inicio de sesión y acceso según rol

| # | Usuario | Paso | Esperado |
|---|---|---|---|
| 3.1 | docente-a | Ingresar en `/c/A/login` | Entra al dashboard. Menú sin Docentes/Contratos. |
| 3.2 | docente-a | Ingresar en `/c/B/login` | «No perteneces a este colegio» y cierre de sesión. |
| 3.3 | admin-a | Ingresar en A | Entra. Ve Matrícula con Oficializar. |
| 3.4 | apoderado-a1 | Ingresar en `/c/A/login` | No obtiene acceso de personal. **Ver hallazgo 1.F**: hoy recibe un error genérico. |
| 3.5 | apoderado-a1 | `/apoderados/login` | Ve solo su pupilo. |
| 3.6 | Usuario invitado (invitación vigente) | Ingresar en `/c/A/login` sin abrir el enlace | Entra con el rol de la invitación, y la invitación queda aceptada. |

## 4. Flujo de matrícula docente (escribe datos: solo en base de prueba)

| # | Usuario | Paso | Esperado |
|---|---|---|---|
| 4.1 | docente-a | Matrícula → Nueva matrícula presencial → guardar | Ficha «solicitada». Aparece en su lista. |
| 4.2 | docente-a | Lista de Matrícula | Ve **solo** sus fichas. No ve las de otros docentes ni las ingresadas por admin. |
| 4.3 | docente-a | Abrir la ficha → Ficha/Imprimir | Vista previa e impresión correctas. |
| 4.4 | docente-a | Intentar «Editar ficha», «Observar» o «Rechazar» | La base lo rechaza. **Ver hallazgo 2.4**: hoy los botones se muestran igual. |
| 4.5 | admin-a | Abrir la ficha → Verificar → Oficializar | N° de matrícula y curso asignado. |
| 4.6 | docente-a | Volver a la ficha | Estado «aprobada» e impresión disponible. |
| 4.7 | docente-b | Abrir `/matricula/<id de 4.1>` | No la ve (vacío / no encontrada). |

## 5. Restricciones entre familias y colegios

| # | Usuario | Paso | Esperado |
|---|---|---|---|
| 5.1 | apoderado-a1 | Portal → fichas | Solo su pupilo. |
| 5.2 | apoderado-a1 | Llamar a `getFichaAlumnoApoderado` con el `alumnoId` del pupilo de a2 | «No tienes autorización…». |
| 5.3 | apoderado-a1 | Llamar a `getApoderadoAlumnos` con `colegioId` = B | Lista vacía. |
| 5.4 | Cuenta cuyo correo es **subcadena** del de a2 (p. ej. `a2@…` frente a `xa2@…`), con el correo de a2 en `alumnos.apoderado` y la cuenta sin matrículas propias | Portal | **No** debe ver al pupilo de a2. **Ver hallazgo 1.B**: hoy sí lo vería. |
| 5.5 | Cuenta con `_` donde a2 tiene `.` (p. ej. `ana_rojas@` frente a `ana.rojas@`) | Portal / ingreso | **No** debe vincularse. **Ver hallazgo 1.A**: hoy sí se vincularía. |

Los casos 5.4 y 5.5 **fallan con el código actual** (incluido producción). Sirven para validar la corrección propuesta en el informe del PR.
