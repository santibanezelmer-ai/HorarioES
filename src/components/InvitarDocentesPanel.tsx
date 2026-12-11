// «Invitar docentes»: el administrador genera un enlace exclusivo del colegio, con vencimiento y
// revocable, y lo comparte por WhatsApp o correo. Se usa en Ajustes y en la página Docentes.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Copy, Link2, Mail, MessageCircle, Plus, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  crearEnlaceDocentes,
  listarEnlacesDocentes,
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
  const clave = ["enlaces-docentes", colegioId];

  const { data: enlaces, error } = useQuery({
    queryKey: clave,
    queryFn: () => listarEnlacesDocentes({ data: { accessToken, colegioId } }),
    retry: false,
  });

  const crear = useMutation({
    mutationFn: () => crearEnlaceDocentes({ data: { accessToken, colegioId, dias } }),
    onSuccess: () => {
      toast.success("Enlace creado. Ya puedes compartirlo.");
      qc.invalidateQueries({ queryKey: clave });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo crear el enlace"),
  });
  const revocar = useMutation({
    mutationFn: (id: string) => revocarEnlaceDocentes({ data: { accessToken, id } }),
    onSuccess: () => {
      toast.success("Enlace revocado: ya no sirve para unirse.");
      qc.invalidateQueries({ queryKey: clave });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo revocar"),
  });

  if (error) return null; // sin permisos de administrador
  if (!enlaces) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const origen = typeof window !== "undefined" ? window.location.origin : "";
  const copiar = async (texto: string, aviso: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success(aviso);
    } catch {
      toast.error("No se pudo copiar. Mantén presionado el enlace para copiarlo.");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Genera un enlace exclusivo de <b className="text-foreground">{colegioNombre}</b> y compártelo.
        Cada docente que lo abra se registra o inicia sesión, acepta la invitación y queda en el
        colegio con rol <b className="text-foreground">Docente</b>. Puedes revocarlo cuando quieras.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          Vigencia
          <select
            className="mt-1 block bg-input border border-border rounded-xl px-3 h-9 text-sm text-foreground focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
            value={dias}
            onChange={(e) => setDias(Number(e.target.value))}
          >
            {DIAS_VIGENCIA.map((d) => (
              <option key={d} value={d}>
                {d === 1 ? "1 día" : `${d} días`}
              </option>
            ))}
          </select>
        </label>
        <Button onClick={() => crear.mutate()} disabled={crear.isPending}>
          <Plus className="w-4 h-4 mr-2" />
          {crear.isPending ? "Generando…" : "Generar enlace"}
        </Button>
      </div>

      <div className="space-y-2">
        {enlaces.length === 0 && (
          <p className="text-sm text-muted-foreground">Aún no has generado enlaces.</p>
        )}
        {enlaces.map((e) => {
          const url = urlEnlaceDocentes(origen, e.token);
          const mensaje = mensajeCompartir(colegioNombre, url, e.expires_at);
          const vigente = e.estado === "vigente";
          return (
            <div key={e.id} className="p-3 bg-surface-2 rounded-xl text-sm space-y-2">
              <div className="flex flex-wrap items-center gap-2 justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 className="w-4 h-4 text-primary shrink-0" />
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${ESTADO_CLASE[e.estado]}`}>
                    {ESTADO_TEXTO[e.estado]}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {vigente ? `Vence el ${fecha(e.expires_at)}` : `Creado el ${fecha(e.created_at)}`} ·{" "}
                    {e.personas.length === 1 ? "1 docente se unió" : `${e.personas.length} docentes se unieron`}
                  </span>
                </div>
              </div>
              {vigente && (
                <>
                  <div className="font-mono text-[11px] break-all bg-surface rounded-lg px-2 py-1.5 border border-border select-all">
                    {url}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => copiar(url, "Enlace copiado")}>
                      <Copy className="w-4 h-4 mr-1.5" /> Copiar
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
                      </a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a
                        href={`mailto:?subject=${encodeURIComponent(`Invitación a ${colegioNombre} en HorarioES`)}&body=${encodeURIComponent(mensaje)}`}
                      >
                        <Mail className="w-4 h-4 mr-1.5" /> Correo
                      </a>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={revocar.isPending}
                      onClick={() => {
                        if (window.confirm("¿Revocar este enlace? Nadie más podrá unirse con él.")) {
                          revocar.mutate(e.id);
                        }
                      }}
                    >
                      <Ban className="w-4 h-4 mr-1.5" /> Revocar
                    </Button>
                  </div>
                </>
              )}
              {e.personas.length > 0 && (
                <ul className="text-xs text-muted-foreground space-y-0.5">
                  {e.personas.map((p, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-success" />
                      <span className="text-foreground">{p.nombre}</span>
                      <span>
                        · {fecha(p.fecha)}
                        {p.resultado === "ya_miembro" ? " · ya pertenecía al colegio" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
