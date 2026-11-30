// Prueba: el enlace «Portal público» de Matrícula usa el slug del colegio de la sesión y nunca un
// valor fijo. Uso: node pruebas/construir.mjs "$PWD" pruebas/portal-publico.test.ts /tmp/pp.cjs && node /tmp/pp.cjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { slugPortalPublico } from "@/lib/portal-publico";

let fallos = 0;
const caso = (nombre: string, obtenido: unknown, esperado: unknown) => {
  const ok = obtenido === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${nombre} → ${JSON.stringify(obtenido)}${ok ? "" : ` (esperado ${JSON.stringify(esperado)})`}`,
  );
};

const A = { id: "aaaaaaaa-0000-4000-8000-000000000001", slug: "colegio-a" };
const B = { id: "bbbbbbbb-0000-4000-8000-000000000002", slug: "liceo-b-2026" };

// Distintos colegios: cada sesión obtiene su propio slug
caso("Colegio A con su sesión", slugPortalPublico(A, A.id), "colegio-a");
caso("Colegio B con su sesión", slugPortalPublico(B, B.id), "liceo-b-2026");

// Sin colegio asociado: se oculta
caso("Sin colegio cargado", slugPortalPublico(null, A.id), null);
caso("Colegio indefinido (cargando)", slugPortalPublico(undefined, A.id), null);
caso("Sesión sin colegio_id", slugPortalPublico(A, null), null);
caso("Sesión con colegio_id vacío", slugPortalPublico(A, ""), null);

// Aislamiento: un colegio distinto al de la sesión nunca produce enlace
caso("Colegio B cargado con sesión de A", slugPortalPublico(B, A.id), null);

// Slugs no válidos: se oculta (sin valores por defecto)
caso("Slug nulo", slugPortalPublico({ id: A.id, slug: null }, A.id), null);
caso("Slug ausente", slugPortalPublico({ id: A.id }, A.id), null);
caso("Slug vacío", slugPortalPublico({ id: A.id, slug: "" }, A.id), null);
caso("Slug de 1 carácter", slugPortalPublico({ id: A.id, slug: "a" }, A.id), null);
caso(
  "Slug con mayúsculas y espacios",
  slugPortalPublico({ id: A.id, slug: "Colegio A" }, A.id),
  null,
);
caso("Slug con barras", slugPortalPublico({ id: A.id, slug: "../admin" }, A.id), null);
caso("Slug de 65 caracteres", slugPortalPublico({ id: A.id, slug: "a".repeat(65) }, A.id), null);
caso(
  "Slug de 64 caracteres (límite)",
  slugPortalPublico({ id: A.id, slug: "a".repeat(64) }, A.id),
  "a".repeat(64),
);

// Sin identificador fijo en el código
// Se ejecuta desde la raíz del repositorio (ver «Uso»)
const fuente = readFileSync(join(process.cwd(), "src/routes/matricula.tsx"), "utf8");
caso("matricula.tsx no contiene «porvenir»", /porvenir/i.test(fuente), false);
caso("matricula.tsx usa slugPortalPublico", /slugPortalPublico\(/.test(fuente), true);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
