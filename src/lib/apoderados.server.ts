import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cleanRut } from "@/lib/rut";
import { findUserByEmail } from "@/lib/docentes.server";
import { registrarEnvio, resultadoAuth } from "@/lib/correo.server";

export interface SecurePupil {
  id: string;
  nombres: string;
  apellidos: string;
  rut: string | null;
  numero_lista: number | null;
  curso_id: string;
  curso_nombre?: string;
  nivel?: string | null;
  colegio_id?: string;
}

/**
 * Verifica y obtiene el correo electrónico autenticado directamente del servicio Auth Admin de Supabase.
 * Esto garantiza que el correo proviene de una sesión criptográficamente válida y no de datos manipulables por el cliente.
 */
export async function getVerifiedUserEmail(uid: string): Promise<string> {
  const { data: userData, error: userErr } = await supabaseAdmin.auth.admin.getUserById(uid);
  if (userErr || !userData?.user?.email) {
    throw new Error("No fue posible validar la identidad del usuario.");
  }
  return userData.user.email.toLowerCase().trim();
}

/**
 * Consulta de forma segura y aislada en el servidor los alumnos vinculados al apoderado autenticado.
 */
export async function getApoderadoAlumnosImpl(
  uid: string,
  colegioId?: string
): Promise<SecurePupil[]> {
  const userEmail = await getVerifiedUserEmail(uid);

  let targetColegioId = colegioId;
  if (!targetColegioId) {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("colegio_id")
      .eq("user_id", uid)
      .maybeSingle();
    if (prof?.colegio_id) {
      targetColegioId = prof.colegio_id;
    } else {
      const { data: mat } = await supabaseAdmin
        .from("matriculas")
        .select("colegio_id")
        .or(`apoderado_titular_email.ilike.${userEmail},apoderado_suplente_email.ilike.${userEmail}`)
        .limit(1)
        .maybeSingle();
      if (mat?.colegio_id) {
        targetColegioId = mat.colegio_id;
      }
    }
  }

  // 1. Buscar en matriculas aprobadas/registradas por correo del apoderado
  let matQuery = supabaseAdmin
    .from("matriculas")
    .select("alumno_id, estudiante_nombres, estudiante_apellidos, estudiante_rut, curso_asignado_id")
    .or(`apoderado_titular_email.ilike.${userEmail},apoderado_suplente_email.ilike.${userEmail}`);

  if (targetColegioId) {
    matQuery = matQuery.eq("colegio_id", targetColegioId);
  }

  const { data: mats, error: matErr } = await matQuery;

  if (matErr) {
    console.error("[apoderados.server] Error consultando matriculas:", matErr);
  }

  const alumnoIds = new Set<string>();
  for (const m of mats ?? []) {
    if (m.alumno_id) alumnoIds.add(m.alumno_id);
  }

  let pupils: SecurePupil[] = [];

  // 2. Si encontramos alumnos vinculados por matrícula, consultar tabla alumnos
  if (alumnoIds.size > 0) {
    const { data: alumnosList, error: alErr } = await supabaseAdmin
      .from("alumnos")
      .select("id, nombres, apellidos, rut, numero_lista, curso_id, colegio_id")
      .in("id", Array.from(alumnoIds));

    if (!alErr && alumnosList && alumnosList.length > 0) {
      const cursoIds = alumnosList.map((a: any) => a.curso_id).filter(Boolean);
      let cursosMap = new Map<string, { id: string; nombre: string; nivel?: string | null }>();
      if (cursoIds.length > 0) {
        const { data: cList } = await supabaseAdmin
          .from("cursos")
          .select("id, nombre, nivel")
          .in("id", cursoIds);
        cursosMap = new Map((cList ?? []).map((c: any) => [c.id, c]));
      }

      pupils = alumnosList.map((a: any) => {
        const c = cursosMap.get(a.curso_id);
        return {
          id: a.id,
          nombres: a.nombres,
          apellidos: a.apellidos,
          rut: a.rut,
          numero_lista: a.numero_lista,
          curso_id: a.curso_id,
          curso_nombre: c?.nombre ?? "Sin curso",
          nivel: c?.nivel ?? null,
          colegio_id: a.colegio_id ?? targetColegioId,
        };
      });
    }
  }

  // 3. Fallback: Buscar en la tabla alumnos si el campo apoderado contiene el correo
  if (pupils.length === 0) {
    let alQuery = supabaseAdmin
      .from("alumnos")
      .select("id, nombres, apellidos, rut, numero_lista, curso_id, colegio_id")
      .ilike("apoderado", `%${userEmail}%`)
      .limit(10);

    if (targetColegioId) {
      alQuery = alQuery.eq("colegio_id", targetColegioId);
    }

    const { data: byApoderadoField, error: byApErr } = await alQuery;

    if (!byApErr && byApoderadoField && byApoderadoField.length > 0) {
      const cursoIds = byApoderadoField.map((a: any) => a.curso_id).filter(Boolean);
      let cursosMap = new Map<string, { id: string; nombre: string; nivel?: string | null }>();
      if (cursoIds.length > 0) {
        const { data: cList } = await supabaseAdmin
          .from("cursos")
          .select("id, nombre, nivel")
          .in("id", cursoIds);
        cursosMap = new Map((cList ?? []).map((c: any) => [c.id, c]));
      }

      pupils = byApoderadoField.map((a: any) => {
        const c = cursosMap.get(a.curso_id);
        return {
          id: a.id,
          nombres: a.nombres,
          apellidos: a.apellidos,
          rut: a.rut,
          numero_lista: a.numero_lista,
          curso_id: a.curso_id,
          curso_nombre: c?.nombre ?? "Sin curso",
          nivel: c?.nivel ?? null,
          colegio_id: a.colegio_id ?? targetColegioId,
        };
      });
    }
  }

  return pupils;
}

/**
 * Valida de forma estricta que un estudiante pertenezca al apoderado autenticado
 * antes de entregar información confidencial de notas, asistencia u hoja de vida.
 */
export async function assertApoderadoOwnsAlumno(
  uid: string,
  alumnoId: string,
  colegioId: string
): Promise<void> {
  const authorizedPupils = await getApoderadoAlumnosImpl(uid, colegioId);
  const isAuthorized = authorizedPupils.some((p) => p.id === alumnoId);

  if (!isAuthorized) {
    // También verificar si el usuario tiene rol de personal (docente, utp, director, admin)
    const { data: staffRole } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", uid)
      .eq("colegio_id", colegioId)
      .in("role", ["admin", "utp", "direccion", "inspectoria", "docente"])
      .maybeSingle();

    if (!staffRole) {
      throw new Error("No tienes autorización para acceder a los datos de este estudiante.");
    }
  }
}

/**
 * Obtiene los registros académicos de un estudiante asegurando validación Zero-Trust.
 */
export async function getFichaAlumnoApoderadoImpl(
  uid: string,
  alumnoId: string,
  colegioId?: string
) {
  let targetColegioId = colegioId;
  if (!targetColegioId) {
    const { data: alRow } = await supabaseAdmin
      .from("alumnos")
      .select("colegio_id")
      .eq("id", alumnoId)
      .maybeSingle();
    if (alRow?.colegio_id) {
      targetColegioId = alRow.colegio_id;
    }
  }

  if (!targetColegioId) {
    throw new Error("No fue posible determinar el establecimiento del estudiante.");
  }

  // Verificación estricta de autorización
  await assertApoderadoOwnsAlumno(uid, alumnoId, targetColegioId);

  const [asis, califs, asigs, atrasos, anots] = await Promise.all([
    supabaseAdmin
      .from("asistencias")
      .select("fecha, estado")
      .eq("alumno_id", alumnoId)
      .order("fecha", { ascending: false })
      .limit(300),
    supabaseAdmin
      .from("calificaciones")
      .select("asignatura_id, nota, descripcion, fecha, ponderacion")
      .eq("alumno_id", alumnoId)
      .order("fecha", { ascending: false }),
    supabaseAdmin
      .from("asignaturas")
      .select("id, nombre, color")
      .eq("colegio_id", targetColegioId),
    supabaseAdmin
      .from("atrasos")
      .select("fecha, hora, motivo, justificado")
      .eq("alumno_id", alumnoId)
      .order("fecha", { ascending: false })
      .limit(50),
    supabaseAdmin
      .from("anotaciones")
      .select("fecha, tipo, categoria, descripcion")
      .eq("alumno_id", alumnoId)
      .order("fecha", { ascending: false })
      .limit(50),
  ]);

  return {
    asis: asis.data ?? [],
    califs: califs.data ?? [],
    asigs: asigs.data ?? [],
    atrasos: atrasos.data ?? [],
    anots: anots.data ?? [],
  };
}

/**
 * Autentica o activa la cuenta de un apoderado en su primer ingreso mediante la clave genérica
 * ('A' + RUN del estudiante, ej: A12345678K), solicitando validación de email para la activación.
 */
export async function loginOrActivateApoderadoImpl(emailInput: string, passwordInput: string) {
  const email = emailInput.trim().toLowerCase();
  const password = passwordInput.trim();

  // 1. Buscar si el usuario ya existe en Supabase Auth
  const existingUserId = await findUserByEmail(email);
  if (existingUserId) {
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(existingUserId);
    const u = userRes?.user;
    if (!u) {
      throw new Error("No se pudo obtener información del usuario");
    }
    // Si la cuenta aún no está confirmada por email:
    if (!u.email_confirmed_at && !u.confirmed_at) {
      return {
        status: "activation_required" as const,
        email,
        message: "Tu cuenta de apoderado está registrada pero pendiente de activación. Revisa tu correo o solicita reenviar el enlace de activación.",
      };
    }
    // Usuario ya existe y está activo: proceder a login regular con contraseña
    return {
      status: "ready_to_signin" as const,
      email,
    };
  }

  // 2. Si el usuario NO existe en Auth: verificar si es un apoderado en matriculas o alumnos
  const { data: mats, error: matErr } = await supabaseAdmin
    .from("matriculas")
    .select("id, colegio_id, estudiante_rut, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_email, apoderado_suplente_email")
    .or(`apoderado_titular_email.ilike.${email},apoderado_suplente_email.ilike.${email}`);

  if (matErr) {
    console.error("Error buscando matriculas:", matErr);
  }

  const { data: alumnosByField } = await supabaseAdmin
    .from("alumnos")
    .select("id, colegio_id, rut, apoderado")
    .ilike("apoderado", `%${email}%`);

  const studentRuts = new Set<string>();
  let primaryColegioId: string | null = null;
  let apoderadoNombre: string | null = null;

  for (const m of mats ?? []) {
    if (m.estudiante_rut) studentRuts.add(cleanRut(m.estudiante_rut));
    if (!primaryColegioId && m.colegio_id) primaryColegioId = m.colegio_id;
    if (!apoderadoNombre && m.apoderado_titular_nombres) {
      apoderadoNombre = `${m.apoderado_titular_nombres} ${m.apoderado_titular_apellidos ?? ""}`.trim();
    }
  }

  for (const a of alumnosByField ?? []) {
    if (a.rut) studentRuts.add(cleanRut(a.rut));
    if (!primaryColegioId && a.colegio_id) primaryColegioId = a.colegio_id;
  }

  if (studentRuts.size === 0 || !primaryColegioId) {
    return {
      status: "unregistered_email" as const,
      message: "Este correo no figura registrado como apoderado en ningún establecimiento del sistema. Verifica que sea el mismo correo que informaste en la ficha de matrícula.",
    };
  }

  // 3. Validar si la contraseña enviada coincide con el formato genérico de primer ingreso:
  // "A" + [RUT sin puntos ni guión]
  const normalizedInputPassword = password.toUpperCase().replace(/[\.\-\s]/g, "");
  const validInitialPasswords = Array.from(studentRuts).map((r) => `A${r.toUpperCase()}`);

  const isPasswordMatch = validInitialPasswords.includes(normalizedInputPassword);

  if (!isPasswordMatch) {
    return {
      status: "invalid_initial_password" as const,
      message: "La clave inicial no coincide con el RUN de tu estudiante. Recuerda que para el primer ingreso tu clave es la letra 'A' mayúscula seguida del RUT de tu pupilo (ejemplo: A12345678K).",
    };
  }

  // 4. Clave genérica válida! Crear la cuenta en Supabase Auth y solicitar confirmación de correo
  const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: false, // Requiere validación de correo para activarse
    user_metadata: {
      nombre: apoderadoNombre || "Apoderado",
      role: "apoderado",
      must_change_password: true,
    },
  });

  if (createErr) {
    throw new Error(`Error creando la cuenta de apoderado: ${createErr.message}`);
  }

  const newUserId = newUser.user.id;

  // Asignar rol y colegio. La familia se registra como «viewer»: el enum app_role no tiene
  // «apoderado» y la base reconoce a la familia por la regla C1 (correo de la matrícula o de la
  // ficha del pupilo). Antes se insertaba «apoderado» y la inserción fallaba sin aviso.
  const { error: rolErr } = await supabaseAdmin.from("user_roles").insert({
    user_id: newUserId,
    colegio_id: primaryColegioId,
    role: "viewer",
  } as never);
  if (rolErr) {
    // Sin rol la cuenta quedaría inutilizable: se elimina la cuenta recién creada para que el
    // apoderado pueda reintentar.
    await supabaseAdmin.auth.admin.deleteUser(newUserId).catch(() => undefined);
    throw new Error(`No se pudo asignar el acceso de apoderado: ${rolErr.message}`);
  }

  await supabaseAdmin.from("profiles").upsert({
    user_id: newUserId,
    email,
    colegio_id: primaryColegioId,
    nombre: apoderadoNombre || "Apoderado",
  } as never);

  // Enviar email de confirmación / activación. supabase-js devuelve el error (no lo lanza): se revisa
  // y se registra, para no informar «enviado» cuando el proveedor lo rechazó.
  const { error: errCorreo } = await supabaseAdmin.auth.resend({ type: "signup", email });
  const envio = resultadoAuth(errCorreo);
  await registrarEnvio({
    colegioId: primaryColegioId,
    tipo: "activacion_apoderado",
    destinatario: email,
    proveedor: "supabase_auth",
    resultado: envio,
    referencia: "portal-apoderados",
  });
  if (errCorreo) {
    console.warn("Aviso al enviar correo de activación:", errCorreo.code, errCorreo.message);
    return {
      status: "activation_sent" as const,
      email,
      message:
        "Tu cuenta quedó creada, pero no pudimos enviar el correo de activación. Usa «Reenviar correo de activación» en unos minutos; si sigue fallando, avisa al colegio.",
    };
  }

  return {
    status: "activation_sent" as const,
    email,
    message: "¡Cuenta creada exitosamente! Hemos enviado un correo de validación a tu dirección de email para activar tu acceso. Por favor ábrelo y pulsa en el enlace de activación.",
  };
}

/**
 * Reenvía el correo de activación para cuentas de apoderados pendientes de verificación.
 */
export async function resendApoderadoActivationImpl(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const existingUserId = await findUserByEmail(email);
  if (!existingUserId) {
    throw new Error("No existe una cuenta registrada con este correo.");
  }

  const { error } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
  });
  const { data: perfil } = await supabaseAdmin
    .from("profiles")
    .select("colegio_id")
    .eq("user_id", existingUserId)
    .maybeSingle();
  await registrarEnvio({
    colegioId: (perfil as { colegio_id: string | null } | null)?.colegio_id ?? null,
    tipo: "reenvio_activacion",
    destinatario: email,
    proveedor: "supabase_auth",
    resultado: resultadoAuth(error),
    referencia: "portal-apoderados",
  });

  if (error) {
    console.warn("resendApoderadoActivation", error.code, error.message);
    throw new Error(
      error.code === "over_email_send_rate_limit" || error.status === 429
        ? "Se alcanzó el límite de correos por hora. Inténtalo más tarde."
        : "No se pudo enviar el correo de activación. Avisa al colegio para que revise la configuración de correo.",
    );
  }

  return { ok: true, message: "Enlace de activación reenviado correctamente." };
}

/**
 * Asegura la vinculación del colegio y rol de un apoderado tras iniciar sesión (incluyendo Google OAuth).
 */
export async function ensureApoderadoLinkedImpl(uid: string) {
  const email = await getVerifiedUserEmail(uid);

  // Verificar si ya tiene colegio asignado en user_roles
  const { data: currentRole } = await supabaseAdmin
    .from("user_roles")
    .select("colegio_id, role")
    .eq("user_id", uid)
    .maybeSingle();

  if (currentRole?.colegio_id) {
    return { colegioId: currentRole.colegio_id, role: currentRole.role };
  }

  // Si no tiene colegio asignado, buscar en matriculas
  const { data: mats } = await supabaseAdmin
    .from("matriculas")
    .select("colegio_id")
    .or(`apoderado_titular_email.ilike.${email},apoderado_suplente_email.ilike.${email}`)
    .limit(1);

  let targetColegioId = mats?.[0]?.colegio_id;

  if (!targetColegioId) {
    const { data: als } = await supabaseAdmin
      .from("alumnos")
      .select("colegio_id")
      .ilike("apoderado", `%${email}%`)
      .limit(1);
    targetColegioId = als?.[0]?.colegio_id;
  }

  if (targetColegioId) {
    // supabase-js devuelve el error en vez de lanzarlo: se revisa explícitamente.
    const { error: rolErr } = await supabaseAdmin.from("user_roles").upsert({
      user_id: uid,
      colegio_id: targetColegioId,
      role: "viewer",
    } as never, { onConflict: "user_id,colegio_id,role" });
    if (rolErr) console.warn("[ensureApoderadoLinked] No se pudo asignar el rol viewer:", rolErr.code, rolErr.message);

    await supabaseAdmin
      .from("profiles")
      .update({ colegio_id: targetColegioId })
      .eq("user_id", uid);

    return { colegioId: targetColegioId, role: "apoderado" };
  }

  return { colegioId: null, role: "apoderado" };
}

/**
 * Consulta las publicaciones activas de la Intranet para el colegio del usuario autenticado de forma segura.
 */
export async function getIntranetPublicacionesSecureImpl(
  uid: string,
  colegioId?: string
) {
  let targetColegioId: string | null | undefined = colegioId;
  if (!targetColegioId) {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("colegio_id")
      .eq("user_id", uid)
      .maybeSingle();
    targetColegioId = prof?.colegio_id;
  }

  if (!targetColegioId) {
    const email = await getVerifiedUserEmail(uid);
    const { data: mats } = await supabaseAdmin
      .from("matriculas")
      .select("colegio_id")
      .or(`apoderado_titular_email.ilike.${email},apoderado_suplente_email.ilike.${email}`)
      .limit(1)
      .maybeSingle();
    targetColegioId = mats?.colegio_id;
  }

  if (!targetColegioId) return [];

  const { data, error } = await supabaseAdmin
    .from("intranet_publicaciones")
    .select("*")
    .eq("colegio_id", targetColegioId)
    .eq("activo", true)
    .order("fijado", { ascending: false })
    .order("fecha_publicacion", { ascending: false });

  if (error) {
    console.error("[getIntranetPublicacionesSecureImpl] Error:", error);
    return [];
  }
  return data ?? [];
}

/**
 * Consulta los documentos oficiales para el colegio del usuario autenticado de forma segura.
 */
export async function getIntranetDocumentosSecureImpl(
  uid: string,
  colegioId?: string
) {
  let targetColegioId: string | null | undefined = colegioId;
  if (!targetColegioId) {
    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("colegio_id")
      .eq("user_id", uid)
      .maybeSingle();
    targetColegioId = prof?.colegio_id;
  }

  if (!targetColegioId) {
    const email = await getVerifiedUserEmail(uid);
    const { data: mats } = await supabaseAdmin
      .from("matriculas")
      .select("colegio_id")
      .or(`apoderado_titular_email.ilike.${email},apoderado_suplente_email.ilike.${email}`)
      .limit(1)
      .maybeSingle();
    targetColegioId = mats?.colegio_id;
  }

  if (!targetColegioId) return [];

  const { data, error } = await supabaseAdmin
    .from("intranet_documentos")
    .select("*")
    .eq("colegio_id", targetColegioId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[getIntranetDocumentosSecureImpl] Error:", error);
    return [];
  }
  return data ?? [];
}

