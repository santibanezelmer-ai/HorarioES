// Corrección auditada de una matrícula oficializada: el formulario envía solo los campos que
// cambian, con motivo obligatorio, a corregir_matricula_oficializada. Debajo se muestra el
// historial de correcciones (antes → después, autor, fecha y motivo).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, PencilLine, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CAMPOS_CORREGIBLES,
  MOTIVO_MAX,
  cambiosCorreccion,
  camposQueActualizanNomina,
  erroresCorreccion,
  etiquetaCampo,
  mostrarValor,
  valorEditable,
  type CampoCorreccion,
} from "@/lib/matricula-correccion";
import { mensajeErrorMatricula } from "@/lib/matricula-revision";

const INPUT =
  "mt-1 w-full bg-surface-2 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary";

const GRUPOS = ["Estudiante", "Apoderado titular", "Apoderado suplente", "Antecedentes"] as const;

export interface CorreccionHistorial {
  id: string;
  campos: string[];
  antes: Record<string, unknown>;
  despues: Record<string, unknown>;
  motivo: string;
  corregido_por: string;
  corregido_en: string;
  alumno_despues: unknown;
}

export function useHistorialCorrecciones(matriculaId: string, habilitado = true) {
  return useQuery({
    queryKey: ["matricula-correcciones", matriculaId],
    enabled: habilitado,
    queryFn: async (): Promise<(CorreccionHistorial & { autor: string })[]> => {
      const { data, error } = await supabase
        .from("matricula_correcciones")
        .select("id, campos, antes, despues, motivo, corregido_por, corregido_en, alumno_despues")
        .eq("matricula_id", matriculaId)
        .order("corregido_en", { ascending: false });
      if (error) throw error;
      const filas = (data ?? []) as unknown as CorreccionHistorial[];
      const ids = [...new Set(filas.map((f) => f.corregido_por))];
      const nombres = new Map<string, string>();
      if (ids.length) {
        const { data: perfiles } = await supabase
          .from("profiles")
          .select("user_id, display_name")
          .in("user_id", ids);
        for (const p of perfiles ?? []) nombres.set(p.user_id, p.display_name ?? "");
      }
      return filas.map((f) => ({
        ...f,
        autor: nombres.get(f.corregido_por) || "Usuario del colegio",
      }));
    },
  });
}

export function HistorialCorrecciones({ matriculaId }: { matriculaId: string }) {
  const { data = [], isLoading, error } = useHistorialCorrecciones(matriculaId);
  if (isLoading) return <p className="text-xs text-muted-foreground">Cargando historial…</p>;
  if (error)
    return <p className="text-xs text-muted-foreground">No fue posible leer el historial.</p>;
  if (!data.length)
    return <p className="text-xs text-muted-foreground">Esta matrícula no tiene correcciones.</p>;
  return (
    <ol className="space-y-3">
      {data.map((c) => (
        <li key={c.id} className="border border-border rounded-xl p-3 bg-surface-2/40 space-y-1.5">
          <p className="text-[11px] text-muted-foreground">
            {new Date(c.corregido_en).toLocaleString("es-CL")} · {c.autor}
            {c.alumno_despues ? " · también actualizó la nómina" : ""}
          </p>
          <p className="text-xs text-foreground">
            <span className="font-semibold">Motivo:</span> {c.motivo}
          </p>
          <ul className="text-xs space-y-0.5">
            {c.campos.map((k) => (
              <li key={k}>
                <span className="text-muted-foreground">{etiquetaCampo(k)}:</span>{" "}
                <span className="line-through text-muted-foreground">
                  {mostrarValor(c.antes?.[k])}
                </span>{" "}
                →{" "}
                <span className="font-medium text-foreground">{mostrarValor(c.despues?.[k])}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function CorregirMatriculaDialog({
  matricula,
  soloLectura = false,
  oficializada = true,
  modoDocente = false,
  onClose,
}: {
  matricula: Record<string, unknown> & { id: string };
  /** Matrícula aprobada o retirada; si es false, es una ficha pendiente (sin nómina todavía). */
  oficializada?: boolean;
  /** Quien puede verificar pero no oficializar ve solo el historial. */
  soloLectura?: boolean;
  /**
   * Docente que ingresó una ficha observada: corrige y la reenvía a revisión
   * (corregir_matricula_docente). No verifica ni oficializa; no ve el historial interno.
   */
  modoDocente?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const inicial = useMemo(
    () =>
      Object.fromEntries(
        CAMPOS_CORREGIBLES.map((c) => [c.clave, valorEditable(c, matricula[c.clave])]),
      ),
    [matricula],
  );
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [motivo, setMotivo] = useState("");
  const [grupo, setGrupo] = useState<(typeof GRUPOS)[number]>("Estudiante");

  const cambios = cambiosCorreccion(matricula, valores);
  const nCambios = Object.keys(cambios).length;
  const nomina = camposQueActualizanNomina(cambios);

  const guardar = useMutation({
    mutationFn: async () => {
      // El docente puede reenviar sin cambiar datos (p. ej. si la observación era un documento).
      const errores = erroresCorreccion(cambios, motivo).filter(
        (e) => !(modoDocente && e.startsWith("No hay cambios")),
      );
      if (errores.length) throw new Error(errores.join(" · "));
      if (modoDocente) {
        const { data, error } = await supabase.rpc("corregir_matricula_docente", {
          p_matricula_id: matricula.id,
          p_cambios: cambios,
          p_respuesta: motivo.trim(),
        });
        if (error) throw error;
        return data as { campos?: string[] } | null;
      }
      const { data, error } = await supabase.rpc("corregir_matricula_oficializada", {
        p_matricula_id: matricula.id,
        p_cambios: cambios,
        p_motivo: motivo.trim(),
      });
      if (error) throw error;
      return data as { campos?: string[] } | null;
    },
    onSuccess: (r) => {
      toast.success(
        modoDocente
          ? "Ficha corregida y reenviada a revisión"
          : `Corrección registrada (${r?.campos?.length ?? nCambios} dato(s))`,
      );
      qc.invalidateQueries({ queryKey: ["matricula-detail", matricula.id] });
      qc.invalidateQueries({ queryKey: ["matricula-correcciones", matricula.id] });
      qc.invalidateQueries({ queryKey: ["matriculas-list"] });
      onClose();
    },
    onError: (e) => toast.error(mensajeErrorMatricula(e, "No se pudo registrar la corrección")),
  });

  const campo = (c: CampoCorreccion) => {
    const v = valores[c.clave] ?? "";
    const cambiado = c.clave in cambios;
    const onChange = (x: string) => setValores((p) => ({ ...p, [c.clave]: x }));
    return (
      <label key={c.clave} className="block text-[11px] font-medium text-muted-foreground">
        {c.etiqueta}
        {c.obligatorio ? " *" : ""}
        {cambiado && <span className="ml-1 text-warning">(modificado)</span>}
        {c.tipo === "sino" ? (
          <select className={INPUT} value={v} onChange={(e) => onChange(e.target.value)}>
            <option value="">Sin dato</option>
            <option value="si">Sí</option>
            <option value="no">No</option>
          </select>
        ) : (
          <input
            className={INPUT}
            type={c.tipo === "fecha" ? "date" : c.tipo === "email" ? "email" : "text"}
            value={v}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </label>
    );
  };

  return (
    <Dialog open onOpenChange={(a) => !a && onClose()}>
      <DialogContent
        ocultarCerrar
        aria-describedby={undefined}
        className="bg-surface border border-border rounded-2xl max-w-3xl w-[96vw] max-h-[92vh] p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <DialogTitle asChild>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <PencilLine className="w-4 h-4 text-primary" />{" "}
              {modoDocente
                ? "Corregir ficha observada y reenviar"
                : soloLectura
                ? "Correcciones de la matrícula"
                : oficializada
                  ? "Corregir datos de la matrícula oficializada"
                  : "Corrección auditada de la ficha"}
            </h3>
          </DialogTitle>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {modoDocente && (
          <div className="text-xs space-y-2">
            {typeof matricula.motivo_observacion_publico === "string" &&
              matricula.motivo_observacion_publico && (
                <div className="bg-warning/5 border border-warning/30 rounded-xl p-3">
                  <p className="font-bold text-warning">Observación del colegio</p>
                  <p className="text-foreground">{matricula.motivo_observacion_publico}</p>
                </div>
              )}
            <p className="text-muted-foreground">
              Corrige los antecedentes observados y explica qué hiciste. La ficha vuelve a «En
              revisión»: la verificación y la oficialización las hace Administración o Dirección.
            </p>
          </div>
        )}
        {!soloLectura && !modoDocente && (
          <p className="text-xs text-muted-foreground">
            Para errores administrativos (RUN, nombres, fechas, contacto), según el documento que
            los respalda.{" "}
            {oficializada
              ? "El número de matrícula, el curso, el estado y quién oficializó no cambian."
              : "Si la ficha estaba verificada, vuelve a «en revisión» y debe verificarse otra vez."}{" "}
            Queda registrado el valor anterior, el nuevo, el motivo y quién corrigió.
          </p>
        )}

        {!soloLectura && (
          <div className="flex gap-1.5 flex-wrap">
            {GRUPOS.map((g) => (
              <button
                key={g}
                onClick={() => setGrupo(g)}
                className={`px-3 py-1 rounded-full text-xs border ${grupo === g ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {g}
              </button>
            ))}
          </div>
        )}

        <div className="overflow-y-auto flex-1 min-h-0 space-y-4 pr-1">
          {!soloLectura && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CAMPOS_CORREGIBLES.filter((c) => c.grupo === grupo).map(campo)}
              </div>

              <label className="block text-[11px] font-medium text-muted-foreground">
                {modoDocente ? "Qué corregiste *" : "Motivo de la corrección *"}
                <textarea
                  className={`${INPUT} min-h-[64px]`}
                  maxLength={MOTIVO_MAX}
                  placeholder="Ej.: RUN mal digitado; se corrige según certificado de nacimiento."
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                />
              </label>

              {nCambios > 0 && (
                <div className="text-xs border border-border rounded-xl p-3 space-y-1">
                  <p className="font-semibold text-foreground">Se corregirán {nCambios} dato(s):</p>
                  <ul className="list-disc pl-4 text-muted-foreground">
                    {Object.entries(cambios).map(([k, v]) => (
                      <li key={k}>
                        {etiquetaCampo(k)}: {mostrarValor(matricula[k])} → {mostrarValor(v)}
                      </li>
                    ))}
                  </ul>
                  {oficializada && nomina.length > 0 && (
                    <p className="text-muted-foreground">
                      También se actualizará la nómina del curso ({nomina.join(", ")}).
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {!modoDocente && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" /> Historial de correcciones
              </h4>
              <HistorialCorrecciones matriculaId={matricula.id} />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            {soloLectura ? "Cerrar" : "Cancelar"}
          </Button>
          {!soloLectura && (
            <Button
              size="sm"
              onClick={() => guardar.mutate()}
              disabled={guardar.isPending || (nCambios === 0 && !modoDocente)}
            >
              {guardar.isPending
                ? "Registrando…"
                : modoDocente
                  ? "Corregir y reenviar a revisión"
                  : "Registrar corrección"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
