// Funciones de servidor del correo: registro de envíos para administración, actualización del
// estado de entrega desde Resend, envío de invitaciones de Ajustes y recuperación de clave.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { patronIlike } from "@/lib/correo-coincidencia";

const adminSchema = z.object({ accessToken: z.string().min(1), colegioId: z.string().uuid() });

/** Configuración del correo y últimos envíos del colegio (solo administradores). */
export const estadoCorreos = createServerFn({ method: "POST" })
  .inputValidator((i: z.infer<typeof adminSchema>) => adminSchema.parse(i))
  .handler(async ({ data }) => {
    const { uidFromToken, requireAdminOf } = await import("@/lib/tenant.server");
    const { listarEnvios, resendConfigurado, remitente } = await import("@/lib/correo.server");
    const uid = await uidFromToken(data.accessToken);
    await requireAdminOf(uid, data.colegioId);
    return {
      resend: resendConfigurado(),
      remitente: remitente(),
      envios: await listarEnvios(data.colegioId),
    };
  });

/** Pregunta a Resend por la entrega de los envíos pendientes (solo administradores). */
export const actualizarEntregasCorreos = createServerFn({ method: "POST" })
  .inputValidator((i: z.infer<typeof adminSchema>) => adminSchema.parse(i))
  .handler(async ({ data }) => {
    const { uidFromToken, requireAdminOf } = await import("@/lib/tenant.server");
    const { actualizarEntregas } = await import("@/lib/correo.server");
    const uid = await uidFromToken(data.accessToken);
    await requireAdminOf(uid, data.colegioId);
    return actualizarEntregas(data.colegioId);
  });

const invitacionSchema = adminSchema.extend({
  email: z.string().email().max(255),
  origen: z.string().max(200).optional(),
});

/** Envía (o reenvía) por correo una invitación pendiente del colegio (solo administradores). */
export const enviarInvitacionPorCorreo = createServerFn({ method: "POST" })
  .inputValidator((i: z.infer<typeof invitacionSchema>) => invitacionSchema.parse(i))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { uidFromToken, requireAdminOf } = await import("@/lib/tenant.server");
    const { enviarCorreosInvitacion } = await import("@/lib/correo.server");
    const uid = await uidFromToken(data.accessToken);
    await requireAdminOf(uid, data.colegioId);
    const email = data.email.trim().toLowerCase();
    const [{ data: inv, error }, { data: col }] = await Promise.all([
      supabaseAdmin
        .from("invitaciones")
        .select("token, email, role, accepted_at")
        .eq("colegio_id", data.colegioId)
        .ilike("email", patronIlike(email))
        .is("accepted_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabaseAdmin.from("colegios").select("nombre").eq("id", data.colegioId).maybeSingle(),
    ]);
    if (error) throw new Error("No se pudo leer la invitación.");
    if (!inv) throw new Error("No hay una invitación pendiente para ese correo.");
    const [r] = await enviarCorreosInvitacion({
      colegioId: data.colegioId,
      colegioNombre: (col as { nombre: string } | null)?.nombre ?? "tu colegio",
      invitaciones: [{ email, rol: (inv as { role: string }).role, token: (inv as { token: string }).token }],
      origen: data.origen,
      creadoPor: uid,
    });
    return r;
  });

const recuperarSchema = z.object({
  email: z.string().email().max(255),
  origen: z.string().max(200).optional(),
});

/**
 * Solicita el correo de recuperación de clave. Se hace en el servidor para dejar registro del
 * resultado (la administración ve si el proveedor lo rechazó). Al usuario solo se le informa el
 * límite de envíos; cualquier otro resultado muestra la misma respuesta, para no revelar si el
 * correo tiene cuenta.
 */
export const solicitarRecuperacionClave = createServerFn({ method: "POST" })
  .inputValidator((i: z.infer<typeof recuperarSchema>) => recuperarSchema.parse(i))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { registrarEnvio, resultadoAuth, sitioPublico } = await import("@/lib/correo.server");
    const email = data.email.trim().toLowerCase();
    const [{ error }, { data: perfil }] = await Promise.all([
      supabaseAdmin.auth.resetPasswordForEmail(email, { redirectTo: `${sitioPublico(data.origen)}/restablecer-clave` }),
      supabaseAdmin.from("profiles").select("colegio_id").ilike("email", patronIlike(email)).limit(1).maybeSingle(),
    ]);
    // Solo se registra si el correo pertenece a una cuenta (si no, Supabase no envía nada).
    if (perfil) {
      await registrarEnvio({
        colegioId: (perfil as { colegio_id: string | null } | null)?.colegio_id ?? null,
        tipo: "recuperacion_clave",
        destinatario: email,
        proveedor: "supabase_auth",
        resultado: resultadoAuth(error),
      });
    }
    if (error && (error.status === 429 || error.code === "over_email_send_rate_limit" || /rate limit/i.test(error.message))) {
      return { estado: "limite" as const };
    }
    if (error) console.warn("solicitarRecuperacionClave", error.code, error.message);
    return { estado: "ok" as const };
  });
