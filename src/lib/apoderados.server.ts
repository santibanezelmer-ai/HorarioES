import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cleanRut } from "@/lib/rut";
import { findUserByEmail } from "@/lib/docentes.server";
import { ESTADOS_MATRICULA_EXCLUIDOS, ESTADOS_MATRICULA_VIGENTE } from "@/lib/correo-exacto";
import { alumnosPorCampoApoderado, matriculasDelCorreo } from "@/lib/vinculo-correo.server";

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

type Admin = typeof supabaseAdmin;

const ROLES_PERSONAL = ["admin", "utp", "direccion", "inspectoria", "docente"] as const;

/** Colegio del perfil del usuario (solo como sugerencia; la relación se valida aparte). */
async function colegioDelPerfil(db: Admin, uid: string): Promise<string | null> {
  const { data } = await db.from("profiles").select("colegio_id").eq("user_id", uid).maybeSingle();
  return (data as any)?.colegio_id ?? null;
}

/**
 * Consulta de forma segura y aislada en el servidor los alumnos vinculados al apoderado autenticado.
 * Relación legítima: matrícula aprobada del colegio con el correo exacto del apoderado (titular o
 * suplente) y estudiante del mismo colegio, o correo exacto en el campo `alumnos.apoderado`.
 */
export async function getApoderadoAlumnosImpl(
  uid: string,
  colegioId?: string
): Promise<SecurePupil[]> {
  const userEmail = await getVerifiedUserEmail(uid);

  let targetColegioId: string | null = colegioId ?? (await colegioDelPerfil(supabaseAdmin, uid));
  if (!targetColegioId) {
    const mats = await matriculasDelCorreo(supabaseAdmin, userEmail, null, "created_at");
    const vigente = mats.find(
      (m) => m.alumno_id && (ESTADOS_MATRICULA_VIGENTE as readonly string[]).includes(m.estado),
    );
    targetColegioId = vigente?.colegio_id ?? null;
  }
  if (!targetColegioId) return [];

  // 1. Matrículas aprobadas del colegio con el correo exacto del apoderado
  const mats = await matriculasDelCorreo(supabaseAdmin, userEmail, targetColegioId, "curso_asignado_id");
  const alumnoIds = new Set<string>();
  for (const m of mats) {
    if (
      m.alumno_id &&
      m.colegio_id === targetColegioId &&
      (ESTADOS_MATRICULA_VIGENTE as readonly string[]).includes(m.estado)
    ) {
      alumnoIds.add(m.alumno_id);
    }
  }

  const porId = new Map<string, any>();
  if (alumnoIds.size > 0) {
    const { data: alumnosList, error: alErr } = await supabaseAdmin
      .from("alumnos")
      .select("id, nombres, apellidos, rut, numero_lista, curso_id, colegio_id")
      .in("id", Array.from(alumnoIds))
      .eq("colegio_id", targetColegioId);
    if (alErr) console.error("[apoderados.server] Error consultando alumnos:", alErr.message);
    for (const a of (alumnosList ?? []) as any[]) {
      if (a.colegio_id === targetColegioId) porId.set(a.id, a);
    }
  }

  // 2. Correo exacto registrado en la ficha del estudiante (campo libre «apoderado»)
  for (const a of await alumnosPorCampoApoderado(supabaseAdmin, userEmail, targetColegioId)) {
    if (a.colegio_id === targetColegioId) porId.set(a.id, a);
  }

  if (porId.size === 0) return [];

  const alumnosList = [...porId.values()];
  const cursoIds = [...new Set(alumnosList.map((a) => a.curso_id).filter(Boolean))];
  let cursosMap = new Map<string, { id: string; nombre: string; nivel?: string | null }>();
  if (cursoIds.length > 0) {
    const { data: cList } = await supabaseAdmin
      .from("cursos")
      .select("id, nombre, nivel")
      .in("id", cursoIds);
    cursosMap = new Map(((cList ?? []) as any[]).map((c) => [c.id, c]));
  }

  return alumnosList.map((a) => {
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
      colegio_id: a.colegio_id,
    };
  });
}

/** Roles de personal del usuario en el colegio (sin `.maybeSingle()`: admite varios roles). */
async function esPersonalDelColegio(uid: string, colegioId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", uid)
    .eq("colegio_id", colegioId)
    .in("role", [...ROLES_PERSONAL]);
  return (data ?? []).length > 0;
}

/**
 * Valida de forma estricta que un estudiante pertenezca al apoderado autenticado
 * antes de entregar información confidencial de notas, asistencia u hoja de vida.
 * El estudiante debe pertenecer al colegio indicado: un identificador de otro colegio se rechaza
 * aunque el usuario sea personal del colegio indicado.
 */
export async function assertApoderadoOwnsAlumno(
  uid: string,
  alumnoId: string,
  colegioId: string
): Promise<void> {
  const denegado = "No tienes autorización para acceder a los datos de este estudiante.";
  const { data: alumno } = await supabaseAdmin
    .from("alumnos")
    .select("id, colegio_id")
    .eq("id", alumnoId)
    .maybeSingle();
  if (!alumno || (alumno as any).colegio_id !== colegioId) throw new Error(denegado);

  const authorizedPupils = await getApoderadoAlumnosImpl(uid, colegioId);
  if (authorizedPupils.some((p) => p.id === alumnoId)) return;

  // Personal del mismo colegio (alcance por rol pendiente del rediseño RBAC, riesgo C8)
  if (!(await esPersonalDelColegio(uid, colegioId))) throw new Error(denegado);
}

/**
 * Obtiene los registros académicos de un estudiante asegurando validación Zero-Trust.
 */
export async function getFichaAlumnoApoderadoImpl(
  uid: string,
  alumnoId: string,
  colegioId?: string
) {
  const { data: alRow } = await supabaseAdmin
    .from("alumnos")
    .select("colegio_id")
    .eq("id", alumnoId)
    .maybeSingle();
  const colegioDelAlumno: string | null = (alRow as any)?.colegio_id ?? null;

  if (!colegioDelAlumno) {
    throw new Error("No fue posible determinar el establecimiento del estudiante.");
  }
  if (colegioId && colegioId !== colegioDelAlumno) {
    throw new Error("No tienes autorización para acceder a los datos de este estudiante.");
  }
  const targetColegioId = colegioDelAlumno;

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
  // Solo coincidencias exactas del correo; se descartan matrículas rechazadas, retiradas o en borrador.
  const mats = (
    await matriculasDelCorreo(
      supabaseAdmin,
      email,
      null,
      "estudiante_rut, apoderado_titular_nombres, apoderado_titular_apellidos",
    )
  ).filter((m) => !(ESTADOS_MATRICULA_EXCLUIDOS as readonly string[]).includes(m.estado));

  const alumnosByField = await alumnosPorCampoApoderado(supabaseAdmin, email, null);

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

  // Asignar rol y colegio
  await supabaseAdmin.from("user_roles").insert({
    user_id: newUserId,
    colegio_id: primaryColegioId,
    role: "apoderado",
  } as never);

  await supabaseAdmin.from("profiles").upsert({
    user_id: newUserId,
    email,
    colegio_id: primaryColegioId,
    nombre: apoderadoNombre || "Apoderado",
  } as never);

  // Enviar email de confirmación / activación
  try {
    await supabaseAdmin.auth.resend({
      type: "signup",
      email,
    });
  } catch (resendErr) {
    console.warn("Aviso al enviar correo de activación:", resendErr);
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

  if (error) {
    throw new Error(`Error al reenviar el correo: ${error.message}`);
  }

  return { ok: true, message: "Enlace de activación reenviado correctamente." };
}

/**
 * Asegura la vinculación del colegio y rol de un apoderado tras iniciar sesión (incluyendo Google OAuth).
 */
export async function ensureApoderadoLinkedImpl(uid: string) {
  const email = await getVerifiedUserEmail(uid);

  // Verificar si ya tiene colegio asignado en user_roles (puede tener varios roles: sin maybeSingle)
  const { data: currentRoles } = await supabaseAdmin
    .from("user_roles")
    .select("colegio_id, role")
    .eq("user_id", uid)
    .not("colegio_id", "is", null)
    .limit(1);
  const currentRole = (currentRoles ?? [])[0] as { colegio_id: string; role: string } | undefined;

  if (currentRole?.colegio_id) {
    return { colegioId: currentRole.colegio_id, role: currentRole.role };
  }

  // Si no tiene colegio asignado, buscar matrícula con el correo EXACTO (titular o suplente)
  const mats = (await matriculasDelCorreo(supabaseAdmin, email, null, "created_at")).filter(
    (m) => !(ESTADOS_MATRICULA_EXCLUIDOS as readonly string[]).includes(m.estado),
  );
  let targetColegioId: string | null = mats[0]?.colegio_id ?? null;

  if (!targetColegioId) {
    const als = await alumnosPorCampoApoderado(supabaseAdmin, email, null);
    targetColegioId = als[0]?.colegio_id ?? null;
  }

  if (targetColegioId) {
    // Rol institucional de familia. Antes se asignaba «viewer», que es un rol de personal; las
    // cuentas que ya lo tienen no se modifican aquí (se revisan caso a caso).
    const { error: rolErr } = await supabaseAdmin.from("user_roles").upsert(
      {
        user_id: uid,
        colegio_id: targetColegioId,
        role: "apoderado",
      } as never,
      { onConflict: "user_id,colegio_id,role", ignoreDuplicates: true },
    );
    if (rolErr) {
      console.error("[ensureApoderadoLinked] No se pudo asignar el rol apoderado:", rolErr.message);
    }

    await supabaseAdmin
      .from("profiles")
      .update({ colegio_id: targetColegioId })
      .eq("user_id", uid);

    return { colegioId: targetColegioId, role: "apoderado" };
  }

  return { colegioId: null, role: "apoderado" };
}

/**
 * Colegio cuya intranet puede leer el usuario: el indicado (o el de su perfil) solo si es
 * superadmin, tiene un rol en ese colegio o una relación exacta de apoderado allí. Si no se
 * indica colegio y el perfil no tiene uno, se usa el de su matrícula con correo exacto.
 */
async function colegioAutorizadoIntranet(
  uid: string,
  colegioId?: string,
): Promise<string | null> {
  const candidato = colegioId ?? (await colegioDelPerfil(supabaseAdmin, uid));
  const email = await getVerifiedUserEmail(uid);

  if (!candidato) {
    const mats = (await matriculasDelCorreo(supabaseAdmin, email, null, "created_at")).filter(
      (m) => !(ESTADOS_MATRICULA_EXCLUIDOS as readonly string[]).includes(m.estado),
    );
    return mats[0]?.colegio_id ?? null;
  }

  const { data: roles } = await supabaseAdmin
    .from("user_roles")
    .select("role, colegio_id")
    .eq("user_id", uid);
  const filas = (roles ?? []) as { role: string; colegio_id: string | null }[];
  if (filas.some((r) => r.role === "superadmin" && r.colegio_id === null)) return candidato;
  if (filas.some((r) => r.colegio_id === candidato)) return candidato;

  const mats = (await matriculasDelCorreo(supabaseAdmin, email, candidato, "created_at")).filter(
    (m) => !(ESTADOS_MATRICULA_EXCLUIDOS as readonly string[]).includes(m.estado),
  );
  if (mats.some((m) => m.colegio_id === candidato)) return candidato;
  if ((await alumnosPorCampoApoderado(supabaseAdmin, email, candidato)).length > 0) return candidato;
  return null;
}

/**
 * Consulta las publicaciones activas de la Intranet para el colegio del usuario autenticado de forma segura.
 */
export async function getIntranetPublicacionesSecureImpl(
  uid: string,
  colegioId?: string
) {
  const targetColegioId = await colegioAutorizadoIntranet(uid, colegioId);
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
  const targetColegioId = await colegioAutorizadoIntranet(uid, colegioId);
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

