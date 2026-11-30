// Ruta de servidor del cron de matrículas (v7, R2, D14). Vercel Cron la llama con GET y la
// cabecera Authorization: Bearer <CRON_SECRET>. Responde solo conteos, nunca rutas ni datos.
//   503: falta CRON_SECRET (o tiene menos de 32 caracteres) o configuración de Supabase inválida.
//   401: autorización ausente o incorrecta (comparación en tiempo constante).
//   404: fuera de producción (las vistas previas no ejecutan mantenimiento).
//   405: cualquier método distinto de GET.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/cron/matriculas")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { ejecutarCronMatriculas } = await import("@/lib/cron-matriculas.server");
        return ejecutarCronMatriculas(request);
      },
      // Cualquier otro método: 405 (sin esto, la petición caería en el render de la aplicación).
      ANY: () => new Response(null, { status: 405, headers: { allow: "GET" } }),
    },
  },
});
