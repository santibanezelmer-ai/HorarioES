import { describe, expect, mock, test } from "bun:test";

let mockRespuesta: { data: unknown; error: unknown } = { data: null, error: null };

function crearBuilder() {
  const b = {
    select: () => b,
    eq: () => b,
    gte: () => b,
    lte: () => b,
    order: () => b,
    maybeSingle: () => Promise.resolve(mockRespuesta),
    then: (res: (v: typeof mockRespuesta) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(mockRespuesta).then(res, rej),
  };
  return b;
}

mock.module("@/integrations/supabase/client", () => ({
  supabase: { from: () => crearBuilder() },
}));

const {
  rangoFechasExacto,
  calcularAsistenciaDiferenciada,
  calcularRendimientoDiferenciado,
  agregarCursosPorRango,
  agregarAsignaturasPorRango,
  agregarPlataformaSuperadmin,
  puedeVerIndicadoresInstitucionales,
  puedeVerIndicadoresGestionAcademica,
  mensajeErrorIndicadores,
  fetchResumenColegio,
  fetchCursoDiario,
} = await import("../src/lib/indicadores");

describe("F4.1 — Indicadores comunes (consistencia, errores y permisos)", () => {
  test("rangos exactos de 7, 30 y 90 días incluyen hoy y excluyen fechas futuras", () => {
    expect(rangoFechasExacto(7, "2026-12-13")).toEqual({
      desde: "2026-12-07",
      hasta: "2026-12-13",
    });
    expect(rangoFechasExacto(30, "2026-12-13")).toEqual({
      desde: "2026-11-14",
      hasta: "2026-12-13",
    });
    expect(rangoFechasExacto(90, "2026-12-13")).toEqual({
      desde: "2026-09-15",
      hasta: "2026-12-13",
    });
  });

  test("asistencia efectiva (presente + atrasado) se diferencia de asistencia puntual (solo presente)", () => {
    const res = calcularAsistenciaDiferenciada({
      total: 100,
      presentes: 80,
      atrasados: 10,
      ausentes: 8,
      justificados: 2,
      huerfanas: 5,
    });
    expect(res.pctEfectiva).toBe(90);
    expect(res.pctPuntual).toBe(80);
    expect(res.atrasados).toBe(10);
    expect(res.huerfanas).toBe(5);
  });

  test("asistencia sin registros devuelve porcentajes null (no 0 % ficticio)", () => {
    const res = calcularAsistenciaDiferenciada({
      total: 0,
      presentes: 0,
      atrasados: 0,
      ausentes: 0,
    });
    expect(res.pctEfectiva).toBeNull();
    expect(res.pctPuntual).toBeNull();
  });

  test("promedio de calificaciones registradas se diferencia del promedio académico por estudiante", () => {
    const rend = calcularRendimientoDiferenciado([
      { alumno_id: "a1", calif_count: 1, calif_suma: 7.0, evaluaciones_insuficientes: 0 },
      { alumno_id: "a2", calif_count: 2, calif_suma: 7.0, evaluaciones_insuficientes: 1 },
      { alumno_id: "a2", calif_count: 1, calif_suma: 5.0, evaluaciones_insuficientes: 0 },
    ]);
    expect(rend.califTotal).toBe(4);
    expect(rend.promedioCalificaciones).toBe(4.75);
    expect(rend.promedioPorEstudiante).toBe(5.5);
    expect(rend.estudiantesConNotas).toBe(2);
    expect(rend.evaluacionesInsuficientes).toBe(1);
  });

  test("agregarCursosPorRango preserva huérfanas, atrasos separados y ambos promedios por curso", () => {
    const cursos = [
      { id: "c1", nombre: "4° Básico", nivel: "1er ciclo" },
      { id: "c2", nombre: "5° Básico", nivel: "2do ciclo" },
    ];
    const diarias = [
      {
        colegio_id: "col1",
        curso_id: "c1",
        curso_nombre: "4° Básico",
        curso_nivel: "1er ciclo",
        fecha: "2026-12-09",
        asist_total: 20,
        presentes: 15,
        atrasados: 2,
        ausentes: 3,
        justificados: 0,
        asist_huerfanas: 1,
        asist_validos_total: 19,
        asist_validos_presentes: 14,
        asist_validos_atrasados: 2,
        calif_count: 3,
        calif_suma: 15.0,
        evaluaciones_insuficientes: 1,
        libro_registros: 2,
        libro_objetivo_logrado: 1,
        atrasos_porteria: 1,
        retiros_porteria: 0,
        anotaciones_positivas: 1,
        anotaciones_neutras: 0,
        anotaciones_negativas: 0,
      },
    ];
    const est = [
      {
        colegio_id: "col1",
        curso_id: "c1",
        alumno_id: "e1",
        fecha: "2026-12-09",
        calif_count: 1,
        calif_suma: 7.0,
        evaluaciones_insuficientes: 0,
      },
      {
        colegio_id: "col1",
        curso_id: "c1",
        alumno_id: "e2",
        fecha: "2026-12-09",
        calif_count: 2,
        calif_suma: 8.0,
        evaluaciones_insuficientes: 1,
      },
    ];

    const res = agregarCursosPorRango(cursos, diarias, est);
    expect(res.porCurso).toHaveLength(2);
    expect(res.porCurso[0].asistencia.pctEfectiva).toBe(85);
    expect(res.porCurso[0].asistencia.pctPuntual).toBe(75);
    expect(res.porCurso[0].asistencia.atrasados).toBe(2);
    expect(res.porCurso[0].asistencia.huerfanas).toBe(1);
    expect(res.porCurso[0].atrasosPorteria).toBe(1);
    expect(res.porCurso[0].promedioCalificaciones).toBe(5);
    expect(res.porCurso[0].promedioPorEstudiante).toBe(5.5);
    expect(res.porCurso[0].evaluacionesInsuficientes).toBe(1);
    expect(res.porCurso[1].asistencia.pctEfectiva).toBeNull();
    expect(res.porCurso[1].promedioCalificaciones).toBeNull();
    expect(res.porCurso[1].promedioPorEstudiante).toBeNull();
  });

  test("agregarAsignaturasPorRango agrupa y ordena por promedio descendente con insuficientes", () => {
    const res = agregarAsignaturasPorRango([
      {
        colegio_id: "col1",
        asignatura_id: "mat",
        asignatura_nombre: "Matemática",
        asignatura_color: "#2563eb",
        curso_id: "c1",
        fecha: "2026-12-09",
        calif_count: 2,
        calif_suma: 8.0,
        evaluaciones_insuficientes: 1,
      },
      {
        colegio_id: "col1",
        asignatura_id: "len",
        asignatura_nombre: "Lenguaje",
        asignatura_color: "#dc2626",
        curso_id: "c1",
        fecha: "2026-12-09",
        calif_count: 2,
        calif_suma: 12.0,
        evaluaciones_insuficientes: 0,
      },
    ]);
    expect(res.map((r) => r.asignatura_id)).toEqual(["len", "mat"]);
    expect(res[0].promedioCalificaciones).toBe(6);
    expect(res[1].promedioCalificaciones).toBe(4);
    expect(res[1].evaluacionesInsuficientes).toBe(1);
  });

  test("agregarPlataformaSuperadmin excluye colegios demo y prueba aunque llegaran filtrados", () => {
    const totales = agregarPlataformaSuperadmin([
      {
        colegio_id: "prod-1",
        colegio_nombre: "Escuela Nuevo Porvenir",
        colegio_tipo: "produccion",
        alumnos_activos: 164,
        alumnos_retirados: 10,
        docentes_total: 32,
        docentes_con_cuenta: 8,
        cursos_total: 13,
        slots_total: 415,
        slots_sin_docente: 45,
        asist_30d_total: 261,
        asist_30d_pct_efectiva: 83.9,
        asist_30d_pct_puntual: 83.9,
        asist_huerfanas_total: 174,
        calif_total: 1267,
        promedio_calificaciones: 6.21,
        promedio_por_estudiante: 6.7,
        evaluaciones_insuficientes_total: 59,
        libro_30d_total: 0,
        cobertura_libro_30d_pct: null,
      },
      {
        colegio_id: "test-1",
        colegio_nombre: "Colegio de Peluches",
        colegio_tipo: "prueba",
        alumnos_activos: 50,
        alumnos_retirados: 0,
        docentes_total: 27,
        docentes_con_cuenta: 0,
        cursos_total: 9,
        slots_total: 284,
        slots_sin_docente: 22,
        asist_30d_total: 0,
        asist_30d_pct_efectiva: null,
        asist_30d_pct_puntual: null,
        asist_huerfanas_total: 0,
        calif_total: 0,
        promedio_calificaciones: null,
        promedio_por_estudiante: null,
        evaluaciones_insuficientes_total: 0,
        libro_30d_total: 0,
        cobertura_libro_30d_pct: null,
      },
    ]);
    expect(totales.colegiosProduccion).toBe(1);
    expect(totales.alumnosActivos).toBe(164);
    expect(totales.docentesTotal).toBe(32);
    expect(totales.slotsSinDocente).toBe(45);
    expect(totales.asistHuerfanasTotal).toBe(174);
  });

  test("guardas de rol en UI coinciden exactamente con la matriz SQL de F4.1", () => {
    expect(puedeVerIndicadoresInstitucionales(["admin"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["direccion"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["utp"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["inspectoria"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["editor"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["superadmin"])).toBe(true);
    expect(puedeVerIndicadoresInstitucionales(["docente"])).toBe(false);
    expect(puedeVerIndicadoresInstitucionales(["viewer"])).toBe(false);
    expect(puedeVerIndicadoresInstitucionales(["apoderado"])).toBe(false);

    expect(puedeVerIndicadoresGestionAcademica(["admin"])).toBe(true);
    expect(puedeVerIndicadoresGestionAcademica(["direccion"])).toBe(true);
    expect(puedeVerIndicadoresGestionAcademica(["utp"])).toBe(true);
    expect(puedeVerIndicadoresGestionAcademica(["editor"])).toBe(true);
    expect(puedeVerIndicadoresGestionAcademica(["superadmin"])).toBe(true);
    expect(puedeVerIndicadoresGestionAcademica(["inspectoria"])).toBe(false);
    expect(puedeVerIndicadoresGestionAcademica(["docente"])).toBe(false);
    expect(puedeVerIndicadoresGestionAcademica(["viewer"])).toBe(false);
    expect(puedeVerIndicadoresGestionAcademica(["apoderado"])).toBe(false);
  });

  test("errores de conexión se propagan (no se ocultan como 'sin datos') y devuelven mensaje seguro", async () => {
    mockRespuesta = { data: null, error: null };
    expect(await fetchResumenColegio("col1")).toBeNull();
    mockRespuesta = { data: [], error: null };
    expect(await fetchCursoDiario("col1", "2026-12-07", "2026-12-13")).toEqual([]);

    mockRespuesta = { data: null, error: { message: "connection refused" } };
    await expect(fetchResumenColegio("col1")).rejects.toEqual({ message: "connection refused" });
    await expect(fetchCursoDiario("col1", "2026-12-07", "2026-12-13")).rejects.toEqual({
      message: "connection refused",
    });

    expect(mensajeErrorIndicadores(new TypeError("Failed to fetch"))).toContain("Sin conexión");
    expect(mensajeErrorIndicadores(new Error("relation pg_internal failed"))).not.toContain("pg_");
  });
});
