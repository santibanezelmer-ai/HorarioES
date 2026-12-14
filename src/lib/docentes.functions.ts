import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { uidFromToken } from "@/lib/tenant.server";

const inviteSchema = z.object({
  accessToken: z.string().min(1),
  docenteId: z.string().uuid(),
  colegioId: z.string().uuid(),
  email: z.string().email(),
  origen: z.string().max(200).optional(),
});

export const inviteOrLinkDocente = createServerFn({ method: "POST" })
  .inputValidator((input: z.infer<typeof inviteSchema>) => inviteSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { requireColegioAdmin, findUserByEmail } = await import("@/lib/docentes.server");

    const uid = await uidFromToken(data.accessToken);
    await requireColegioAdmin(uid, data.colegioId);

    const email = data.email.trim().toLowerCase();

    // Ensure the docente exists in this colegio.
    const { data: docente, error: dErr } = await supabaseAdmin
      .from("docentes").select("id, colegio_id, user_id")
      .eq("id", data.docenteId).maybeSingle();
    if (dErr) throw dErr;
    if (!docente || docente.colegio_id !== data.colegioId) {
      throw new Error("Docente no encontrado en este colegio");
    }
    if (docente.user_id) throw new Error("Este docente ya tiene una cuenta vinculada");

    // 1) If the email belongs to an existing platform user, link directly.
    const existingUserId = await findUserByEmail(email);
    if (existingUserId) {
      const { error: updErr } = await supabaseAdmin
        .from("docentes")
        .update({ user_id: existingUserId })
        .eq("id", data.docenteId);
      if (updErr) throw updErr;

      // Grant docente role (ignore duplicates).
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .insert({ user_id: existingUserId, colegio_id: data.colegioId, role: "docente" } as never);
      if (roleErr && !String(roleErr.message).toLowerCase().includes("duplicate")) throw roleErr;

      // Update profile colegio_id if missing.
      await supabaseAdmin
        .from("profiles")
        .update({ colegio_id: data.colegioId })
        .eq("user_id", existingUserId)
        .is("colegio_id", null);

      return { linked: true as const, invited: false as const, correo: null };
    }

    // 2) Otherwise create/refresh an invitation and tag the docente row with the email.
    const { data: existing } = await supabaseAdmin
      .from("invitaciones")
      .select("id, accepted_at, token")
      .eq("colegio_id", data.colegioId)
      .ilike("email", email)
      .eq("role", "docente")
      .is("accepted_at", null)
      .maybeSingle();

    let token = existing?.token as string | undefined;
    if (!existing) {
      const { data: nueva, error: invErr } = await supabaseAdmin.from("invitaciones").insert({
        colegio_id: data.colegioId,
        email,
        role: "docente",
        invited_by: uid,
      } as never).select("token").single();
      if (invErr) throw invErr;
      token = (nueva as { token: string }).token;
    }

    const { error: tagErr } = await supabaseAdmin
      .from("docentes")
      .update({ invited_email: email })
      .eq("id", data.docenteId);
    if (tagErr) throw tagErr;

    // 3) Enviar el correo con el enlace y registrar el resultado real del proveedor.
    const { enviarCorreosInvitacion } = await import("@/lib/correo.server");
    const { data: col } = await supabaseAdmin.from("colegios").select("nombre").eq("id", data.colegioId).maybeSingle();
    const [correo] = await enviarCorreosInvitacion({
      colegioId: data.colegioId,
      colegioNombre: (col as { nombre: string } | null)?.nombre ?? "tu colegio",
      invitaciones: [{ email, rol: "docente", token: token! }],
      origen: data.origen,
      creadoPor: uid,
    });
    return { linked: false as const, invited: true as const, correo };
  });

const bulkInviteSchema = z.object({
  accessToken: z.string().min(1),
  colegioId: z.string().uuid(),
  items: z.array(
    z.object({
      docenteId: z.string().uuid(),
      email: z.string().email(),
    })
  ).min(1).max(200),
  origen: z.string().max(200).optional(),
});

export const inviteDocentesBulk = createServerFn({ method: "POST" })
  .inputValidator((input: z.infer<typeof bulkInviteSchema>) => bulkInviteSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { requireColegioAdmin, findUserByEmail } = await import("@/lib/docentes.server");

    const uid = await uidFromToken(data.accessToken);
    await requireColegioAdmin(uid, data.colegioId);

    const results: Array<{
      docenteId: string;
      email: string;
      status: "linked" | "invited" | "error";
      token?: string;
      message?: string;
      /** Resultado del envío del correo (solo invitaciones nuevas o pendientes). */
      correo?: "aceptado" | "rechazado" | "no_configurado";
      correoError?: string | null;
    }> = [];

    // Cargar invitaciones existentes del colegio para no duplicar llamadas innecesarias
    const { data: existingInvitations } = await supabaseAdmin
      .from("invitaciones")
      .select("id, token, email, accepted_at")
      .eq("colegio_id", data.colegioId)
      .eq("role", "docente")
      .is("accepted_at", null);

    const invMap = new Map((existingInvitations ?? []).map((i) => [i.email.toLowerCase(), i.token]));

    for (const item of data.items) {
      const email = item.email.trim().toLowerCase();
      try {
        // Verificar que el docente pertenezca a este colegio
        const { data: doc, error: docErr } = await supabaseAdmin
          .from("docentes")
          .select("id, user_id")
          .eq("id", item.docenteId)
          .eq("colegio_id", data.colegioId)
          .maybeSingle();

        if (docErr) throw docErr;
        if (!doc) throw new Error("Docente no encontrado");
        if (doc.user_id) {
          results.push({ docenteId: item.docenteId, email, status: "linked", message: "Ya tenía cuenta vinculada" });
          continue;
        }

        // 1. Si el usuario ya existe en Supabase Auth, vincular de inmediato
        const existingUserId = await findUserByEmail(email);
        if (existingUserId) {
          await supabaseAdmin
            .from("docentes")
            .update({ user_id: existingUserId })
            .eq("id", item.docenteId);

          const { error: roleErr } = await supabaseAdmin
            .from("user_roles")
            .insert({ user_id: existingUserId, colegio_id: data.colegioId, role: "docente" } as never);
          if (roleErr && !String(roleErr.message).toLowerCase().includes("duplicate")) throw roleErr;

          await supabaseAdmin
            .from("profiles")
            .update({ colegio_id: data.colegioId })
            .eq("user_id", existingUserId)
            .is("colegio_id", null);

          results.push({ docenteId: item.docenteId, email, status: "linked" });
          continue;
        }

        // 2. Si no tiene cuenta, crear o reutilizar invitación
        let token = invMap.get(email);
        if (!token) {
          const { data: newInv, error: invErr } = await supabaseAdmin
            .from("invitaciones")
            .insert({
              colegio_id: data.colegioId,
              email,
              role: "docente",
              invited_by: uid,
            } as never)
            .select("token")
            .single();

          if (invErr) throw invErr;
          token = newInv.token;
          invMap.set(email, token);
        }

        await supabaseAdmin
          .from("docentes")
          .update({ invited_email: email })
          .eq("id", item.docenteId);

        results.push({ docenteId: item.docenteId, email, status: "invited", token });
      } catch (err) {
        results.push({
          docenteId: item.docenteId,
          email,
          status: "error",
          message: err instanceof Error ? err.message : "Error inesperado",
        });
      }
    }

    // Envío de correos a todos los invitados, con resultado por destinatario. Nunca se informa
    // «enviado» si el proveedor lo rechazó o si no hay proveedor configurado.
    const pendientes = results.filter((r) => r.status === "invited" && r.token);
    if (pendientes.length) {
      const { enviarCorreosInvitacion } = await import("@/lib/correo.server");
      const { data: col } = await supabaseAdmin.from("colegios").select("nombre").eq("id", data.colegioId).maybeSingle();
      const envios = await enviarCorreosInvitacion({
        colegioId: data.colegioId,
        colegioNombre: (col as { nombre: string } | null)?.nombre ?? "tu colegio",
        invitaciones: pendientes.map((r) => ({ email: r.email, rol: "docente", token: r.token! })),
        origen: data.origen,
        creadoPor: uid,
      });
      pendientes.forEach((r, k) => {
        const e = envios[k];
        r.correo = e.estado === "aceptado" ? "aceptado" : e.estado === "no_configurado" ? "no_configurado" : "rechazado";
        r.correoError = e.error;
      });
    }

    return results;
  });

const syncMyDocenteSchema = z.object({
  accessToken: z.string().min(1),
  colegioId: z.string().uuid(),
});

export const syncAndGetMyDocente = createServerFn({ method: "POST" })
  .inputValidator((input: z.infer<typeof syncMyDocenteSchema>) => syncMyDocenteSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uid = await uidFromToken(data.accessToken);

    // 1. Si ya está vinculado directamente por user_id
    const { data: currentDoc } = await supabaseAdmin
      .from("docentes")
      .select("id, nombre, color")
      .eq("colegio_id", data.colegioId)
      .eq("user_id", uid)
      .order("created_at", { ascending: true })
      .limit(1);

    if (currentDoc && currentDoc.length > 0) {
      return currentDoc[0];
    }

    // 2. Obtener datos del usuario autenticado
    const { data: userData } = await supabaseAdmin.auth.admin.getUserById(uid);
    const email = userData?.user?.email?.trim().toLowerCase();
    const meta = (userData?.user?.user_metadata ?? {}) as Record<string, unknown>;
    const fullName = String(meta.full_name || meta.name || "").trim().toLowerCase();

    let matchedDocId: string | null = null;

    if (email) {
      // Buscar por invited_email
      const { data: byInvited } = await supabaseAdmin
        .from("docentes")
        .select("id")
        .eq("colegio_id", data.colegioId)
        .ilike("invited_email", email)
        .order("created_at", { ascending: true })
        .limit(1);

      if (byInvited && byInvited.length > 0) {
        matchedDocId = byInvited[0].id;
      } else {
        // Buscar por ficha->email
        const { data: byFicha } = await supabaseAdmin
          .from("docentes")
          .select("id")
          .eq("colegio_id", data.colegioId)
          .filter("ficha->>email", "ilike", email)
          .order("created_at", { ascending: true })
          .limit(1);

        if (byFicha && byFicha.length > 0) {
          matchedDocId = byFicha[0].id;
        }
      }
    }

    // Si aún no hace match, intentar coincidencia por nombre completo si está disponible
    if (!matchedDocId && fullName && fullName.length >= 3) {
      const { data: byName } = await supabaseAdmin
        .from("docentes")
        .select("id, user_id")
        .eq("colegio_id", data.colegioId)
        .ilike("nombre", fullName)
        .is("user_id", null);

      if (byName && byName.length === 1) {
        matchedDocId = byName[0].id;
      }
    }

    if (matchedDocId) {
      await supabaseAdmin
        .from("docentes")
        .update({ user_id: uid } as never)
        .eq("id", matchedDocId);

      // Otorgar rol de docente si aún no lo tiene
      await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: uid, colegio_id: data.colegioId, role: "docente" } as never, {
          onConflict: "user_id,colegio_id,role",
          ignoreDuplicates: true,
        });

      const { data: updatedDoc } = await supabaseAdmin
        .from("docentes")
        .select("id, nombre, color")
        .eq("id", matchedDocId)
        .single();

      return updatedDoc;
    }

    return null;
  });

