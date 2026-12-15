// Informes de notas: quién puede generar qué curso, validación previa a la generación masiva,
// lectura paginada (> 1.000 filas), aislamiento multi-tenant (colegio_id) y asignaturas de la ficha.
// Uso: node pruebas/construir-esm.mjs pruebas/informes-permisos.test.ts
import { cursosPermitidos, validarGeneracion } from "@/lib/informes-permisos";
import {
  asignaturasDelCurso,
  cargarAlumnos,
  cargarAlumnosHistoricos,
  cargarCursos,
  cargarDatosCurso,
  leerTodo,
} from "@/lib/informes-datos";
import type { AppRole } from "@/lib/roles";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

const cursos = [
  { id: "c4", nombre: "4° Básico", prof_jefe_id: "doc-ana" },
  { id: "c5", nombre: "5° Básico", prof_jefe_id: "doc-luis" },
  { id: "c6", nombre: "6° Básico", prof_jefe_id: null },
];
const ids = (r: AppRole[], d: string | null) =>
  cursosPermitidos(r, d, cursos)
    .map((c) => c.id)
    .join(",");

caso(
  "Administración, dirección y UTP: todos los cursos",
  ids(["admin"], null) === "c4,c5,c6" &&
    ids(["direccion"], null) === "c4,c5,c6" &&
    ids(["utp"], null) === "c4,c5,c6",
);
caso("Docente profesor jefe: solo su curso", ids(["docente"], "doc-ana") === "c4");
caso("Docente que no es profesor jefe: ningún curso", ids(["docente"], "doc-otro") === "");
caso("Docente sin ficha docente vinculada: ningún curso", ids(["docente"], null) === "");
caso(
  "Inspectoría, apoderado, editor y lectura: ningún curso",
  ["inspectoria", "apoderado", "editor", "viewer"].every(
    (r) => ids([r as AppRole], "doc-ana") === "",
  ),
);
caso("Docente con rol de gestión: todos", ids(["docente", "utp"], "doc-ana") === "c4,c5,c6");
caso(
  "Superadmin dentro de un colegio: todos; solo plataforma: ninguno",
  ids(["superadmin", "admin"], null) === "c4,c5,c6" && ids(["superadmin"], null) === "",
);

const alumnos = [
  { id: "a1", curso_id: "c4" },
  { id: "a2", curso_id: "c4" },
  { id: "b1", curso_id: "c5" },
];
const v1 = validarGeneracion(["docente"], "doc-ana", cursos[0], alumnos, ["a1", "a2"]);
caso("Generación masiva del curso propio: permitida", v1.ok);
const v2 = validarGeneracion(["docente"], "doc-ana", cursos[1], alumnos, ["b1"]);
caso("Generación de un curso ajeno: rechazada", !v2.ok);
const v3 = validarGeneracion(["docente"], "doc-ana", cursos[0], alumnos, ["a1", "b1"]);
caso("Selección con estudiantes de otro curso: rechazada", !v3.ok);
const v4 = validarGeneracion(["admin"], null, cursos[0], alumnos, []);
caso("Sin estudiantes seleccionados: rechazada", !v4.ok);

// Lectura paginada: 2.345 filas en páginas de 1.000
const total = 2345;
const pedidas: Array<[number, number]> = [];
const filas = await leerTodo<number>(async (a, b) => {
  pedidas.push([a, b]);
  const data = Array.from({ length: Math.max(0, Math.min(b, total - 1) - a + 1) }, (_, i) => a + i);
  return { data, error: null };
});
caso(
  "Paginación: lee todas las filas (> 1.000)",
  filas.length === total && filas[total - 1] === total - 1,
  `${filas.length} filas en ${pedidas.length} páginas`,
);
let error = "";
try {
  await leerTodo(async () => ({ data: null, error: { message: "permission denied" } }));
} catch (e) {
  error = (e as Error).message;
}
caso(
  "Paginación: un error de permisos se informa (no devuelve vacío)",
  error === "permission denied",
);

// Asignaturas de la ficha
const todas = [
  { id: "len", nombre: "Lenguaje", orden: 1 },
  { id: "mat", nombre: "Matemáticas", orden: 2 },
  { id: "tal", nombre: "Taller", orden: 3 },
  { id: "ori", nombre: "Orientación", orden: 4 },
  { id: "ing", nombre: "Inglés", orden: 5 },
];
const conf = asignaturasDelCurso(
  { asignaturas: { len: 6, mat: 6, ori: 1, tal: 0 } },
  todas,
  new Set(["ing"]),
);
caso(
  "Asignaturas: las del curso (horas > 0) + las que tienen notas, en orden institucional",
  conf.map((a) => a.id).join(",") === "len,mat,ori,ing",
);
const sinConf = asignaturasDelCurso({ asignaturas: {} }, todas, new Set(["mat"]));
caso(
  "Curso sin asignaturas configuradas: las con notas + conceptuales",
  sinConf.map((a) => a.id).join(",") === "mat,ori",
);

const conBloquesHorarios = [
  ...todas,
  { id: "lec", nombre: "Lectura", orden: 6 },
  { id: "tjec", nombre: "Taller jec", orden: 7 },
  { id: "tfol", nombre: "Taller Folclore", orden: 8 },
];
const filtradas = asignaturasDelCurso(
  { asignaturas: { len: 4, mat: 3, ori: 1, tal: 2, lec: 5, tjec: 2, tfol: 2 } },
  conBloquesHorarios,
  new Set(["ing"]),
);
caso(
  "Asignaturas: excluye «Lectura» y «Taller / Taller jec» aunque tengan horas en el horario",
  filtradas.map((a) => a.id).join(",") === "len,mat,ori,ing",
  filtradas.map((a) => a.nombre).join(", "),
);

// R1 y R3: Aislamiento multi-tenant (colegio_id en todas las consultas) y paginación (> 1.000)
// en otrasNotas / otrasAsist dentro de cargarAlumnosHistoricos.
interface ConsultaRegistrada {
  tabla: string;
  eqs: Record<string, unknown>;
  neqs: Record<string, unknown>;
  ins: Record<string, unknown[]>;
  range?: [number, number];
}

function crearClienteSimulado(
  resolver: (q: ConsultaRegistrada) => { data: unknown; error: { message: string } | null },
) {
  const consultas: ConsultaRegistrada[] = [];
  const from = (tabla: string) => {
    const q: ConsultaRegistrada = { tabla, eqs: {}, neqs: {}, ins: {} };
    const ejecutar = () => {
      consultas.push({
        tabla: q.tabla,
        eqs: { ...q.eqs },
        neqs: { ...q.neqs },
        ins: { ...q.ins },
        range: q.range,
      });
      return Promise.resolve(resolver(q));
    };
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        q.eqs[col] = val;
        return builder;
      },
      neq: (col: string, val: unknown) => {
        q.neqs[col] = val;
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        q.ins[col] = vals;
        return builder;
      },
      or: () => builder,
      gte: () => builder,
      lte: () => builder,
      order: () => builder,
      range: (a: number, b: number) => {
        q.range = [a, b];
        return builder;
      },
      maybeSingle: () => ejecutar(),
      then: (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => ejecutar().then(onFulfilled, onRejected),
    };
    return builder;
  };
  return {
    cliente: { from } as unknown as Parameters<typeof cargarCursos>[1],
    consultas,
  };
}

const mkAlumno = (id: string, cursoId: string, apellidos: string) => ({
  id,
  curso_id: cursoId,
  nombres: "Estudiante",
  apellidos,
  rut: null,
  numero_lista: null,
  fecha_ingreso: "2026-03-01",
  retirado_en: null,
});

// Escenario R1 + R3:
// - al-act: vigente en c4 y con nota en c4
// - al-promovido: promovido a c5, pero con nota histórica en c4 (dispara historicosExtra)
// - al-otro-nota: sin actividad en c4, aparece en página 2 (índice 1.150) de otrasNotas
// - al-otro-asist: sin actividad en c4, aparece en página 2 (índice 1.250) de otrasAsist
// - al-futuro: sin actividad en c4, con matrícula aprobada para 2027 (excluido)
// - al-vigente: sin actividad en c4 ni en otro curso ni matrícula futura (conservado)
const otrasNotasDataset = Array.from({ length: 1200 }, (_, i) => ({
  alumno_id: i === 1150 ? "al-otro-nota" : "al-relleno-nota",
}));
const otrasAsistDataset = Array.from({ length: 1300 }, (_, i) => ({
  alumno_id: i === 1250 ? "al-otro-asist" : "al-relleno-asist",
}));

const sim = crearClienteSimulado((q) => {
  const slice = <T,>(arr: T[]) => (q.range ? arr.slice(q.range[0], q.range[1] + 1) : arr);
  if (q.tabla === "cursos") {
    return {
      data: [{ id: "c4", nombre: "4° Básico", prof_jefe_id: "doc-ana", asignaturas: { len: 6 } }],
      error: null,
    };
  }
  if (q.tabla === "alumnos") {
    if (q.ins.id) {
      return { data: [mkAlumno("al-promovido", "c5", "Becerra")], error: null };
    }
    return {
      data: [
        mkAlumno("al-act", "c4", "Alvarez"),
        mkAlumno("al-otro-nota", "c4", "Castro"),
        mkAlumno("al-otro-asist", "c4", "Diaz"),
        mkAlumno("al-futuro", "c4", "Fuentes"),
        mkAlumno("al-vigente", "c4", "Gomez"),
      ],
      error: null,
    };
  }
  if (q.tabla === "calificaciones") {
    if (q.neqs.curso_id) {
      return { data: slice(otrasNotasDataset), error: null };
    }
    return {
      data: slice([
        {
          id: "n1",
          alumno_id: "al-act",
          asignatura_id: "len",
          nota: 6.5,
          ponderacion: 1,
          fecha: "2026-05-10",
          descripcion: "Nota 1",
          created_at: "2026-05-10T12:00:00Z",
        },
        {
          id: "n2",
          alumno_id: "al-promovido",
          asignatura_id: "len",
          nota: 6.0,
          ponderacion: 1,
          fecha: "2026-05-10",
          descripcion: "Nota 1",
          created_at: "2026-05-10T12:00:00Z",
        },
      ]),
      error: null,
    };
  }
  if (q.tabla === "asistencias") {
    if (q.neqs.curso_id) {
      return { data: slice(otrasAsistDataset), error: null };
    }
    return {
      data: slice([{ id: "as1", alumno_id: "al-act", fecha: "2026-05-10", estado: "presente" }]),
      error: null,
    };
  }
  if (q.tabla === "matriculas") {
    return {
      data: slice([
        {
          alumno_id: "al-futuro",
          estado: "aprobada",
          fecha_aprobacion: "2026-12-14",
          periodos_matricula: { anio: 2027, nombre: "Proceso de Matrícula 2027" },
        },
      ]),
      error: null,
    };
  }
  if (q.tabla === "asignaturas") {
    return { data: [{ id: "len", nombre: "Lenguaje", orden: 1 }], error: null };
  }
  if (q.tabla === "docentes") {
    return { data: { nombre: "Ana Pérez" }, error: null };
  }
  return { data: [], error: null };
});

const COL_ID = "col-porvenir";
const cursosRes = await cargarCursos(COL_ID, sim.cliente);
const alumnosSolo = await cargarAlumnos(COL_ID, "c4", "2026-03-01", "2026-12-15", sim.cliente);
const nomina = await cargarAlumnosHistoricos(
  COL_ID,
  "c4",
  "2026-03-01",
  "2026-12-15",
  2026,
  sim.cliente,
);
const datosCurso = await cargarDatosCurso(
  COL_ID,
  cursosRes[0],
  nomina,
  "2026-03-01",
  "2026-12-15",
  sim.cliente,
);

const sinColegioId = sim.consultas.filter((c) => c.eqs.colegio_id !== COL_ID);
caso(
  "R1 multi-tenant: todas las consultas filtran explícitamente por colegio_id",
  sim.consultas.length >= 12 && sinColegioId.length === 0 && alumnosSolo.length === 5,
  `${sim.consultas.length} consultas verificadas, ${sinColegioId.length} sin colegio_id`,
);

const nominaIds = nomina.map((a) => a.id);
const paginasOtrasNotas = sim.consultas.filter(
  (c) => c.tabla === "calificaciones" && c.neqs.curso_id === "c4",
);
const paginasOtrasAsist = sim.consultas.filter(
  (c) => c.tabla === "asistencias" && c.neqs.curso_id === "c4",
);
caso(
  "R3 paginación: otrasNotas y otrasAsist paginan más allá de 1.000 filas",
  paginasOtrasNotas.length === 2 &&
    paginasOtrasAsist.length === 2 &&
    !nominaIds.includes("al-otro-nota") &&
    !nominaIds.includes("al-otro-asist"),
  `otrasNotas=${paginasOtrasNotas.length} págs, otrasAsist=${paginasOtrasAsist.length} págs`,
);

caso(
  "Nómina histórica integrada: conserva promovido y vigente, excluye futuro y otros cursos",
  nominaIds.includes("al-act") &&
    nominaIds.includes("al-promovido") &&
    nominaIds.includes("al-vigente") &&
    !nominaIds.includes("al-futuro") &&
    datosCurso.profesorJefe === "Ana Pérez",
  `nómina=[${nominaIds.join(",")}]`,
);

// Resiliencia R2: si RLS restringe lectura de `matriculas` para un docente, no falla la carga.
const simRlsMat = crearClienteSimulado((q) => {
  if (q.tabla === "alumnos") {
    return { data: [mkAlumno("al-vigente", "c4", "Gomez")], error: null };
  }
  if (q.tabla === "matriculas") {
    return { data: null, error: { message: "permission denied for table matriculas" } };
  }
  return { data: [], error: null };
});
const nominaSinMat = await cargarAlumnosHistoricos(
  COL_ID,
  "c4",
  "2026-03-01",
  "2026-12-15",
  2026,
  simRlsMat.cliente,
);
caso(
  "Resiliencia RLS en matriculas: continúa sin error si el rol no tiene acceso a matriculas",
  nominaSinMat.length === 1 && nominaSinMat[0].id === "al-vigente",
);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
