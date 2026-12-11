// Inscripción de docentes con enlace general del colegio (reutilizable, con vencimiento y
// revocable) y revisión de solicitudes. Se usa en Docentes y en Ajustes, solo administradores.
// Es una alternativa a las invitaciones por correo, que siguen disponibles.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Check, Copy, Link2, Mail, MessageCircle, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  aprobarSolicitudDocente,
  crearEnlaceDocentes,
  listarEnlacesDocentes,
  listarSolicitudesDocentes,
  rechazarSolicitudDocente,
  revocarEnlaceDocentes,
} from "@/lib/invitacion-docentes.functions";
import {
  DIAS_VIGENCIA,
  DIAS_VIGENCIA_POR_DEFECTO,
  mensajeCompartir,
  urlEnlaceDocentes,
} from "@/lib/invitacion-docentes.shared";

const ESTADO_TEXTO = { vigente: "Vigente", vencido: "Vencido", revocado: "Revocado" } as const;
const ESTADO_CLASE = {
  vigente: "bg-success/15 text-success",
  vencido: "bg-muted text-muted-foreground",
  revocado: "bg-destructive/15 text-destructive",
} as const;
const fecha = (v: string) =>
  new Date(v).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
const selectCls =
  "bg-input border border-border rounded-xl px-3 h-9 text-sm text-foreground focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30";

async function copiar(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success("Enlace copiado");
  } catch {
    toast.error("No se pudo copiar. Mantén presionado el enlace para copiarlo.");
  }
}

export function InvitarDocentesPanel({
  colegioId,
  colegioNombre,
  accessToken,
}: {
  colegioId: string;
  colegioNombre: string;
  accessToken: string;
}) {
  const qc = useQueryClient();
  const [dias, setDias] = useState<number>(DIAS_VIGENCIA_POR_DEFECTO);
  const [verTodos, setVerTodos] = useState(false);
  const claveEnlaces = ["enlaces-docentes", colegioId];
  const claveSolicitudes = ["solicitudes-docentes", colegioId];

  const { data: enlaces, error } = useQuery({
    queryKey: claveEnlaces,
    queryFn: () => listarEnlacesDocentes({ data: { accessToken, colegioId } }),
    retry: false,
  });
  const crear = useMutation({
    mutationFn: () => crearEnlaceDocentes({ data: { accessToken, colegioId, dias } }),
    onSuccess: async (e) => {
      qc.invalidateQueries({ queryKey: claveEnlaces });
      await copiar(urlEnlaceDocentes(window.location.origin, e.token));
      toast.success("Enlace de inscripción generado y copiado");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo crear el enlace"),
  });
  const revocar = useMutation({
    mutationFn: (id: string) => revocarEnlaceDocentes({ data: { accessToken, id } }),
    onSuccess: () => {
      toast.success("Enlace revocado: ya no sirve para inscribirse.");
      qc.invalidateQueries({ queryKey: claveEnlaces });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo revocar"),
  });

  if (error) return null; // sin permisos de administrador
  if (!enlaces) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const origen = window.location.origin;
  const activo = enlaces.find((e) => e.estado === "vigente");
  const urlActivo = activo ? urlEnlaceDocentes(origen, activo.token) : "";
  const mensaje = activo ? mensajeCompartir(colegioNombre, urlActivo, activo.expires_at) : "";
  const otros = enlaces.filter((e) => e !== activo);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Un solo enlace de <b className="text-foreground">{colegioNombre}</b> para todos los docentes,
          sin ingresar correos. Cada docente se registra con su nombre, RUN, correo y contraseña,
          verifica su correo y envía una solicitud que tú apruebas o rechazas aquí. El rol es siempre{" "}
          <b className="text-foreground">Docente</b>.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted-foreground">
            Vigencia
            <select className={`mt-1 block ${selectCls}`} value={dias} onChange={(e) => setDias(Number(e.target.value))}>
              {DIAS_VIGENCIA.map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "1 día" : `${d} días`}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={() => crear.mutate()} disabled={crear.isPending}>
            <Plus className="w-4 h-4 mr-2" />
            {crear.isPending ? "Generando…" : "Generar enlace de inscripción"}
          </Button>
          <Button variant="outline" onClick={() => copiar(urlActivo)} disabled={!activo}>
            <Copy className="w-4 h-4 mr-2" /> Copiar enlace
          </Button>
        </div>

        {activo ? (
          <div className="p-3 bg-surface-2 rounded-xl text-sm space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="w-4 h-4 text-primary" />
              <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${ESTADO_CLASE.vigente}`}>Vigente</span>
              <span className="text-xs text-muted-foreground">
                Vence el {fecha(activo.expires_at)} · {activo.solicitudes}{" "}
                {activo.solicitudes === 1 ? "solicitud recibida" : "solicitudes recibidas"}
              </span>
            </div>
            <div className="font-mono text-[11px] break-all bg-surface rounded-lg px-2 py-1.5 border border-border select-all">
              {urlActivo}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <a href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
                </a>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={`mailto:?subject=${encodeURIComponent(`Inscripción docente en ${colegioNombre}`)}&body=${encodeURIComponent(mensaje)}`}>
                  <Mail className="w-4 h-4 mr-1.5" /> Correo
                </a>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={revocar.isPending}
                onClick={() => {
                  if (window.confirm("¿Revocar este enlace? Nadie más podrá inscribirse con él.")) revocar.mutate(activo.id);
                }}
              >
                <Ban className="w-4 h-4 mr-1.5" /> Revocar
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No hay un enlace vigente. Genera uno para compartirlo.</p>
        )}

        {otros.length > 0 && (
          <div className="text-xs">
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setVerTodos((v) => !v)}>
              {verTodos ? "Ocultar" : "Ver"} otros enlaces ({otros.length})
            </button>
            {verTodos && (
              <ul className="mt-2 space-y-1.5">
                {otros.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-2 p-2 bg-surface-2 rounded-lg">
                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${ESTADO_CLASE[e.estado]}`}>
                      {ESTADO_TEXTO[e.estado]}
                    </span>
                    <span className="text-muted-foreground">
                      Creado el {fecha(e.created_at)} · vence el {fecha(e.expires_at)} · {e.solicitudes} solicitudes
                    </span>
                    {e.estado === "vigente" && (
                      <>
                        <button type="button" className="text-primary hover:underline" onClick={() => copiar(urlEnlaceDocentes(origen, e.token))}>
                          Copiar
                        </button>
                        <button type="button" className="text-destructive hover:underline" onClick={() => revocar.mutate(e.id)}>
                          Revocar
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <SolicitudesDocentes colegioId={colegioId} accessToken={accessToken} clave={claveSolicitudes} />
    </div>
  );
}

function SolicitudesDocentes({
  colegioId,
  accessToken,
  clave,
}: {
  colegioId: string;
  accessToken: string;
  clave: string[];
}) {
  const qc = useQueryClient();
  const [verResueltas, setVerResueltas] = useState(false);
  const [vinculos, setVinculos] = useState<Record<string, string>>({});
  const { data } = useQuery({
    queryKey: clave,
    queryFn: () => listarSolicitudesDocentes({ data: { accessToken, colegioId } }),
    retry: false,
    refetchInterval: 60_000,
  });
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: clave });
    qc.invalidateQueries({ queryKey: ["enlaces-docentes", colegioId] });
    qc.invalidateQueries({ queryKey: ["docentes", colegioId] });
  };
  const aprobar = useMutation({
    mutationFn: ({ id, valor }: { id: string; valor: string }) =>
      aprobarSolicitudDocente({
        data: {
          accessToken,
          id,
          vinculo:
            valor === "nueva" || valor === "ninguna"
              ? { tipo: valor }
              : { tipo: "existente", docenteId: valor },
        },
      }),
    onSuccess: () => {
      toast.success("Solicitud aprobada: ya puede ingresar como docente.");
      refrescar();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo aprobar"),
  });
  const rechazar = useMutation({
    mutationFn: ({ id, motivo }: { id: string; motivo: string }) =>
      rechazarSolicitudDocente({ data: { accessToken, id, motivo } }),
    onSuccess: () => {
      toast.success("Solicitud rechazada");
      refrescar();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo rechazar"),
  });

  if (!data) return null;
  const pendientes = data.solicitudes.filter((s) => s.estado === "pendiente");
  const resueltas = data.solicitudes.filter((s) => s.estado !== "pendiente");
  const ocupado = aprobar.isPending || rechazar.isPending;

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold flex items-center gap-2">
        Solicitudes pendientes
        {pendientes.length > 0 && (
          <span className="text-[11px] px-1.5 rounded-full bg-primary/20 text-primary">{pendientes.length}</span>
        )}
      </h3>
      {pendientes.length === 0 && <p className="text-sm text-muted-foreground">No hay solicitudes pendientes.</p>}
      {pendientes.map((s) => {
        const valor = vinculos[s.id] ?? s.sugerida ?? "nueva";
        return (
          <div key={s.id} className="p-3 bg-surface-2 rounded-xl text-sm space-y-2">
            <div>
              <div className="font-semibold text-foreground">{s.nombre}</div>
              <div className="text-xs text-muted-foreground">
                RUN {s.run} · {s.email} · {fecha(s.created_at)}
              </div>
            </div>
            <label className="block text-xs text-muted-foreground">
              Ficha de docente
              <select
                className={`mt-1 block w-full ${selectCls}`}
                value={valor}
                onChange={(e) => setVinculos((v) => ({ ...v, [s.id]: e.target.value }))}
              >
                <option value="nueva">Crear ficha nueva con sus datos</option>
                {data.fichasLibres.map((f) => (
                  <option key={f.id} value={f.id}>
                    Vincular con: {f.nombre}
                    {f.rut ? ` (${f.rut})` : ""}
                    {f.id === s.sugerida ? " — coincide" : ""}
                  </option>
                ))}
                <option value="ninguna">No vincular ficha por ahora</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={ocupado} onClick={() => aprobar.mutate({ id: s.id, valor })}>
                <Check className="w-4 h-4 mr-1.5" /> Aprobar como docente
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-destructive"
                disabled={ocupado}
                onClick={() => {
                  const motivo = window.prompt(`¿Rechazar la solicitud de ${s.nombre}? Motivo (opcional):`, "");
                  if (motivo !== null) rechazar.mutate({ id: s.id, motivo });
                }}
              >
                <X className="w-4 h-4 mr-1.5" /> Rechazar
              </Button>
            </div>
          </div>
        );
      })}
      {resueltas.length > 0 && (
        <div className="text-xs">
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setVerResueltas((v) => !v)}>
            {verResueltas ? "Ocultar" : "Ver"} solicitudes resueltas ({resueltas.length})
          </button>
          {verResueltas && (
            <ul className="mt-2 space-y-1">
              {resueltas.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 p-2 bg-surface-2 rounded-lg">
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                      s.estado === "aprobada" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
                    }`}
                  >
                    {s.estado === "aprobada" ? "Aprobada" : "Rechazada"}
                  </span>
                  <span className="text-foreground">{s.nombre}</span>
                  <span className="text-muted-foreground">
                    {s.email}
                    {s.resuelta_at ? ` · ${fecha(s.resuelta_at)}` : ""}
                    {s.motivo_rechazo ? ` · ${s.motivo_rechazo}` : ""}
                  </span>
                  {s.estado === "rechazada" && (
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      disabled={ocupado}
                      onClick={() => aprobar.mutate({ id: s.id, valor: s.sugerida ?? "nueva" })}
                    >
                      Aprobar de todos modos
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
