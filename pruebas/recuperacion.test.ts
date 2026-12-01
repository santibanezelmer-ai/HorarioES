// Prueba de las reglas de recuperación de contraseña (src/lib/recuperacion.ts).
// Uso: node pruebas/construir.mjs "$PWD" pruebas/recuperacion.test.ts /tmp/rc.cjs && node /tmp/rc.cjs
import {
  correoValido,
  destinoTrasRecuperacion,
  errorDelEnlace,
  esSesionDeRecuperacion,
  portalDesdeBusqueda,
  urlRetornoRecuperacion,
  validarNuevaClave,
} from "@/lib/recuperacion";

let fallos = 0;
const caso = (nombre: string, obtenido: unknown, esperado: unknown) => {
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado);
  if (!ok) fallos++;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${nombre} → ${JSON.stringify(obtenido)}${ok ? "" : ` (esperado ${JSON.stringify(esperado)})`}`,
  );
};
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (amr: unknown) => `${b64({ alg: "HS256" })}.${b64({ sub: "x", amr })}.ZmlybWE`;

// Sesión de recuperación
caso("Evento PASSWORD_RECOVERY habilita", esSesionDeRecuperacion(true, null), true);
caso(
  "Token con amr recovery habilita (recarga de la página)",
  esSesionDeRecuperacion(false, token([{ method: "recovery", timestamp: 1 }])),
  true,
);
caso(
  "Sesión normal (password) no habilita",
  esSesionDeRecuperacion(false, token([{ method: "password", timestamp: 1 }])),
  false,
);
caso(
  "Sesión OAuth no habilita",
  esSesionDeRecuperacion(false, token([{ method: "oauth", timestamp: 1 }])),
  false,
);
caso("Sin sesión no habilita", esSesionDeRecuperacion(false, null), false);
caso("Token malformado no habilita", esSesionDeRecuperacion(false, "no-es-un-jwt"), false);

// Enlaces con error
caso(
  "Enlace expirado (hash)",
  errorDelEnlace("#error=access_denied&error_code=otp_expired&error_description=x", ""),
  "expirado",
);
caso("Enlace inválido (query)", errorDelEnlace("", "?error=server_error"), "invalido");
caso("Enlace correcto", errorDelEnlace("#access_token=a&type=recovery", ""), null);

// Nueva contraseña
caso(
  "Clave corta",
  validarNuevaClave("abc12", "abc12"),
  "La contraseña debe tener al menos 8 caracteres.",
);
caso(
  "Confirmación distinta",
  validarNuevaClave("Segura2026!", "Segura2026?"),
  "Las contraseñas no coinciden.",
);
caso("Clave válida", validarNuevaClave("Segura2026!", "Segura2026!"), null);

// Portales y retorno
caso(
  "Retorno funcionarios",
  urlRetornoRecuperacion("https://app.cl", "funcionarios"),
  "https://app.cl/restablecer-clave",
);
caso(
  "Retorno apoderados",
  urlRetornoRecuperacion("https://app.cl", "apoderados"),
  "https://app.cl/restablecer-clave?portal=apoderados",
);
caso("Portal por defecto", portalDesdeBusqueda(""), "funcionarios");
caso("Portal apoderados", portalDesdeBusqueda("?portal=apoderados"), "apoderados");
caso("Portal desconocido → funcionarios", portalDesdeBusqueda("?portal=otro"), "funcionarios");
caso("Volver (funcionarios)", destinoTrasRecuperacion("funcionarios"), "/login");
caso("Volver (apoderados)", destinoTrasRecuperacion("apoderados"), "/apoderados/login");

// Correo
caso("Correo válido", correoValido(" docente@colegio.cl "), true);
caso("Correo inválido", correoValido("docente@colegio"), false);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
