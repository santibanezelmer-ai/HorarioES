// Calcula notificaciones automáticas a partir de los datos existentes.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useColegioConfig } from "@/lib/use-colegio-config";
import { asistenciaHoyCursos, docentesNombres } from "@/lib/consultas-compartidas";
import { obtenerResumenAlertas } from "@/lib/alertas-convivencia";

export type NotifSeverity = "info" | "warning" | "critical";
export interface Notif {
  id: string;
  title: string;
  detail?: string;
  severity: NotifSeverity;
  to?: string;
  actionLabel?: string;
  secondaryTo?: string;
  secondaryActionLabel?: string;
  count?: number;
}

export function useNotificaciones() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const { data: cfg } = useColegioConfig();
  const qc = useQueryClient();

  return useQuery({
    queryKey: ["notificaciones", colegioId, cfg],
    enabled: !!colegioId && !!cfg,
    staleTime: 60_000,
    queryFn: async (): Promise<Notif[]> => {
      const sinceLibro = new Date(); sinceLibro.setDate(sinceLibro.getDate() - (cfg!.alerta_libro_dias));
      const since30 = new Date(); since30.setDate(since30.getDate() - 30);
      const sinceISO = since30.toISOString().slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);

      const [docentes, libroReciente, ultimoRegistroLibro, asisToday, resumen] = await Promise.all([
        docentesNombres(qc, colegioId!),
        supabase.from("libro_clases").select("docente_id,fecha").eq("colegio_id", colegioId!)
          .gte("fecha", sinceLibro.toISOString().slice(0, 10)),
        supabase.from("libro_clases").select("fecha").eq("colegio_id", colegioId!)
          .order("fecha", { ascending: false }).limit(1).maybeSingle(),
        asistenciaHoyCursos(qc, colegioId!, today),
        // Riesgo de asistencia, atrasos y retiros: agregados en la base (sin límite de filas)
        obtenerResumenAlertas(colegioId!, sinceISO, cfg!),
      ]);

      const out: Notif[] = [];
      const totalDocentes = (docentes.data ?? []).length;
      const recentDoc = new Set((libroReciente.data ?? []).map((l) => l.docente_id).filter(Boolean));
      const sinRegistro = (docentes.data ?? []).filter((d) => !recentDoc.has(d.id));

      if (sinRegistro.length > 0 && totalDocentes > 0) {
        // Analizar si el establecimiento entero no registra libro desde hace tiempo (>30 días o nunca)
        const fechaUltimo = ultimoRegistroLibro.data?.fecha;
        const diasDesdeUltimo = fechaUltimo
          ? Math.floor((new Date().getTime() - new Date(fechaUltimo).getTime()) / (1000 * 60 * 60 * 24))
          : null;

        if (sinRegistro.length === totalDocentes && (diasDesdeUltimo === null || diasDesdeUltimo > 30)) {
          // Inactividad global prolongada en libro de clases: contextualizar sin alarmismo falso
          out.push({
            id: "libro-inactivo-global",
            title: `Sin actividad reciente de Libro de Clases (${totalDocentes} docentes)`,
            detail: diasDesdeUltimo !== null
              ? `Último registro del establecimiento: ${fechaUltimo} (hace ${diasDesdeUltimo} días). Reanuda los registros cuando inicie el ciclo de clases.`
              : `Aún no se han ingresado clases en el libro digital este período.`,
            severity: "info",
            to: "/libro-clases",
            actionLabel: "Abrir Libro de Clases",
            secondaryTo: "/docentes",
            secondaryActionLabel: "Ver Equipo Docente",
            count: sinRegistro.length,
          });
        } else {
          // Incidencia operativa real: algunos o todos no registraron dentro de los días de tolerancia
          out.push({
            id: "libro-pendiente",
            title: `${sinRegistro.length} de ${totalDocentes} docentes sin libro de clases reciente`,
            detail: `Sin registros en los últimos ${cfg!.alerta_libro_dias} días hábiles configurados`,
            severity: "warning",
            to: "/libro-clases",
            actionLabel: "Ir a Libro de Clases",
            secondaryTo: "/docentes",
            secondaryActionLabel: "Ver Docentes",
            count: sinRegistro.length,
          });
        }
      }

      if ((asisToday.data ?? []).length === 0) {
        out.push({
          id: "asis-hoy",
          title: "Sin asistencia registrada hoy",
          detail: "Ningún curso ha registrado asistencia para la fecha actual",
          severity: "warning",
          to: "/asistencia",
          actionLabel: "Pasar Asistencia",
        });
      }

      // riesgo de inasistencia (mismos umbrales y criterio: solo «presente» cuenta como asistencia)
      const riesgo = resumen.estudiantesEnRiesgo;
      const critico = resumen.estudiantesCriticos;
      if (critico > 0) {
        out.push({ id: "riesgo-critico", title: `${critico} estudiante(s) en riesgo crítico`, detail: `Asistencia < ${cfg!.riesgo_critico_pct}%`, severity: "critical", to: "/inspectoria", count: critico });
      } else if (riesgo > 0) {
        out.push({ id: "riesgo", title: `${riesgo} estudiante(s) con riesgo de inasistencia`, detail: `Asistencia < ${cfg!.asistencia_min_pct}%`, severity: "warning", to: "/inspectoria", count: riesgo });
      }

      const atrReit = resumen.atrasosReiterados;
      if (atrReit > 0) out.push({ id: "atrasos", title: `${atrReit} estudiante(s) con atrasos reiterados`, severity: "info", to: "/inspectoria/atrasos", count: atrReit });

      const retFreq = resumen.retirosFrecuentes;
      if (retFreq > 0) out.push({ id: "retiros", title: `${retFreq} estudiante(s) con retiros frecuentes`, severity: "info", to: "/inspectoria/atrasos", count: retFreq });

      return out;
    },
  });
}
