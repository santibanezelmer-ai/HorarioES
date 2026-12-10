// Etiqueta semántica de estado. Un único sistema visual para matrícula, documentos, tareas,
// entregas, planificaciones y autorizaciones (estadoVisual traduce cada estado a un tono).
import { cn } from "@/lib/utils";
import { TONO_SUAVE, type Tono } from "./tonos";

export type DominioEstado =
  "matricula" | "documento" | "tarea" | "entrega" | "planificacion" | "autorizacion";

const MAPA: Record<DominioEstado, Record<string, { tono: Tono; etiqueta: string }>> = {
  matricula: {
    borrador: { tono: "neutral", etiqueta: "Borrador" },
    solicitada: { tono: "info", etiqueta: "Solicitada" },
    en_revision: { tono: "advertencia", etiqueta: "En revisión" },
    observada: { tono: "advertencia", etiqueta: "Observada" },
    verificada: { tono: "info", etiqueta: "Verificada" },
    aprobada: { tono: "exito", etiqueta: "Aprobada" },
    rechazada: { tono: "peligro", etiqueta: "Rechazada" },
    retirada: { tono: "neutral", etiqueta: "Retirada" },
  },
  documento: {
    pendiente: { tono: "advertencia", etiqueta: "Pendiente" },
    aprobado: { tono: "exito", etiqueta: "Aprobado" },
    rechazado: { tono: "peligro", etiqueta: "Rechazado" },
  },
  tarea: {
    pendiente: { tono: "advertencia", etiqueta: "Pendiente" },
    entregada: { tono: "info", etiqueta: "Entregada" },
    revisada: { tono: "exito", etiqueta: "Revisada" },
    atrasada: { tono: "peligro", etiqueta: "Atrasada" },
  },
  entrega: {
    pendiente: { tono: "advertencia", etiqueta: "Pendiente" },
    entregada: { tono: "info", etiqueta: "Entregada" },
    revisada: { tono: "exito", etiqueta: "Revisada" },
    atrasada: { tono: "peligro", etiqueta: "Atrasada" },
  },
  planificacion: {
    pendiente: { tono: "advertencia", etiqueta: "Pendiente" },
    entregada: { tono: "info", etiqueta: "Entregada" },
    revisada: { tono: "primario", etiqueta: "Revisada" },
    aprobada: { tono: "exito", etiqueta: "Aprobada" },
  },
  autorizacion: {
    pendiente: { tono: "advertencia", etiqueta: "Pendiente" },
    autorizada: { tono: "exito", etiqueta: "Autorizada" },
    rechazada: { tono: "peligro", etiqueta: "Rechazada" },
  },
};

export function estadoVisual(
  dominio: DominioEstado,
  estado: string,
): { tono: Tono; etiqueta: string } {
  return MAPA[dominio][estado] ?? { tono: "neutral", etiqueta: estado.replace(/_/g, " ") };
}

interface Props {
  /** Tono directo, o dominio + estado para usar el mapa común. */
  tono?: Tono;
  dominio?: DominioEstado;
  estado?: string;
  children?: React.ReactNode;
  className?: string;
  punto?: boolean;
}

export function StatusPill({ tono, dominio, estado, children, className, punto = true }: Props) {
  const v = dominio && estado ? estadoVisual(dominio, estado) : null;
  const t = tono ?? v?.tono ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        TONO_SUAVE[t],
        className,
      )}
    >
      {punto && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children ?? v?.etiqueta}
    </span>
  );
}
