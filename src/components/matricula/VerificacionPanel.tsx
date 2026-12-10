// Resultado de la verificación de una ficha (errores que impiden oficializar y advertencias).
import { AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";
import type { ResultadoVerificacion } from "@/lib/matricula-revision";

export function VerificacionPanel({ resultado }: { resultado: ResultadoVerificacion | null }) {
  if (!resultado) {
    return (
      <p className="text-xs text-muted-foreground">
        Esta ficha aún no se ha verificado. La verificación revisa el RUN y su dígito verificador,
        duplicados, año escolar, curso y cupo, datos obligatorios y datos del apoderado.
      </p>
    );
  }
  const fecha = resultado.revisadoEn
    ? new Date(resultado.revisadoEn).toLocaleString("es-CL", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : null;
  return (
    <div className="space-y-3">
      <div
        className={`flex items-center gap-2 text-xs font-semibold ${resultado.ok ? "text-success" : "text-destructive"}`}
      >
        {resultado.ok ? <CheckCircle2 className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
        {resultado.ok
          ? "Sin errores: la ficha se puede oficializar"
          : `${resultado.errores.length} ${resultado.errores.length === 1 ? "error impide" : "errores impiden"} oficializar`}
        {fecha && <span className="font-normal text-muted-foreground">· revisada {fecha}</span>}
      </div>
      {resultado.errores.length > 0 && (
        <ul className="space-y-1.5">
          {resultado.errores.map((h, i) => (
            <li
              key={`e${i}`}
              className="text-xs rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-foreground"
            >
              {h.mensaje}
            </li>
          ))}
        </ul>
      )}
      {resultado.advertencias.length > 0 && (
        <ul className="space-y-1.5">
          {resultado.advertencias.map((h, i) => (
            <li
              key={`a${i}`}
              className="text-xs rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-foreground flex gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
              <span>{h.mensaje}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
