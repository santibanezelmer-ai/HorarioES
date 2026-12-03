import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
  type AdminEstricto,
} from "@/lib/supabase-admin-estricto.server";
import { ErrorPublico, ServicioNoDisponible } from "@/lib/errores-servidor.server";
import { estadoPortalMatriculaImpl } from "@/lib/portal-matricula.server";
import {
  evaluarEstadoRealPortal,
  extraerFechaISO,
  fechaHoyChileISO,
  type EstadoRealPortal,
} from "@/lib/periodos-matricula.shared";

export interface PeriodoMatriculaRow {
  id: string;
  colegio_id: string;
  anio: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string | null;
  activo: boolean;
  instrucciones: string | null;
  requiere_documentos: boolean;
  created_at: string;
  updated_at: string;
}

export interface SavePeriodoInput {
  id?: string;
  anio: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin?: string | null;
  activo: boolean;
  instrucciones?: string | null;
  requiere_documentos?: boolean;
}

const ROLES_PERSONAL = [
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "docente",
  "editor",
  "viewer",
] as const;

const ROLES_GESTION = ["admin", "direccion"] as const;

function admin(): AdminEstricto {
  try {
    return getSupabaseAdminEstricto();
  } catch (e) {
    errorDeConfiguracion(e);
    throw new ServicioNoDisponible();
  }
}

function esRpcInexistente(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "42883" ||
    code === "PGRST202" ||
    msg.includes("could not find the function") ||
    msg.includes("does not exist")
  );
}

function mensajeUnicidadPeriodo(
  error: { code?: string; message?: string; details?: string } | null | undefined,
  anio: number
): string {
  const texto = `${error?.message ?? ""} ${error?.details ?? ""}`.toLowerCase();
  if (texto.includes("un_activo_por_colegio") || texto.includes("activo")) {
    return "Otro administrador activó un período al mismo tiempo. Recarga e inténtalo nuevamente.";
  }
  return `Ya existe un período de matrícula para el año ${anio} en este establecimiento. Edítalo en lugar de crear uno duplicado.`;
}

/**
 * Valida la sesión contra Supabase Auth (getUser rechaza tokens revocados),
 * resuelve el colegio desde profiles y exige membresía vigente en user_roles.
 */
async function getStaffContext(a: AdminEstricto, accessToken: string) {
  if (!accessToken || typeof accessToken !== "string") {
    throw new ErrorPublico("Sesión inválida. Vuelve a iniciar sesión.");
  }

  const { data: authData, error: authErr } = await a.auth.getUser(accessToken);
  const userId = authData?.user?.id;
  if (authErr || !userId) {
    throw new ErrorPublico("Sesión expirada o revocada. Vuelve a iniciar sesión.");
  }

  const { data: profile, error: profErr } = await a
    .from("profiles")
    .select("colegio_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (profErr) throw new ServicioNoDisponible();
  const colegioId = profile?.colegio_id as string | null | undefined;
  if (!colegioId) {
    throw new ErrorPublico("No hay un establecimiento asociado a tu cuenta.");
  }

  const [rolesRes, superRes] = await Promise.all([
    a
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("colegio_id", colegioId),
    a
      .from("user_roles")
      .select("id")
      .eq("user_id", userId)
      .eq("role", "superadmin")
      .is("colegio_id", null)
      .limit(1),
  ]);

  if (rolesRes.error || superRes.error) throw new ServicioNoDisponible();

  const roles = ((rolesRes.data ?? []) as { role: string }[]).map((r) => r.role);
  const isSuperadmin = Boolean(superRes.data?.length);
  const isStaffMember =
    isSuperadmin ||
    roles.some((r) => (ROLES_PERSONAL as readonly string[]).includes(r));

  if (!isStaffMember) {
    throw new ErrorPublico("No tienes permisos para acceder a la gestión de matrículas de este establecimiento.");
  }

  const canManage =
    isSuperadmin ||
    roles.some((r) => (ROLES_GESTION as readonly string[]).includes(r));

  return { userId, colegioId, canManage };
}

export async function getPeriodosMatriculaImpl(accessToken: string) {
  const a = admin();
  const { colegioId, canManage } = await getStaffContext(a, accessToken);

  const [periodosRes, colegioRes, portalEstado] = await Promise.all([
    a
      .from("periodos_matricula")
      .select(
        "id, colegio_id, anio, nombre, fecha_inicio, fecha_fin, activo, instrucciones, requiere_documentos, created_at, updated_at"
      )
      .eq("colegio_id", colegioId)
      .order("activo", { ascending: false })
      .order("anio", { ascending: false })
      .order("created_at", { ascending: false }),
    a
      .from("colegios")
      .select("slug, nombre, activo")
      .eq("id", colegioId)
      .maybeSingle(),
    estadoPortalMatriculaImpl().catch(() => ({
      modo: "mantenimiento" as const,
      mensaje: "No fue posible verificar el estado global del portal público.",
      documentosEnLinea: null,
    })),
  ]);

  if (periodosRes.error || colegioRes.error) throw new ServicioNoDisponible();

  const periodos = (periodosRes.data ?? []) as PeriodoMatriculaRow[];
  const activos = periodos.filter((p) => p.activo);
  const periodoActivo = activos[0] ?? null;
  const colegioActivo = Boolean(colegioRes.data?.activo);
  const hoyChile = fechaHoyChileISO();

  const estadoRealPortal: EstadoRealPortal = evaluarEstadoRealPortal({
    periodoActivo,
    colegioActivo,
    modoPortal: portalEstado.modo,
    hoyChile,
  });

  return {
    canManage,
    colegioSlug: (colegioRes.data?.slug as string | null) ?? null,
    colegioNombre: (colegioRes.data?.nombre as string | null) ?? null,
    colegioActivo,
    modoPortal: portalEstado.modo,
    mensajePortal: portalEstado.mensaje,
    hoyChile,
    estadoRealPortal,
    hayMultiplesActivos: activos.length > 1,
    periodos,
  };
}

export async function savePeriodoMatriculaImpl(
  accessToken: string,
  input: SavePeriodoInput
) {
  const a = admin();
  const { colegioId, canManage } = await getStaffContext(a, accessToken);
  if (!canManage) {
    throw new ErrorPublico(
      "Solo Administración o Dirección puede configurar los períodos de matrícula."
    );
  }

  const nombre = input.nombre.trim();
  if (nombre.length < 2) {
    throw new ErrorPublico("El nombre del período debe tener al menos 2 caracteres.");
  }

  const fechaInicio = extraerFechaISO(input.fecha_inicio);
  if (!fechaInicio) {
    throw new ErrorPublico("La fecha de inicio no corresponde a una fecha válida.");
  }

  let fechaFin: string | null = null;
  if (input.fecha_fin && input.fecha_fin.trim() !== "") {
    fechaFin = extraerFechaISO(input.fecha_fin);
    if (!fechaFin) {
      throw new ErrorPublico("La fecha de término no corresponde a una fecha válida.");
    }
    if (fechaFin < fechaInicio) {
      throw new ErrorPublico(
        "La fecha de término debe ser igual o posterior a la fecha de inicio."
      );
    }
  }

  // Verificar existencia y pertenencia ANTES de desactivar otros períodos (evita auto-DoS)
  if (input.id) {
    const { data: existe, error: exErr } = await a
      .from("periodos_matricula")
      .select("id")
      .eq("id", input.id)
      .eq("colegio_id", colegioId)
      .maybeSingle();
    if (exErr) throw new ServicioNoDisponible();
    if (!existe) {
      throw new ErrorPublico("El período indicado no existe en este establecimiento.");
    }
  }

  // 1. Intentar operación atómica en SQL (garantía estricta contra concurrencia)
  const rpcRes = await a.rpc("guardar_periodo_matricula_atomico", {
    p_colegio_id: colegioId,
    p_periodo_id: input.id ?? null,
    p_anio: input.anio,
    p_nombre: nombre,
    p_fecha_inicio: fechaInicio,
    p_fecha_fin: fechaFin,
    p_activo: input.activo,
    p_instrucciones: input.instrucciones?.trim() || null,
    p_requiere_documentos: input.requiere_documentos ?? false,
  });

  if (!rpcRes.error && rpcRes.data) {
    return rpcRes.data as PeriodoMatriculaRow;
  }

  if (rpcRes.error && !esRpcInexistente(rpcRes.error)) {
    if (rpcRes.error.code === "23505") {
      throw new ErrorPublico(mensajeUnicidadPeriodo(rpcRes.error, input.anio));
    }
    throw new ErrorPublico(rpcRes.error.message || "No se pudo guardar el período.");
  }

  // 2. Respaldo mientras la migración SQL atómica no ha sido aplicada en producción
  // Verificar duplicado por (colegio_id, anio) antes de modificar períodos activos
  let dupAnioQuery = a
    .from("periodos_matricula")
    .select("id")
    .eq("colegio_id", colegioId)
    .eq("anio", input.anio);
  if (input.id) dupAnioQuery = dupAnioQuery.neq("id", input.id);
  const { data: dupAnio, error: dupErr } = await dupAnioQuery.maybeSingle();
  if (dupErr) throw new ServicioNoDisponible();
  if (dupAnio) {
    throw new ErrorPublico(
      `Ya existe un período de matrícula para el año ${input.anio} en este establecimiento. Edítalo en lugar de crear uno duplicado.`
    );
  }

  if (input.activo) {
    let deact = a
      .from("periodos_matricula")
      .update({ activo: false, updated_at: new Date().toISOString() })
      .eq("colegio_id", colegioId)
      .eq("activo", true);
    if (input.id) deact = deact.neq("id", input.id);
    const { error: deactErr } = await deact;
    if (deactErr) throw new ServicioNoDisponible();
  }

  const payload = {
    anio: input.anio,
    nombre,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    activo: input.activo,
    instrucciones: input.instrucciones?.trim() || null,
    requiere_documentos: input.requiere_documentos ?? false,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await a
      .from("periodos_matricula")
      .update(payload)
      .eq("id", input.id)
      .eq("colegio_id", colegioId)
      .select()
      .single();
    if (error) {
      if (error.code === "23505") {
        throw new ErrorPublico(mensajeUnicidadPeriodo(error, input.anio));
      }
      throw new ServicioNoDisponible();
    }
    return data as PeriodoMatriculaRow;
  }

  const { data, error } = await a
    .from("periodos_matricula")
    .insert({ ...payload, colegio_id: colegioId } as never)
    .select()
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new ErrorPublico(mensajeUnicidadPeriodo(error, input.anio));
    }
    throw new ServicioNoDisponible();
  }
  return data as PeriodoMatriculaRow;
}

export async function togglePeriodoMatriculaImpl(
  accessToken: string,
  periodoId: string,
  activo: boolean
) {
  const a = admin();
  const { colegioId, canManage } = await getStaffContext(a, accessToken);
  if (!canManage) {
    throw new ErrorPublico(
      "Solo Administración o Dirección puede abrir o cerrar períodos de matrícula."
    );
  }

  // Verificar pertenencia ANTES de desactivar otros períodos (resuelve I-3)
  const { data: existe, error: exErr } = await a
    .from("periodos_matricula")
    .select("id")
    .eq("id", periodoId)
    .eq("colegio_id", colegioId)
    .maybeSingle();

  if (exErr) throw new ServicioNoDisponible();
  if (!existe) {
    throw new ErrorPublico("El período indicado no existe en este establecimiento.");
  }

  // 1. Intentar operación atómica en SQL
  const rpcRes = await a.rpc("activar_periodo_matricula_atomico", {
    p_colegio_id: colegioId,
    p_periodo_id: periodoId,
    p_activo: activo,
  });

  if (!rpcRes.error && rpcRes.data) {
    return rpcRes.data as PeriodoMatriculaRow;
  }

  if (rpcRes.error && !esRpcInexistente(rpcRes.error)) {
    if (rpcRes.error.code === "23505") {
      throw new ErrorPublico(
        "Otro administrador cambió el período activo al mismo tiempo. Recarga e inténtalo nuevamente."
      );
    }
    throw new ErrorPublico(rpcRes.error.message || "No se pudo cambiar el estado del período.");
  }

  // 2. Respaldo mientras la migración SQL atómica no ha sido aplicada
  if (activo) {
    const { error: deactErr } = await a
      .from("periodos_matricula")
      .update({ activo: false, updated_at: new Date().toISOString() })
      .eq("colegio_id", colegioId)
      .eq("activo", true)
      .neq("id", periodoId);
    if (deactErr) throw new ServicioNoDisponible();
  }

  const { data, error } = await a
    .from("periodos_matricula")
    .update({ activo, updated_at: new Date().toISOString() })
    .eq("id", periodoId)
    .eq("colegio_id", colegioId)
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new ErrorPublico(
        "Otro administrador activó otro período al mismo tiempo. Recarga e inténtalo nuevamente."
      );
    }
    throw new ServicioNoDisponible();
  }
  return data as PeriodoMatriculaRow;
}

export async function deletePeriodoMatriculaImpl(
  accessToken: string,
  periodoId: string
) {
  const a = admin();
  const { colegioId, canManage } = await getStaffContext(a, accessToken);
  if (!canManage) {
    throw new ErrorPublico(
      "Solo Administración o Dirección puede eliminar períodos de matrícula."
    );
  }

  const { data: existe, error: exErr } = await a
    .from("periodos_matricula")
    .select("id")
    .eq("id", periodoId)
    .eq("colegio_id", colegioId)
    .maybeSingle();

  if (exErr) throw new ServicioNoDisponible();
  if (!existe) {
    throw new ErrorPublico("El período indicado no existe en este establecimiento.");
  }

  const { count, error: countErr } = await a
    .from("matriculas")
    .select("id", { count: "exact", head: true })
    .eq("colegio_id", colegioId)
    .eq("periodo_id", periodoId);

  if (countErr) throw new ServicioNoDisponible();
  if ((count ?? 0) > 0) {
    throw new ErrorPublico(
      `No se puede eliminar este período porque tiene ${count} matrícula(s) registrada(s). Puedes cerrarlo (desactivarlo) en su lugar.`
    );
  }

  const { error } = await a
    .from("periodos_matricula")
    .delete()
    .eq("id", periodoId)
    .eq("colegio_id", colegioId);

  if (error) {
    // Protección adicional contra condición de carrera si la FK en BD es RESTRICT (23503)
    if (error.code === "23503") {
      throw new ErrorPublico(
        "No se puede eliminar este período porque tiene matrículas asociadas. Puedes cerrarlo en su lugar."
      );
    }
    throw new ServicioNoDisponible();
  }
  return { ok: true };
}
