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
 * Solicita el correo de recuperación de clave.
 * - Si Resend y service_role están configurados, genera un token de recuperación con
 *   `auth.admin.generateLink({ type: "recovery" })` y envía un enlace directo a
 *   `/restablecer-clave?token_hash=...&type=recovery` vía Resend (inmune a escáneres de correo
 *   como SafeLinks y sin depender de la lista de Redirect URLs de Supabase).
 * - Si Resend no está configurado (o no aplica), recurre a `resetPasswordForEmail` de Supabase Auth.
 * Al usuario solo se le informa el límite de envíos; cualquier otro resultado muestra la misma
 * respuesta para no revelar si el correo tiene cuenta.
 */
export const solicitarRecuperacionClave = createServerFn({ method: "POST" })
  .inputValidator((i: z.infer<typeof recuperarSchema>) => recuperarSchema.parse(i))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      correoRecuperacionClave,
      enviarPorResend,
      registrarEnvio,
      resendConfigurado,
      resultadoAuth,
      sitioPublico,
    } = await import("@/lib/correo.server");
    const email = data.email.trim().toLowerCase();
    const base = sitioPublico(data.origen);
    const redirectTo = `${base}/restablecer-clave`;

    const { data: perfil } = await supabaseAdmin
      .from("profiles")
      .select("colegio_id")
      .ilike("email", patronIlike(email))
      .limit(1)
      .maybeSingle();
    const colegioId = (perfil as { colegio_id: string | null } | null)?.colegio_id ?? null;

    // Vía preferida: generateLink + Resend con enlace directo ?token_hash=...&type=recovery
    if (resendConfigurado() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo },
      });

      const hashedToken = linkData?.properties?.hashed_token;
      if (!linkErr && hashedToken) {
        const enlaceDirecto = `${redirectTo}?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`;
        const msg = correoRecuperacionClave(enlaceDirecto);
        const res = await enviarPorResend({
          para: email,
          asunto: msg.asunto,
          html: msg.html,
          texto: msg.texto,
        });
        await registrarEnvio({
          colegioId,
          tipo: "recuperacion_clave",
          destinatario: email,
          proveedor: "resend",
          resultado: res,
        });
        if (res.estado === "rechazado" && /límite|429/i.test(res.error ?? "")) {
          return { estado: "limite" as const };
        }
        return { estado: "ok" as const };
      }

      // Si el usuario no existe, respondemos igual sin revelar ni reintentar
      if (linkErr && /not found|user_not_found/i.test(`${linkErr.code ?? ""} ${linkErr.message ?? ""}`)) {
        return { estado: "ok" as const };
      }
      if (linkErr) {
        console.warn("solicitarRecuperacionClave generateLink fallback", linkErr.code, linkErr.message);
      }
    }

    // Respaldo: flujo estándar de Supabase Auth
    const { error } = await supabaseAdmin.auth.resetPasswordForEmail(email, { redirectTo });
    if (perfil) {
      await registrarEnvio({
        colegioId,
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
