// Actas Anuales: generación oficial de actas de fin de año para cursos de 1° a 8° Básico
// con datos reales de Supabase (calificaciones y asistencia), vista previa tabular y PDF,
// exportación a Excel e impresión. Respeta RBAC y RLS; solo lectura.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  ScrollText,
  Table2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Cargando } from "@/components/institucional";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { useMyDocente } from "@/lib/use-my-docente";
import { useColegioConfig } from "@/lib/use-colegio-config";
import { useColegioActual } from "@/lib/use-colegio-actual";
import { aniosConPeriodos, semestresDelAnio } from "@/lib/informes-config";
import {
  fechaMaximaCorte,
  finDelPeriodo,
  formatoNota,
  formatoPorcentaje,
  rangoDelPeriodo,
  redondear1,
  validarFechaCorte,
} from "@/lib/informes-notas";
import { fechaCorta, hoyChile } from "@/lib/informes-fichas";
import { cargarAlumnosHistoricos, cargarCursos, cargarDatosCurso } from "@/lib/informes-datos";
import { cargarLogoParaPdf } from "@/lib/informes-logo";
import {
  construirActaAnual,
  cursosBasicosPermitidos,
  etiquetaCortaAsignatura,
  validarCursosActa,
  type ActaAnualCurso,
  type SituacionFinal,
} from "@/lib/actas-anuales";

export const Route = createFileRoute("/actas-anuales")({
  head: () => ({ meta: [{ title: "Actas anuales — HorarioES" }] }),
  component: ActasAnualesPage,
});

const SELECT =
  "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring/30";

interface GeneradoActas {
  url: string;
  nombreBase: string;
  actas: ActaAnualCurso[];
  avisoLogo: boolean;
}

function claseSituacion(sit: SituacionFinal): string {
  if (sit === "Promovido") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400";
  if (sit === "Pendiente de revisión") return "bg-warning/15 text-warning";
  return "bg-muted text-muted-foreground";
}

function ActasAnualesPage() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id ?? null;
  const roles = useUserRoles();
  const docente = useMyDocente();
  const cfg = useColegioConfig();
  const colegio = useColegioActual();

  const cursosQ = useQuery({
    queryKey: ["informes-cursos", colegioId],
    enabled: !!colegioId,
    queryFn: () => cargarCursos(colegioId!),
  });
  const cursosBasicos = useMemo(
    () => cursosBasicosPermitidos(roles.data ?? [], docente.data?.id, cursosQ.data ?? []),
    [roles.data, docente.data?.id, cursosQ.data],
  );

  const anios = useMemo(() => aniosConPeriodos(cfg.data?.periodos), [cfg.data?.periodos]);
  const [hoy, setHoy] = useState(() => hoyChile());
  const [anio, setAnio] = useState<number | null>(null);
  const [seleccionCursos, setSeleccionCursos] = useState<Set<string>>(new Set());
  const [corte, setCorte] = useState(() => hoyChile());
  const [corteManual, setCorteManual] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [exportandoXlsx, setExportandoXlsx] = useState(false);
  const [generado, setGenerado] = useState<GeneradoActas | null>(null);
  const [vista, setVista] = useState<"tabla" | "pdf">("tabla");
  const [actaActivaId, setActaActivaId] = useState<string>("");
  const iframe = useRef<HTMLIFrameElement>(null);

  const sincronizarFechaChile = (forzarAutomatica = false) => {
    const actual = hoyChile();
    setHoy(actual);
    if (forzarAutomatica || !corteManual) {
      setCorte(actual);
      if (forzarAutomatica) setCorteManual(false);
    }
    return actual;
  };

  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "hidden") return;
      const actual = hoyChile();
      setHoy(actual);
      if (!corteManual) setCorte(actual);
    };
    window.addEventListener("focus", alVolver);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.removeEventListener("focus", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [corteManual]);

  // Selección inicial: si hay 1 solo curso (p. ej. profesor jefe), se marca automáticamente;
  // si hay varios, se preselecciona el primero disponible para agilizar la consulta individual.
  const inicializado = useRef(false);
  useEffect(() => {
    if (!cursosBasicos.length) return;
    if (!inicializado.current) {
      inicializado.current = true;
      setSeleccionCursos(new Set([cursosBasicos[0].id]));
    } else {
      const validos = new Set(cursosBasicos.map((c) => c.id));
      setSeleccionCursos((s) => new Set([...s].filter((id) => validos.has(id))));
    }
  }, [cursosBasicos]);

  const anioSel = anio ?? anios.find((a) => a === Number(hoy.slice(0, 4))) ?? anios[0] ?? null;
  const semestres = anioSel ? semestresDelAnio(cfg.data?.periodos, anioSel) : null;
  const finPeriodo = semestres?.ok ? finDelPeriodo("anual", semestres.anio) : null;
  const maxCorte = semestres?.ok ? fechaMaximaCorte("anual", semestres.anio, hoy) : hoy;
  const errorCorte = semestres?.ok ? validarFechaCorte(corte, "anual", semestres.anio, hoy) : null;

  // Invalida vista previa al cambiar parámetros
  useEffect(() => {
    setGenerado((g) => {
      if (g) URL.revokeObjectURL(g.url);
      return null;
    });
  }, [anioSel, corte, seleccionCursos]);
  useEffect(() => () => setGenerado((g) => (g && URL.revokeObjectURL(g.url), null)), []);

  const informes = cfg.data?.informes;
  const faltanDatos = informes
    ? (["nombre_oficial", "provincia", "comuna", "rbd", "decreto"] as const).filter(
        (k) => !informes[k],
      )
    : [];

  const generar = async () => {
    const hoyActual = sincronizarFechaChile();
    const corteEfectivo = corteManual ? corte : hoyActual;
    if (!colegioId || !semestres?.ok || !anioSel) return;
    const err = validarFechaCorte(corteEfectivo, "anual", semestres.anio, hoyActual);
    if (err) {
      toast.error(err);
      return;
    }
    const idsOrdenados = cursosBasicos
      .filter((c) => seleccionCursos.has(c.id))
      .map((c) => c.id);
    const val = validarCursosActa(roles.data ?? [], docente.data?.id, cursosBasicos, idsOrdenados);
    if (!val.ok) {
      toast.error(val.motivo);
      return;
    }

    setGenerando(true);
    try {
      const rango = rangoDelPeriodo("anual", semestres.anio, corteEfectivo);
      const [logo, { pdf }, { DocumentoActasAnuales }, datosCursos] = await Promise.all([
        cargarLogoParaPdf(colegio.data?.logo_url),
        import("@react-pdf/renderer"),
        import("@/components/informes/ActaAnualPdf"),
        Promise.all(
          val.cursos.map(async (curso) => {
            const alumnos = await cargarAlumnosHistoricos(
              colegioId,
              curso.id,
              rango.desde,
              rango.hasta,
              anioSel,
            );
            const datos = await cargarDatosCurso(
              colegioId,
              curso,
              alumnos,
              rango.desde,
              rango.hasta,
            );
            return { curso, alumnos, datos };
          }),
        ),
      ]);

      const asistenciaMinPct = cfg.data?.asistencia_min_pct ?? 85;
      const actas = datosCursos.map(({ curso, alumnos, datos }) =>
        construirActaAnual({
          anioNumero: anioSel,
          anio: semestres.anio,
          corte: corteEfectivo,
          emision: hoyActual,
          asistenciaMinPct,
          config: informes!,
          nombreColegio: colegio.data?.nombre ?? "",
          cursoId: curso.id,
          cursoNombre: curso.nombre,
          profesorJefe: datos.profesorJefe,
          asignaturas: datos.asignaturas,
          alumnos,
          notasPorAlumno: datos.notasPorAlumno,
          asistenciaPorAlumno: datos.asistenciaPorAlumno,
          diasCurso: datos.diasCurso,
        }),
      );

      const titulo =
        actas.length === 1
          ? `Acta Anual · ${actas[0].cursoNombre} · ${anioSel}`
          : `Actas Anuales · ${actas.length} cursos · ${anioSel}`;

      const blob = await pdf(
        <DocumentoActasAnuales actas={actas} logo={logo} titulo={titulo} />,
      ).toBlob();

      const sufijo = actas.length === 1 ? actas[0].cursoNombre : `${actas.length}_cursos`;
      const nombreBase = `Actas_Anuales_${sufijo}_${anioSel}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^A-Za-z0-9_-]+/g, "_");

      setGenerado((g) => {
        if (g) URL.revokeObjectURL(g.url);
        return {
          url: URL.createObjectURL(blob),
          nombreBase,
          actas,
          avisoLogo: !!colegio.data?.logo_url && !logo,
        };
      });
      setActaActivaId(actas[0]?.cursoId ?? "");
    } catch (e) {
      toast.error(`No se pudo generar el acta anual: ${(e as Error).message}`);
    } finally {
      setGenerando(false);
    }
  };

  const descargarExcel = async () => {
    if (!generado) return;
    setExportandoXlsx(true);
    try {
      const { exportarActasExcel } = await import("@/lib/actas-anuales-excel");
      await exportarActasExcel(generado.actas, generado.nombreBase);
      toast.success("Archivo Excel exportado");
    } catch (e) {
      toast.error(`No se pudo exportar a Excel: ${(e as Error).message}`);
    } finally {
      setExportandoXlsx(false);
    }
  };

  const imprimir = () => {
    if (!generado) return;
    if (vista !== "pdf") {
      window.open(generado.url, "_blank", "noopener");
      return;
    }
    const w = iframe.current?.contentWindow;
    if (!w) return;
    try {
      w.focus();
      w.print();
    } catch {
      window.open(generado.url, "_blank", "noopener");
    }
  };

  const cargando = roles.isLoading || cursosQ.isLoading || cfg.isLoading || docente.isLoading;
  if (cargando) return <Cargando texto="Cargando Actas Anuales…" />;

  const todosCursos =
    cursosBasicos.length > 0 && cursosBasicos.every((c) => seleccionCursos.has(c.id));
  const actaActiva =
    generado?.actas.find((a) => a.cursoId === actaActivaId) ?? generado?.actas[0] ?? null;

  return (
    <div>
      <PageHeader
        icon={ScrollText}
        title="Actas anuales"
        subtitle="Actas oficiales de calificaciones y promoción escolar para cursos de 1° a 8° Básico"
      />

      {cursosBasicos.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No tienes cursos de 1° a 8° Básico disponibles"
          description="Las actas anuales las generan dirección, UTP, administración y el profesor jefe de cada curso de enseñanza básica."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          {/* Panel de parámetros */}
          <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="space-y-1.5">
              <Label htmlFor="acta-anio">Año escolar</Label>
              <select
                id="acta-anio"
                className={SELECT}
                value={anioSel ?? ""}
                onChange={(e) => {
                  setAnio(Number(e.target.value));
                  sincronizarFechaChile();
                }}
              >
                {anios.length === 0 && <option value="">Sin períodos configurados</option>}
                {anios.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="acta-corte">Fecha de corte</Label>
                <div className="flex items-center gap-2">
                  {corte !== hoy && (
                    <button
                      type="button"
                      onClick={() => sincronizarFechaChile(true)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Hoy ({fechaCorta(hoy)})
                    </button>
                  )}
                  {finPeriodo && finPeriodo > hoy && corte !== finPeriodo && (
                    <button
                      type="button"
                      onClick={() => {
                        setCorte(finPeriodo);
                        setCorteManual(true);
                      }}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Cierre ({fechaCorta(finPeriodo)})
                    </button>
                  )}
                </div>
              </div>
              <Input
                id="acta-corte"
                type="date"
                value={corte}
                max={maxCorte}
                onChange={(e) => {
                  const valor = e.target.value;
                  if (!valor) {
                    sincronizarFechaChile(true);
                  } else {
                    setCorte(valor);
                    setCorteManual(true);
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                Fecha local de Chile (America/Santiago). Puedes ajustarla para cierres oficiales o
                consultas históricas.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">
                  Cursos ({seleccionCursos.size} de {cursosBasicos.length})
                </span>
                {cursosBasicos.length > 1 && (
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary hover:underline"
                    onClick={() => {
                      sincronizarFechaChile();
                      setSeleccionCursos(
                        todosCursos ? new Set() : new Set(cursosBasicos.map((c) => c.id)),
                      );
                    }}
                  >
                    {todosCursos ? "Quitar todos" : "Todos (1°–8°)"}
                  </button>
                )}
              </div>
              <ul className="max-h-64 space-y-0.5 overflow-auto rounded-xl border border-border p-1.5">
                {cursosBasicos.map((c) => (
                  <li key={c.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--primary)]"
                        checked={seleccionCursos.has(c.id)}
                        onChange={() => {
                          sincronizarFechaChile();
                          setSeleccionCursos((s) => {
                            const next = new Set(s);
                            if (next.has(c.id)) next.delete(c.id);
                            else next.add(c.id);
                            return next;
                          });
                        }}
                      />
                      <span className="flex-1 font-medium">{c.nombre}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            {semestres && !semestres.ok && <Aviso>{semestres.motivo}</Aviso>}
            {errorCorte && <Aviso>{errorCorte}</Aviso>}
            {faltanDatos.length > 0 && (
              <Aviso>
                Faltan datos del encabezado oficial (
                {faltanDatos.join(", ").replace("nombre_oficial", "nombre oficial")}).{" "}
                <Link to="/configuracion" className="font-semibold underline">
                  Completar en Configuración
                </Link>
              </Aviso>
            )}
            {!colegio.data?.logo_url && (
              <Aviso>El colegio no tiene logotipo configurado: las actas saldrán sin logo.</Aviso>
            )}

            <Button
              className="w-full"
              onClick={generar}
              disabled={!semestres?.ok || !!errorCorte || seleccionCursos.size === 0 || generando}
            >
              <RefreshCw className={`mr-1.5 h-4 w-4 ${generando ? "animate-spin" : ""}`} />
              {generando
                ? "Generando actas…"
                : seleccionCursos.size > 1
                  ? `Generar ${seleccionCursos.size} actas`
                  : "Generar acta anual"}
            </Button>
          </section>

          {/* Panel de resultados y vista previa */}
          <section className="min-w-0 space-y-3">
            {generado && actaActiva ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3 shadow-card">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm">
                      <a href={generado.url} download={`${generado.nombreBase}.pdf`}>
                        <Download className="mr-1.5 h-4 w-4" /> Descargar PDF
                      </a>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={descargarExcel}
                      disabled={exportandoXlsx}
                    >
                      <FileSpreadsheet className="mr-1.5 h-4 w-4" />
                      {exportandoXlsx ? "Exportando…" : "Exportar Excel"}
                    </Button>
                    <Button variant="outline" size="sm" onClick={imprimir}>
                      <Printer className="mr-1.5 h-4 w-4" /> Imprimir
                    </Button>
                  </div>

                  <div className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setVista("tabla")}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                        vista === "tabla"
                          ? "bg-surface text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Table2 className="h-3.5 w-3.5" /> Tabla y estadísticas
                    </button>
                    <button
                      type="button"
                      onClick={() => setVista("pdf")}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                        vista === "pdf"
                          ? "bg-surface text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" /> Vista previa PDF
                    </button>
                  </div>
                </div>

                {generado.actas.length > 1 && vista === "tabla" && (
                  <div className="flex flex-wrap gap-1.5">
                    {generado.actas.map((a) => (
                      <button
                        key={a.cursoId}
                        type="button"
                        onClick={() => setActaActivaId(a.cursoId)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          a.cursoId === actaActiva.cursoId
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-surface text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {a.cursoNombre} ({a.estadisticas.totalEstudiantes})
                      </button>
                    ))}
                  </div>
                )}

                {vista === "pdf" ? (
                  <iframe
                    ref={iframe}
                    title="Vista previa PDF de Actas Anuales"
                    src={generado.url}
                    className="h-[78vh] w-full rounded-2xl border border-border bg-white"
                  />
                ) : (
                  <VistaTablaActa acta={actaActiva} />
                )}
              </>
            ) : (
              <EmptyState
                icon={ScrollText}
                title="Generador de Actas Anuales"
                description="Selecciona el año escolar, la fecha de corte y uno o varios cursos de 1° a 8° Básico para previsualizar el acta, descargar el PDF oficial o exportar a Excel."
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function VistaTablaActa({ acta }: { acta: ActaAnualCurso }) {
  const est = acta.estadisticas;
  return (
    <div className="space-y-3">
      {/* Encabezado y KPIs */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="text-base font-bold text-foreground">
              {acta.cursoNombre} — Acta Anual {acta.anio}
            </h2>
            <p className="text-xs text-muted-foreground">
              {acta.encabezado.nombreOficial} · Docente responsable:{" "}
              <span className="font-medium text-foreground">
                {acta.profesorJefe ?? "Sin asignar"}
              </span>{" "}
              · Corte {fechaCorta(acta.fechaCorte)}
            </p>
          </div>
          <span className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted-foreground">
            {est.totalCalificaciones} calificaciones ({est.totalCalificacionesS1} S1 ·{" "}
            {est.totalCalificacionesS2} S2)
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <KpiCard
            etiqueta="Promedio curso"
            valor={formatoNota(est.promedioGeneralCurso) || "—"}
            detalle={`S1 ${formatoNota(est.promedioS1Curso) || "—"} · S2 ${formatoNota(est.promedioS2Curso) || "—"}`}
          />
          <KpiCard
            etiqueta="Promovidos"
            valor={`${est.promovidos}`}
            detalle={
              est.promovidosPct !== null
                ? `${formatoPorcentaje(est.promovidosPct)} · Pend. revisión ${est.pendientesRevision}`
                : `Pend. revisión ${est.pendientesRevision}`
            }
          />
          <KpiCard
            etiqueta="Rango promedios"
            valor={`${formatoNota(est.mayorPromedio) || "—"} / ${formatoNota(est.menorPromedio) || "—"}`}
            detalle={`${est.evaluados} de ${est.totalEstudiantes} evaluados`}
          />
          <KpiCard
            etiqueta="Asistencia promedio"
            valor={formatoPorcentaje(est.asistenciaPromedioCurso)}
            detalle={
              est.conAsistenciaCompleta > 0
                ? `${est.conAsistenciaCompleta} con reg. completo${est.conAsistenciaIncompleta > 0 ? ` · ${est.conAsistenciaIncompleta} incomp.` : ""}`
                : "Sin registros suficientes"
            }
          />
        </div>

        {acta.avisos.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs text-foreground">
            {acta.avisos.map((av) => (
              <li key={av} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                <span>{av}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Tabla de calificaciones */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border bg-surface-2 text-left text-[11px] font-semibold uppercase text-muted-foreground">
              <th className="px-2 py-2.5 text-center">N°</th>
              <th className="min-w-[190px] px-2.5 py-2.5">Estudiante</th>
              {acta.asignaturas.map((a) => (
                <th
                  key={a.id}
                  title={a.nombre}
                  className="px-1.5 py-2.5 text-center whitespace-nowrap"
                >
                  {etiquetaCortaAsignatura(a.nombre)}
                </th>
              ))}
              <th className="px-2 py-2.5 text-center">S1</th>
              <th className="px-2 py-2.5 text-center">S2</th>
              <th className="px-2 py-2.5 text-center font-bold text-foreground">Anual</th>
              <th className="px-2 py-2.5 text-center">Asist.</th>
              <th className="px-2.5 py-2.5 text-center">Situación</th>
            </tr>
          </thead>
          <tbody>
            {acta.estudiantes.map((al, idx) => (
              <tr
                key={al.alumnoId}
                className="border-b border-border/60 transition hover:bg-surface-2/60"
              >
                <td className="px-2 py-2 text-center text-muted-foreground">
                  {al.numeroLista ?? idx + 1}
                </td>
                <td className="px-2.5 py-2 font-medium text-foreground">
                  <div>{al.nombreCompleto}</div>
                  {al.rut && <div className="text-[10px] text-muted-foreground">{al.rut}</div>}
                </td>
                {al.asignaturas.map((c) => {
                  const rojo = !c.conceptual && c.anual !== null && redondear1(c.anual) < 4.0;
                  return (
                    <td
                      key={c.asignaturaId}
                      className={`px-1.5 py-2 text-center tabular-nums ${
                        c.conceptual
                          ? "text-muted-foreground"
                          : rojo
                            ? "font-semibold text-destructive"
                            : "text-foreground"
                      }`}
                    >
                      {c.conceptual ? "—" : formatoNota(c.anual)}
                    </td>
                  );
                })}
                <td className="px-2 py-2 text-center tabular-nums text-muted-foreground">
                  {formatoNota(al.promedioS1)}
                </td>
                <td className="px-2 py-2 text-center tabular-nums text-muted-foreground">
                  {formatoNota(al.promedioS2)}
                </td>
                <td
                  className={`px-2 py-2 text-center font-bold tabular-nums ${
                    al.promedioAnual !== null && redondear1(al.promedioAnual) < 4.0
                      ? "text-destructive"
                      : "text-foreground"
                  }`}
                >
                  {formatoNota(al.promedioAnual)}
                </td>
                <td
                  className="px-2 py-2 text-center tabular-nums"
                  title={
                    al.asistenciaCompleta
                      ? `${al.asistencias} de ${al.diasLectivos} días lectivos matriculados`
                      : al.diasLectivos > 0
                        ? `Registro incompleto: ${al.registrosAsistencia} de ${al.diasLectivos} días lectivos matriculados`
                        : "Sin días lectivos con asistencia registrada"
                  }
                >
                  {al.asistenciaCompleta ? (
                    formatoPorcentaje(al.asistenciaPct)
                  ) : (
                    <span className="text-muted-foreground">
                      —
                      {al.registrosAsistencia > 0 && al.diasLectivos > 0 && (
                        <span className="block text-[9px]">
                          {al.registrosAsistencia}/{al.diasLectivos} d
                        </span>
                      )}
                    </span>
                  )}
                </td>
                <td className="px-2.5 py-2 text-center" title={al.motivoRevision ?? undefined}>
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${claseSituacion(al.situacionFinal)}`}
                  >
                    {al.situacionFinal}
                  </span>
                  {al.motivoRevision && (
                    <div className="mt-0.5 max-w-[180px] text-[9px] leading-tight text-muted-foreground">
                      {al.motivoRevision}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border bg-surface-2 font-bold text-foreground">
              <td className="px-2 py-2.5" />
              <td className="px-2.5 py-2.5">Promedio del curso</td>
              {acta.asignaturas.map((a) => {
                const p = est.promediosPorAsignatura[a.id];
                return (
                  <td key={a.id} className="px-1.5 py-2.5 text-center tabular-nums">
                    {!p || p.conceptual ? "—" : formatoNota(p.anual)}
                  </td>
                );
              })}
              <td className="px-2 py-2.5 text-center tabular-nums">
                {formatoNota(est.promedioS1Curso)}
              </td>
              <td className="px-2 py-2.5 text-center tabular-nums">
                {formatoNota(est.promedioS2Curso)}
              </td>
              <td className="px-2 py-2.5 text-center tabular-nums text-primary">
                {formatoNota(est.promedioGeneralCurso)}
              </td>
              <td className="px-2 py-2.5 text-center tabular-nums">
                {formatoPorcentaje(est.asistenciaPromedioCurso)}
              </td>
              <td className="px-2.5 py-2.5 text-center text-[11px] font-medium text-muted-foreground">
                {est.evaluados}/{est.totalEstudiantes}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function KpiCard({
  etiqueta,
  valor,
  detalle,
}: {
  etiqueta: string;
  valor: string;
  detalle: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/50 p-2.5">
      <div className="text-[11px] font-medium text-muted-foreground">{etiqueta}</div>
      <div className="mt-0.5 text-lg font-bold tabular-nums text-foreground">{valor}</div>
      <div className="text-[11px] text-muted-foreground">{detalle}</div>
    </div>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs text-foreground"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
      <div>{children}</div>
    </div>
  );
}
