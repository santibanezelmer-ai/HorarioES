// Prueba funcional del PR #8 contra un Preview de Vercel.
//
// ⚠️ Requisito: el Preview debe apuntar a una base de PRUEBA (rama de Supabase), no a producción.
//    Hoy el Preview de esta rama no tiene SUPABASE_URL ni SUPABASE_SERVICE_ROLE_KEY: el código cae
//    en la URL de producción y en la clave pública como «admin», y el inicio de sesión falla.
//    Ver docs/pruebas/preview-pr8.md.
//
// Uso (solo lectura por defecto):
//   PREVIEW_URL=https://<preview>.vercel.app \
//   VERCEL_BYPASS=<token de "Protection Bypass for Automation", si el Preview está protegido> \
//   COLEGIO=<slug de producción> COLEGIO_AJENO=<slug de otro colegio> \
//   DOCENTE_EMAIL=… DOCENTE_PASS=… ADMIN_EMAIL=… ADMIN_PASS=… \
//   APODERADO_EMAIL=… APODERADO_PASS=… \
//   node pruebas/preview/pr8-preview.mjs
//
// Pasos que ESCRIBEN datos (crear y oficializar una ficha de prueba) solo con PERMITIR_ESCRITURA=1,
// y solo contra una base de prueba. Los slugs de colegios de prueba esperados ocultos se pasan en
// OCULTOS (coma), por defecto los conocidos hoy.
import { createRequire } from "node:module";
// require: funciona con Playwright instalado en el proyecto o de forma global.
const { chromium } = createRequire(import.meta.url)("playwright");

const env = process.env;
const BASE = (env.PREVIEW_URL || "").replace(/\/$/, "");
if (!BASE) {
  console.error("Falta PREVIEW_URL");
  process.exit(2);
}
const OCULTOS = (env.OCULTOS || "coelgio,colegiopeluches,colegio-de-peluches").split(",").filter(Boolean);
const ESCRIBIR = env.PERMITIR_ESCRITURA === "1";
const resultados = [];
const registrar = (caso, ok, detalle = "") => {
  resultados.push({ caso, ok, detalle });
  console.log(`${ok === null ? "OMITIDO" : ok ? "PASS" : "FAIL"}  ${caso}${detalle ? " — " + detalle : ""}`);
};

const browser = await chromium.launch();
async function pagina() {
  const ctx = await browser.newContext({
    extraHTTPHeaders: env.VERCEL_BYPASS
      ? { "x-vercel-protection-bypass": env.VERCEL_BYPASS, "x-vercel-set-bypass-cookie": "true" }
      : {},
  });
  const p = await ctx.newPage();
  p.errores = [];
  p.on("pageerror", (e) => p.errores.push(e.message));
  return p;
}

async function ingresar(p, slug, email, pass) {
  await p.goto(`${BASE}/c/${slug}/login`);
  await p.fill('input[type="email"]', email);
  await p.fill('input[type="password"]', pass);
  await p.click('button[type="submit"]');
  await p.waitForURL(/\/dashboard|\/login/, { timeout: 30000 }).catch(() => {});
  return p.url();
}

// 1. Selector de colegios
{
  const p = await pagina();
  await p.goto(`${BASE}/login`);
  const sel = p.locator("#selector-colegio");
  const visible = await sel.waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  registrar("Selector: se muestra la lista de colegios", visible);
  if (visible) {
    const valores = await sel.locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    registrar("Selector: hay al menos un colegio", valores.length > 0, valores.join(", "));
    registrar("Selector: no muestra colegios de prueba", !valores.some((v) => OCULTOS.includes(v)));
    if (env.COLEGIO) {
      registrar("Selector: incluye el colegio de producción", valores.includes(env.COLEGIO));
      await sel.selectOption(env.COLEGIO);
      await p.click('button[type="submit"]');
      await p.waitForURL(new RegExp(`/c/${env.COLEGIO}/login`), { timeout: 15000 }).catch(() => {});
      registrar("Selector: Continuar lleva a /c/<colegio>/login", p.url().includes(`/c/${env.COLEGIO}/login`));
    }
  }
  registrar("Selector: sin errores de JavaScript", p.errores.length === 0, p.errores.join(" | "));
  await p.context().close();
}

// 2. Rutas existentes de acceso
for (const ruta of ["/", "/login", "/apoderados/login", "/recuperar-clave", "/register", "/admin/login"].concat(
  env.COLEGIO ? [`/c/${env.COLEGIO}/login`] : [],
)) {
  const p = await pagina();
  const r = await p.goto(`${BASE}${ruta}`);
  await p.waitForTimeout(1500);
  registrar(`Ruta ${ruta} responde sin errores`, r.status() < 400 && p.errores.length === 0, `HTTP ${r.status()}`);
  await p.context().close();
}

// 3. Inicio de sesión y acceso según rol
if (env.COLEGIO && env.DOCENTE_EMAIL) {
  const p = await pagina();
  const url = await ingresar(p, env.COLEGIO, env.DOCENTE_EMAIL, env.DOCENTE_PASS);
  registrar("Docente: inicia sesión en su colegio", url.includes("/dashboard"), url);
  await p.goto(`${BASE}/matricula`);
  await p.waitForTimeout(3000);
  registrar("Docente: ve la pantalla de Matrícula", await p.isVisible("text=Nueva matrícula presencial"));
  registrar("Docente: no ve el botón Oficializar", !(await p.isVisible("text=Oficializar")));
  await p.goto(`${BASE}/docentes`);
  await p.waitForTimeout(2000);
  registrar("Docente: no accede a la gestión de Docentes", !(await p.isVisible("text=Invitar docentes pendientes")));
  if (env.COLEGIO_AJENO) {
    const otro = await pagina();
    const u2 = await ingresar(otro, env.COLEGIO_AJENO, env.DOCENTE_EMAIL, env.DOCENTE_PASS);
    registrar("Docente: rechazado en un colegio ajeno", !u2.includes("/dashboard"), u2);
    await otro.context().close();
  }
  await p.context().close();
} else registrar("Docente: inicio de sesión y rol", null, "faltan COLEGIO/DOCENTE_EMAIL");

if (env.COLEGIO && env.APODERADO_EMAIL) {
  const p = await pagina();
  const url = await ingresar(p, env.COLEGIO, env.APODERADO_EMAIL, env.APODERADO_PASS);
  registrar("Apoderado: el ingreso de funcionarios no le da acceso de personal", !url.includes("/dashboard"), url);
  await p.context().close();
} else registrar("Apoderado: restricción de acceso", null, "faltan COLEGIO/APODERADO_EMAIL");

// 4. Flujo de matrícula docente (escribe datos: solo con PERMITIR_ESCRITURA=1 en base de prueba)
if (!ESCRIBIR) {
  registrar("Matrícula docente: ingresar → oficializar → ver ficha", null, "requiere PERMITIR_ESCRITURA=1 y base de prueba");
} else {
  console.log("Flujo de escritura: seguir docs/pruebas/preview-pr8.md, sección 4 (guiado, manual).");
}

await browser.close();
const fallas = resultados.filter((r) => r.ok === false).length;
console.log(`\nRESULTADO: ${fallas ? "FALLA" : "OK"} (${resultados.filter((r) => r.ok).length} pass, ${fallas} fail, ${resultados.filter((r) => r.ok === null).length} omitidos)`);
process.exit(fallas ? 1 : 0);
