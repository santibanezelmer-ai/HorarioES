import { createFileRoute, Link, Outlet, useChildMatches } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ShieldCheck, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { PrivacyShield } from "@/components/PrivacyShield";
import { maskName, maskPhone } from "@/lib/rut";
import { Cargando, DataTable, StatusPill } from "@/components/institucional";

export const Route = createFileRoute("/estudiantes")({
  head: () => ({ meta: [{ title: "Estudiantes — HorarioES" }] }),
  component: EstudiantesRuta,
});

/**
 * /estudiantes es padre de /estudiantes/$id (ficha). Con una ficha activa se muestra la ruta hija;
 * si no, el listado. Sin este Outlet la ficha nunca se renderizaba.
 */
function EstudiantesRuta() {
  const hijas = useChildMatches();
  return hijas.length > 0 ? <Outlet /> : <EstudiantesPage />;
}

interface Alumno {
  id: string;
  nombres: string;
  apellidos: string;
  rut: string | null;
  curso_id: string | null;
  numero_lista: number | null;
  apoderado: string | null;
  telefono: string | null;
  retirado_en: string | null;
}
interface Curso { id: string; nombre: string; nivel: string | null }

function EstudiantesPage() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const [q, setQ] = useState("");
  const [cursoFilter, setCursoFilter] = useState<string>("");
  const [modoPrivacidad, setModoPrivacidad] = useState(false);

  const { data: cursos = [] } = useQuery({
    queryKey: ["cursos-min", colegioId], enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase.from("cursos")
        .select("id, nombre, nivel, prof_jefe_id").eq("colegio_id", colegioId!).order("nombre");
      if (error) throw error;
      return data as Curso[];
    },
  });

  const { data: alumnos = [], isLoading } = useQuery({
    queryKey: ["alumnos-all", colegioId], enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase.from("alumnos")
        .select("id, nombres, apellidos, rut, curso_id, numero_lista, apoderado, telefono, retirado_en")
        .eq("colegio_id", colegioId!)
        .order("numero_lista", { nullsFirst: false })
        .order("apellidos");
      if (error) throw error;
      return data as Alumno[];
    },
  });

  const cursoMap = useMemo(() => Object.fromEntries(cursos.map((c) => [c.id, c])), [cursos]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return alumnos.filter((a) => {
      if (cursoFilter && a.curso_id !== cursoFilter) return false;
      if (!term) return true;
      return (
        (a.nombres ?? "").toLowerCase().includes(term) ||
        (a.apellidos ?? "").toLowerCase().includes(term) ||
        (a.rut ?? "").toLowerCase().includes(term)
      );
    });
  }, [alumnos, q, cursoFilter]);

  const totalActivos = alumnos.filter((a) => !a.retirado_en).length;

  return (
    <div>
      <PageHeader
        title="Estudiantes"
        subtitle={`${totalActivos} estudiantes activos · ${alumnos.length} total`}
      />

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, apellido o RUT…"
            className="w-full bg-surface border border-border rounded-xl pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
          />
        </div>
        <select
          value={cursoFilter} onChange={(e) => setCursoFilter(e.target.value)}
          className="bg-surface border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
        >
          <option value="">Todos los cursos</option>
          {cursos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <button
          type="button"
          onClick={() => setModoPrivacidad((prev) => !prev)}
          className={`flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
            modoPrivacidad
              ? "bg-warning/10 border-warning/40 text-warning shadow-sm"
              : "bg-surface border-border text-muted-foreground hover:text-foreground"
          }`}
          title="Oculta o protege RUNs y datos personales para proyecciones en pantalla o reuniones"
        >
          {modoPrivacidad ? (
            <ShieldCheck className="w-4 h-4 text-warning" />
          ) : (
            <EyeOff className="w-4 h-4" />
          )}
          <span>{modoPrivacidad ? "Privacidad Activada" : "Modo Privacidad"}</span>
        </button>
      </div>

      {isLoading ? (
        <Cargando texto="Cargando…" />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title="Sin resultados" description="Ajusta los filtros o crea estudiantes desde Mis cursos." />
      ) : (
        <DataTable<Alumno>
          filas={filtered}
          claveFila={(a) => a.id}
          columnas={[
            {
              id: "nombre",
              encabezado: "Apellidos y nombres",
              movil: "principal",
              className: "font-medium",
              celda: (a) => {
                const nombreCompleto = nombreAlumno(a);
                return (
                  <Link to="/estudiantes/$id" params={{ id: a.id }} className="block hover:text-primary">
                    {modoPrivacidad && nombreCompleto !== "—" ? maskName(nombreCompleto, "first_initial") : nombreCompleto}
                  </Link>
                );
              },
            },
            {
              id: "lista",
              encabezado: "N°",
              className: "text-muted-foreground md:w-14",
              celda: (a) => a.numero_lista ?? "—",
            },
            {
              id: "rut",
              encabezado: "RUT",
              className: "text-muted-foreground",
              celda: (a) =>
                a.rut ? (
                  <span onClick={(e) => e.stopPropagation()}>
                    <PrivacyShield
                      value={a.rut}
                      type="rut"
                      rutMode={modoPrivacidad ? "strict" : "banco"}
                      copyable={true}
                      label={`RUN de ${a.nombres?.trim() || "estudiante"}`}
                    />
                  </span>
                ) : (
                  "—"
                ),
            },
            {
              id: "curso",
              encabezado: "Curso",
              celda: (a) => (a.curso_id ? cursoMap[a.curso_id]?.nombre : null) ?? "—",
            },
            {
              id: "apoderado",
              encabezado: "Apoderado",
              className: "text-xs text-muted-foreground",
              celda: (a) => (
                <>
                  {a.apoderado ? (modoPrivacidad ? maskName(a.apoderado, "first_initial") : a.apoderado) : "—"}
                  {a.telefono && <span> · {modoPrivacidad ? maskPhone(a.telefono) : a.telefono}</span>}
                </>
              ),
            },
            {
              id: "estado",
              encabezado: "Estado",
              celda: (a) =>
                a.retirado_en ? (
                  <StatusPill tono="peligro">Retirado</StatusPill>
                ) : (
                  <StatusPill tono="exito">Activo</StatusPill>
                ),
            },
          ]}
        />
      )}
    </div>
  );
}

/** «Apellidos, Nombres» sin mostrar undefined/null cuando falta algún dato. */
function nombreAlumno(a: { apellidos?: string | null; nombres?: string | null }): string {
  return [a.apellidos, a.nombres].map((x) => x?.trim()).filter(Boolean).join(", ") || "—";
}
