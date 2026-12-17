// Informes de notas: fichas oficiales por estudiante (primer semestre, segundo semestre o anual),
// con calificaciones y asistencia tomadas de los registros de HorarioES. Solo lectura.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, FileText, Printer, RefreshCw } from "lucide-react";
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
  NOMBRE_PERIODO,
  rangoDelPeriodo,
  validarFechaCorte,
  type PeriodoInforme,
} from "@/lib/informes-notas";
import { construirFicha, fechaCorta, hoyChile, type FichaInforme } from "@/lib/informes-fichas";
import { cargarAlumnosHistoricos, cargarCursos, cargarDatosCurso } from "@/lib/informes-datos";
import { cursosPermitidos, validarGeneracion } from "@/lib/informes-permisos";
import { cargarLogoParaPdf } from "@/lib/informes-logo";

export const Route = createFileRoute("/informes-notas")({
  head: () => ({ meta: [{ title: "Informes de notas — HorarioES" }] }),
  component: InformesNotasPage,
});

const PERIODOS: PeriodoInforme[] = ["s1", "s2", "anual"];
const SELECT =
  "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring/30";

interface Generado {
  url: string;
  nombreArchivo: string;
  fichas: FichaInforme[];
  avisoLogo: boolean;
}

function InformesNotasPage() {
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
  const permitidos = useMemo(
    () => cursosPermitidos(roles.data ?? [], docente.data?.id, cursosQ.data ?? []),
    [roles.data, docente.data?.id, cursosQ.data],
  );

  const anios = useMemo(() => aniosConPeriodos(cfg.data?.periodos), [cfg.data?.periodos]);
  const [hoy, setHoy] = useState(() => hoyChile());
  const [anio, setAnio] = useState<number | null>(null);
  const [cursoId, setCursoId] = useState("");
  const [periodo, setPeriodo] = useState<PeriodoInforme>("s2");
  const [corte, setCorte] = useState(() => hoyChile());
  const [corteManual, setCorteManual] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [generando, setGenerando] = useState(false);
  const [generado, setGenerado] = useState<Generado | null>(null);
  const iframe = useRef<HTMLIFrameElement>(null);

  // Sincroniza automáticamente la fecha local de Chile al ingresar, al volver a la pestaña
  // y al iniciar una nueva consulta (sin pisar una fecha modificada manualmente).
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

  const anioSel = anio ?? anios.find((a) => a === Number(hoy.slice(0, 4))) ?? anios[0] ?? null;
  const semestres = anioSel ? semestresDelAnio(cfg.data?.periodos, anioSel) : null;
  const curso = permitidos.find((c) => c.id === cursoId) ?? null;
  const rangoActual = semestres?.ok ? rangoDelPeriodo(periodo, semestres.anio, corte) : null;
  const desdePeriodo = rangoActual?.desde ?? null;
  const hastaPeriodo = rangoActual?.hasta ?? null;
  const finPeriodo = semestres?.ok ? finDelPeriodo(periodo, semestres.anio) : null;

  const alumnosQ = useQuery({
    queryKey: ["informes-alumnos", colegioId, curso?.id, desdePeriodo, hastaPeriodo, anioSel],
    enabled: !!colegioId && !!curso && !!desdePeriodo && !!hastaPeriodo && !!anioSel,
    queryFn: () =>
      cargarAlumnosHistoricos(colegioId!, curso!.id, desdePeriodo!, hastaPeriodo!, anioSel!),
  });

  // Al cambiar de curso se seleccionan todos sus estudiantes; si solo se recarga la lista (p. ej.
  // al cambiar de período), se conserva la selección manual de los que siguen en ella.
  const cursoSeleccionado = useRef<string | null>(null);
  useEffect(() => {
    const lista = alumnosQ.data;
    if (!lista) return;
    const ids = lista.map((a) => a.id);
    if (cursoSeleccionado.current !== (curso?.id ?? null)) {
      cursoSeleccionado.current = curso?.id ?? null;
      setSeleccion(new Set(ids));
    } else {
      setSeleccion((s) => new Set(ids.filter((id) => s.has(id))));
    }
  }, [alumnosQ.data, curso?.id]);

  // Cualquier cambio de parámetros invalida la vista previa
  useEffect(() => {
    setGenerado((g) => {
      if (g) URL.revokeObjectURL(g.url);
      return null;
    });
  }, [anioSel, cursoId, periodo, corte, seleccion]);
  useEffect(() => () => setGenerado((g) => (g && URL.revokeObjectURL(g.url), null)), []);

  const informes = cfg.data?.informes;
  const faltanDatos = informes
    ? (["nombre_oficial", "provincia", "comuna", "rbd", "decreto"] as const).filter(
        (k) => !informes[k],
      )
    : [];

  const maxCorte = semestres?.ok ? fechaMaximaCorte(periodo, semestres.anio, hoy) : hoy;
  const errorCorte = semestres?.ok ? validarFechaCorte(corte, periodo, semestres.anio, hoy) : null;

  const generar = async () => {
    const hoyActual = sincronizarFechaChile();
    const corteEfectivo = corteManual ? corte : hoyActual;
    if (!colegioId || !curso || !semestres?.ok || !anioSel) return;
    if (validarFechaCorte(corteEfectivo, periodo, semestres.anio, hoyActual)) return;
    const alumnos = alumnosQ.data ?? [];
    const ids = alumnos.filter((a) => seleccion.has(a.id)).map((a) => a.id);
    // Validación de permisos antes de generar (también para la generación masiva)
    const v = validarGeneracion(roles.data ?? [], docente.data?.id, curso, alumnos, ids);
    if (!v.ok) {
      toast.error(v.motivo);
      return;
    }
    setGenerando(true);
    try {
      const rango = rangoDelPeriodo(periodo, semestres.anio, corteEfectivo);
      const elegidos = alumnos.filter((a) => seleccion.has(a.id));
      const [datos, logo, { pdf }, { DocumentoInformes }] = await Promise.all([
        cargarDatosCurso(colegioId, curso, elegidos, rango.desde, rango.hasta),
        cargarLogoParaPdf(colegio.data?.logo_url),
        import("@react-pdf/renderer"),
        import("@/components/informes/FichaInformePdf"),
      ]);
      const fichas = elegidos.map((al) =>
        construirFicha({
          periodo,
          anioNumero: anioSel,
          anio: semestres.anio,
          corte: corteEfectivo,
          emision: hoyActual,
          config: informes!,
          nombreColegio: colegio.data?.nombre ?? "",
          cursoNombre: curso.nombre,
          profesorJefe: datos.profesorJefe,
          asignaturas: datos.asignaturas,
          alumno: al,
          notas: datos.notasPorAlumno.get(al.id) ?? [],
          asistencia: datos.asistenciaPorAlumno.get(al.id) ?? [],
          diasCurso: datos.diasCurso,
        }),
      );
      const titulo = `Informes de notas · ${curso.nombre} · ${NOMBRE_PERIODO[periodo]} ${anioSel}`;
      const blob = await pdf(
        <DocumentoInformes fichas={fichas} logo={logo} titulo={titulo} />,
      ).toBlob();
      const base = `Informes_${curso.nombre}_${NOMBRE_PERIODO[periodo]}_${anioSel}`
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^A-Za-z0-9_-]+/g, "_");
      setGenerado((g) => {
        if (g) URL.revokeObjectURL(g.url);
        return {
          url: URL.createObjectURL(blob),
          nombreArchivo: `${base}.pdf`,
          fichas,
          avisoLogo: !!colegio.data?.logo_url && !logo,
        };
      });
    } catch (e) {
      toast.error(`No se pudo generar el informe: ${(e as Error).message}`);
    } finally {
      setGenerando(false);
    }
  };

  const imprimir = () => {
    const w = iframe.current?.contentWindow;
    if (!w || !generado) return;
    try {
      w.focus();
      w.print();
    } catch {
      window.open(generado.url, "_blank", "noopener");
    }
  };

  const cargando = roles.isLoading || cursosQ.isLoading || cfg.isLoading || docente.isLoading;
  if (cargando) return <Cargando texto="Cargando informes de notas…" />;

  const alumnos = alumnosQ.data ?? [];
  const todos = alumnos.length > 0 && alumnos.every((a) => seleccion.has(a.id));
  const avisosFichas = generado?.fichas.filter((f) => f.avisos.length) ?? [];

  return (
    <div>
      <PageHeader
        icon={FileText}
        title="Informes de notas"
        subtitle="Fichas oficiales por estudiante con calificaciones y asistencia al día"
      />

      {permitidos.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No tienes cursos para generar informes"
          description="Los informes los generan dirección, UTP, administración y el profesor jefe de cada curso."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="space-y-1.5">
              <Label htmlFor="inf-anio">Año escolar</Label>
              <select
                id="inf-anio"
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
              <Label htmlFor="inf-curso">Curso</Label>
              <select
                id="inf-curso"
                className={SELECT}
                value={cursoId}
                onChange={(e) => {
                  setCursoId(e.target.value);
                  sincronizarFechaChile();
                }}
              >
                <option value="">Selecciona un curso</option>
                {permitidos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Período</legend>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup">
                {PERIODOS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={periodo === p}
                    onClick={() => {
                      setPeriodo(p);
                      sincronizarFechaChile();
                    }}
                    className={`min-h-10 rounded-xl border px-2 text-xs font-semibold transition ${
                      periodo === p
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {NOMBRE_PERIODO[p]}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="inf-corte">Fecha de corte</Label>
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
                id="inf-corte"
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
                Fecha automática según horario de Chile (America/Santiago); puedes modificarla para
                consultas históricas o cierre oficial del período.
              </p>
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
              <Aviso>El colegio no tiene logotipo configurado: las fichas saldrán sin logo.</Aviso>
            )}

            {curso && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    Estudiantes ({seleccion.size} de {alumnos.length})
                  </span>
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary hover:underline"
                    onClick={() =>
                      setSeleccion(todos ? new Set() : new Set(alumnos.map((a) => a.id)))
                    }
                  >
                    {todos ? "Quitar todos" : "Todo el curso"}
                  </button>
                </div>
                {alumnosQ.isLoading ? (
                  <Cargando filas={2} className="p-3 shadow-none" />
                ) : (
                  <ul className="max-h-72 space-y-0.5 overflow-auto rounded-xl border border-border p-1.5">
                    {alumnos.map((a) => (
                      <li key={a.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--primary)]"
                            checked={seleccion.has(a.id)}
                            onChange={() =>
                              setSeleccion((s) => {
                                const n = new Set(s);
                                if (n.has(a.id)) n.delete(a.id);
                                else n.add(a.id);
                                return n;
                              })
                            }
                          />
                          <span className="w-6 text-right text-xs text-muted-foreground">
                            {a.numero_lista ?? "—"}
                          </span>
                          <span className="flex-1">
                            {a.apellidos}, {a.nombres}
                          </span>
                          {a.retirado_en && (
                            <span className="text-[10px] font-semibold text-warning">Retirado</span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <Button
              className="w-full"
              onClick={generar}
              disabled={
                !curso || !semestres?.ok || !!errorCorte || seleccion.size === 0 || generando
              }
            >
              <RefreshCw className={`mr-1.5 h-4 w-4 ${generando ? "animate-spin" : ""}`} />
              {generando ? "Generando…" : "Generar vista previa"}
            </Button>
          </section>

          <section className="min-w-0 space-y-3">
            {generado ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild>
                    <a href={generado.url} download={generado.nombreArchivo}>
                      <Download className="mr-1.5 h-4 w-4" /> Descargar PDF
                    </a>
                  </Button>
                  <Button variant="outline" onClick={imprimir}>
                    <Printer className="mr-1.5 h-4 w-4" /> Imprimir
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {generado.fichas.length} ficha(s) · una por página · corte {fechaCorta(corte)}
                  </span>
                </div>
                {(avisosFichas.length > 0 || generado.avisoLogo) && (
                  <details className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs">
                    <summary className="cursor-pointer font-semibold text-warning">
                      Revisar antes de imprimir (
                      {avisosFichas.length + (generado.avisoLogo ? 1 : 0)})
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {generado.avisoLogo && (
                        <li>
                          No se pudo cargar el logotipo del colegio; las fichas salieron sin logo.
                        </li>
                      )}
                      {avisosFichas.map((f) => (
                        <li key={f.alumnoId}>
                          <strong>{f.nombreEstudiante}:</strong> {f.avisos.join(" ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <iframe
                  ref={iframe}
                  title="Vista previa de los informes"
                  src={generado.url}
                  className="h-[78vh] w-full rounded-2xl border border-border bg-white"
                />
              </>
            ) : (
              <EmptyState
                icon={FileText}
                title="Vista previa"
                description="Elige curso, período y estudiantes, y genera la vista previa. Es el mismo PDF que se descarga e imprime."
              />
            )}
          </section>
        </div>
      )}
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
