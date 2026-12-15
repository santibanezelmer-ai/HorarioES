// Pruebas unitarias e integración de Matrícula del Próximo Año Escolar (2027)
// y Protección del Historial Académico 2026 (Actas Anuales e Informes de Notas).
//
// Cubre los 7 casos obligatorios:
//   1. Estudiante promovido de 6° Básico 2026 → 7° Básico 2027 (y tabla completa 1°→8°).
//   2. Estudiante que repite 6° Básico → permanece en 6° Básico 2027.
//   3. Estudiante nuevo que ingresa directamente a 7° Básico 2027.
//   4. Estudiante retirado → conserva situación administrativa, sin promoción automática.
//   5. Estudiante trasladado → conserva situación administrativa, sin promoción automática.
//   6. Consulta de Actas Anuales 2026 después de registrar matrículas 2027.
//   7. Inmutabilidad de calificaciones y asistencias históricas 2026 + identificación clara.
//
// Uso: node pruebas/construir-esm.mjs pruebas/matricula-promocion.test.ts
import {
  cursoSiguienteNombre,
  esMatriculaExclusivamenteFutura,
  extraerAnioDeNombrePeriodo,
  identificarMatriculaAnual,
  resolverDestinoMatricula,
  resolverNominaHistorica,
  validarAsignacionDestino,
  validarCoherenciaPeriodo,
} from "@/lib/matricula-promocion";
import { construirActaAnual } from "@/lib/actas-anuales";
import type { RegistroAsistencia } from "@/lib/asistencia-calculo";
import { crearFichaExtendidaVacia } from "@/lib/ficha-matricula-datos";
import type { AnioEscolar, ConfigInformes } from "@/lib/informes-config";
import type { AlumnoInforme } from "@/lib/informes-datos";
import type { AsignaturaInforme, NotaRegistrada } from "@/lib/informes-notas";
import type { Matricula } from "@/lib/matricula.types";

let fallos = 0;
let pruebas = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  pruebas++;
  if (!ok) {
    fallos++;
    console.log(`FAIL ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  } else {
    console.log(`PASS ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  }
};

const cursos = [
  { id: "c1", nombre: "1° Básico", nivel: "basica" },
  { id: "c2", nombre: "2° Básico", nivel: "basica" },
  { id: "c3", nombre: "3° Básico", nivel: "basica" },
  { id: "c4", nombre: "4° Básico", nivel: "basica" },
  { id: "c5", nombre: "5° Básico", nivel: "basica" },
  { id: "c6", nombre: "6° Básico", nivel: "basica" },
  { id: "c7", nombre: "7° Básico", nivel: "basica" },
  { id: "c8", nombre: "8° Básico", nivel: "basica" },
];

function matriculaBase(parcial: Partial<Matricula>): Matricula {
  return {
    id: "mat-1",
    colegio_id: "col-1",
    periodo_id: "per-2027",
    curso_postula_id: "c7",
    curso_asignado_id: null,
    alumno_id: null,
    codigo_seguimiento: "MAT-2027-0001",
    numero_matricula: null,
    estado: "en_revision",
    estudiante_nombres: "Sofía",
    estudiante_apellidos: "Rojas Muñoz",
    estudiante_rut: "24.111.222-3",
    estudiante_fecha_nacimiento: "2014-05-10",
    estudiante_genero: "femenino",
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "Los Robles 123",
    estudiante_comuna: "Temuco",
    estudiante_vive_con: "Madre",
    colegio_procedencia: "Escuela Nuevo Porvenir",
    repite_grado: false,
    prioritario_preferente: "ninguno",
    es_pie: false,
    diagnostico_pie: null,
    prevision_salud: "FONASA",
    alergias_enfermedades: null,
    medicamentos: null,
    apoderado_titular_nombres: "María",
    apoderado_titular_apellidos: "Muñoz",
    apoderado_titular_rut: "15.222.333-4",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "+56912345678",
    apoderado_titular_email: "maria@example.com",
    apoderado_titular_direccion: null,
    apoderado_titular_nivel_estudios: null,
    apoderado_titular_ocupacion: null,
    apoderado_suplente_nombres: null,
    apoderado_suplente_rut: null,
    apoderado_suplente_telefono: null,
    observaciones_apoderado: null,
    observaciones_internas: null,
    datos_ficha: null,
    verificacion: null,
    verificado_por: null,
    verificado_en: null,
    revisado_por: null,
    fecha_aprobacion: null,
    created_at: "2026-12-14T15:00:00Z",
    updated_at: "2026-12-14T15:00:00Z",
    cursos_postula: { nombre: "7° Básico" },
    cursos_asignado: null,
    periodos_matricula: { anio: 2027, nombre: "Proceso de Matrícula 2027" },
    ...parcial,
  };
}

// ── Tabla completa de progresión 1°→2° .. 7°→8° Básico ────────────────────────────────────
const paresEsperados: Array<[string, string]> = [
  ["1° Básico", "2° Básico"],
  ["2° Básico", "3° Básico"],
  ["3° Básico", "4° Básico"],
  ["4° Básico", "5° Básico"],
  ["5° Básico", "6° Básico"],
  ["6° Básico", "7° Básico"],
  ["7° Básico", "8° Básico"],
];
caso(
  "Tabla oficial de progresión 1°→2° hasta 7°→8° Básico y egreso 8°",
  paresEsperados.every(([o, d]) => cursoSiguienteNombre(o) === d) &&
    cursoSiguienteNombre("8° Básico") === null,
);

// ── CASO 1: Estudiante promovido de 6° Básico 2026 a 7° Básico 2027 ───────────────────────
const resPromovido = resolverDestinoMatricula({
  condicion: "antiguo",
  situacionAcademica: "promovido",
  cursoProcedenciaNombre: "6° Básico",
  cursosDisponibles: cursos,
});
const valPromovidoOk = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "promovido",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "7° Básico",
});
const fichaPromovido = {
  ...crearFichaExtendidaVacia(2027),
  es_estudiante_nuevo: false,
  curso_procedencia_id: "c6",
  curso_procedencia_nombre: "6° Básico",
  anio_procedencia: "2026",
  situacion_academica_origen: "promovido" as const,
};
const idPromovido = identificarMatriculaAnual(
  matriculaBase({
    alumno_id: "al-promovido",
    curso_postula_id: "c7",
    curso_asignado_id: "c7",
    cursos_asignado: { nombre: "7° Básico" },
    estado: "aprobada",
    datos_ficha: fichaPromovido,
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Caso 1: Estudiante promovido de 6° Básico 2026 pasa a 7° Básico 2027 con identificación clara",
  resPromovido.cursoDestinoId === "c7" &&
    resPromovido.cursoDestinoNombre === "7° Básico" &&
    !resPromovido.bloqueaPromocionAutomatica &&
    valPromovidoOk === null &&
    idPromovido.anioMatricula === 2027 &&
    idPromovido.esAnioFuturo &&
    idPromovido.condicion === "antiguo" &&
    idPromovido.procedenciaTexto === "6° Básico 2026" &&
    idPromovido.destinoTexto === "7° Básico 2027" &&
    idPromovido.resumenLinea ===
      "Año de matrícula: 2027 · Procedencia: 6° Básico 2026 · Destino: 7° Básico 2027",
  idPromovido.resumenLinea,
);

// ── CASO 2: Estudiante que repite 6° Básico y se matricula en 6° Básico 2027 ──────────────
const resRepite = resolverDestinoMatricula({
  condicion: "antiguo",
  situacionAcademica: "repite",
  cursoProcedenciaNombre: "6° Básico",
  cursosDisponibles: cursos,
});
const valRepiteOk = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "repite",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "6° Básico",
});
const valRepiteSaltoBloqueado = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "repite",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "7° Básico",
});
const idRepite = identificarMatriculaAnual(
  matriculaBase({
    alumno_id: "al-repite",
    repite_grado: true,
    curso_postula_id: "c6",
    curso_asignado_id: "c6",
    cursos_postula: { nombre: "6° Básico" },
    cursos_asignado: { nombre: "6° Básico" },
    datos_ficha: {
      ...crearFichaExtendidaVacia(2027),
      es_estudiante_nuevo: false,
      curso_procedencia_id: "c6",
      curso_procedencia_nombre: "6° Básico",
      anio_procedencia: "2026",
      situacion_academica_origen: "repite",
    },
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Caso 2: Estudiante que repite 6° Básico permanece en 6° Básico 2027 y bloquea salto a 7°",
  resRepite.cursoDestinoId === "c6" &&
    resRepite.cursoDestinoNombre === "6° Básico" &&
    valRepiteOk === null &&
    valRepiteSaltoBloqueado !== null &&
    idRepite.procedenciaTexto === "6° Básico 2026" &&
    idRepite.destinoTexto === "6° Básico 2027" &&
    idRepite.situacionOrigen === "repite",
);

// ── CASO 3: Estudiante nuevo que ingresa directamente a 7° Básico 2027 ────────────────────
const resNuevo = resolverDestinoMatricula({
  condicion: "nuevo",
  situacionAcademica: "",
  cursoProcedenciaNombre: null,
  cursoDestinoManualId: "c7",
  cursosDisponibles: cursos,
});
const valNuevo = validarAsignacionDestino({
  condicion: "nuevo",
  situacionAcademica: "",
  cursoProcedenciaNombre: null,
  cursoDestinoNombre: "7° Básico",
});
const idNuevo = identificarMatriculaAnual(
  matriculaBase({
    alumno_id: null,
    colegio_procedencia: "Escuela Los Aromos",
    curso_postula_id: "c7",
    curso_asignado_id: "c7",
    cursos_postula: { nombre: "7° Básico" },
    cursos_asignado: { nombre: "7° Básico" },
    datos_ficha: {
      ...crearFichaExtendidaVacia(2027),
      es_estudiante_nuevo: true,
    },
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Caso 3: Estudiante nuevo ingresa directamente a 7° Básico 2027 y se identifica como nuevo",
  resNuevo.cursoDestinoId === "c7" &&
    resNuevo.cursoDestinoNombre === "7° Básico" &&
    valNuevo === null &&
    idNuevo.condicion === "nuevo" &&
    idNuevo.condicionEtiqueta === "Estudiante nuevo" &&
    idNuevo.procedenciaTexto === "Nuevo (Escuela Los Aromos)" &&
    idNuevo.destinoTexto === "7° Básico 2027",
);

// ── CASO 4: Estudiante retirado ───────────────────────────────────────────────────────────
const resRetirado = resolverDestinoMatricula({
  condicion: "antiguo",
  situacionAcademica: "retirado",
  cursoProcedenciaNombre: "6° Básico",
  cursosDisponibles: cursos,
});
const valRetirado = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "retirado",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "7° Básico",
});
const idRetirado = identificarMatriculaAnual(
  matriculaBase({
    alumno_id: "al-retirado",
    estado: "retirada",
    datos_ficha: {
      ...crearFichaExtendidaVacia(2027),
      es_estudiante_nuevo: false,
      curso_procedencia_id: "c6",
      curso_procedencia_nombre: "6° Básico",
      anio_procedencia: "2026",
      situacion_academica_origen: "retirado",
    },
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Caso 4: Estudiante retirado conserva situación administrativa y bloquea promoción",
  resRetirado.cursoDestinoId === null &&
    resRetirado.conservaSituacionAdministrativa &&
    resRetirado.bloqueaPromocionAutomatica &&
    valRetirado !== null &&
    idRetirado.situacionOrigen === "retirado" &&
    idRetirado.estadoEtiqueta === "Retirada",
);

// ── CASO 5: Estudiante trasladado ─────────────────────────────────────────────────────────
const resTrasladado = resolverDestinoMatricula({
  condicion: "antiguo",
  situacionAcademica: "trasladado",
  cursoProcedenciaNombre: "6° Básico",
  cursosDisponibles: cursos,
});
const valTrasladado = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "trasladado",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "7° Básico",
});
const idTrasladado = identificarMatriculaAnual(
  matriculaBase({
    alumno_id: "al-trasladado",
    datos_ficha: {
      ...crearFichaExtendidaVacia(2027),
      es_estudiante_nuevo: false,
      curso_procedencia_id: "c6",
      curso_procedencia_nombre: "6° Básico",
      anio_procedencia: "2026",
      situacion_academica_origen: "trasladado",
    },
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Caso 5: Estudiante trasladado conserva situación administrativa y bloquea promoción",
  resTrasladado.cursoDestinoId === null &&
    resTrasladado.conservaSituacionAdministrativa &&
    resTrasladado.bloqueaPromocionAutomatica &&
    valTrasladado !== null &&
    idTrasladado.situacionOrigen === "trasladado" &&
    idTrasladado.situacionOrigenEtiqueta === "Trasladado",
);

// ── Regla anti-promoción automática al matricular sin situación académica confirmada ──────
const resSinSituacion = resolverDestinoMatricula({
  condicion: "antiguo",
  situacionAcademica: "",
  cursoProcedenciaNombre: "6° Básico",
  cursosDisponibles: cursos,
});
const valAutoPromBloqueada = validarAsignacionDestino({
  condicion: "antiguo",
  situacionAcademica: "pendiente",
  cursoProcedenciaNombre: "6° Básico",
  cursoDestinoNombre: "7° Básico",
});
caso(
  "Nunca promueve automáticamente por el simple hecho de matricular (situación sin definir o pendiente)",
  resSinSituacion.cursoDestinoId === null &&
    resSinSituacion.bloqueaPromocionAutomatica &&
    valAutoPromBloqueada !== null,
);

// ── Detección fail-closed de desfase año/nombre de período (caso real producción) ────────
const idDesfase = identificarMatriculaAnual(
  matriculaBase({
    periodos_matricula: { anio: 2026, nombre: "Proceso de Matrícula 2027" },
    datos_ficha: fichaPromovido,
  }),
  { hoy: "2026-12-14" },
);
caso(
  "Usa columna formal anio (2026) sin inferir 2027 desde el nombre y bloquea con alertaPeriodoInconsistente",
  extraerAnioDeNombrePeriodo("Proceso de Matrícula 2027") === 2027 &&
    idDesfase.anioMatricula === 2026 &&
    !idDesfase.esAnioFuturo &&
    idDesfase.desfaseAnioPeriodo?.anioColumna === 2026 &&
    idDesfase.desfaseAnioPeriodo?.anioNombre === 2027 &&
    idDesfase.alertaPeriodoInconsistente !== null &&
    validarCoherenciaPeriodo(2026, "Proceso de Matrícula 2027") !== null &&
    validarCoherenciaPeriodo(2027, "Proceso de Matrícula 2027") === null,
);

caso(
  "esMatriculaExclusivamenteFutura protege 2026 (excluye formal 2027 y legado dic-2026 sin actividad; conserva 2026)",
  esMatriculaExclusivamenteFutura({
    anioConsultado: 2026,
    periodoAnio: 2027,
    periodoNombre: "Proceso de Matrícula 2027",
    fechaAprobacion: "2026-12-14T15:10:00Z",
  }) &&
    esMatriculaExclusivamenteFutura({
      anioConsultado: 2026,
      periodoAnio: 2026,
      periodoNombre: "Proceso de Matrícula 2027",
      fechaAprobacion: "2026-12-14T15:10:30Z",
    }) &&
    !esMatriculaExclusivamenteFutura({
      anioConsultado: 2026,
      periodoAnio: 2026,
      periodoNombre: "Proceso de Matrícula 2027",
      fechaAprobacion: null,
    }) &&
    !esMatriculaExclusivamenteFutura({
      anioConsultado: 2026,
      periodoAnio: 2026,
      periodoNombre: "Proceso de Matrícula 2026",
      fechaAprobacion: "2026-03-05T12:00:00Z",
    }),
);

// ── CASOS 6 y 7: Actas Anuales 2026 e integridad histórica tras matrículas 2027 ───────────
// Escenario realista:
//   · «al-promovido» cursó 6° Básico 2026 (con notas y asistencia 2026 en c6). Luego se registró
//     su matrícula 2027 a 7° Básico (simulando incluso que `alumnos.curso_id` ya hubiese cambiado a c7).
//   · «al-repite» cursó 6° Básico 2026 y se matriculó en 6° Básico 2027.
//   · «al-retirado» cursó 6° Básico 2026 y se retiró en octubre 2026.
//   · «al-7b-2026» cursó 7° Básico 2026 (nómina real 2026 de 7° Básico).
//   · «al-nuevo-2027» es estudiante nuevo matriculado únicamente para 7° Básico 2027.
const alPromovidoEnTablaActual: AlumnoInforme = {
  id: "al-promovido",
  curso_id: "c7", // Supongamos que ya fue movido a 7° para 2027
  nombres: "Sofía",
  apellidos: "Rojas Muñoz",
  rut: "24.111.222-3",
  numero_lista: 1,
  fecha_ingreso: "2022-03-01",
  retirado_en: null,
};
const alRepite: AlumnoInforme = {
  id: "al-repite",
  curso_id: "c6",
  nombres: "Lucas",
  apellidos: "Pérez Díaz",
  rut: "24.333.444-5",
  numero_lista: 2,
  fecha_ingreso: "2023-03-01",
  retirado_en: null,
};
const alRetirado: AlumnoInforme = {
  id: "al-retirado",
  curso_id: "c6",
  nombres: "Mateo",
  apellidos: "Vega Soto",
  rut: "24.555.666-7",
  numero_lista: 3,
  fecha_ingreso: "2024-03-01",
  retirado_en: "2026-10-15",
};
const al7b2026: AlumnoInforme = {
  id: "al-7b-2026",
  curso_id: "c7",
  nombres: "Valentina",
  apellidos: "Campos Lara",
  rut: "23.777.888-9",
  numero_lista: 1,
  fecha_ingreso: "2021-03-01",
  retirado_en: null,
};
const alNuevo2027: AlumnoInforme = {
  id: "al-nuevo-2027",
  curso_id: "c7",
  nombres: "Diego",
  apellidos: "Araya Tapia",
  rut: "24.999.000-1",
  numero_lista: 2,
  fecha_ingreso: "2026-12-14",
  retirado_en: null,
};

// Reconstrucción histórica de 6° Básico 2026:
const nomina6b2026 = resolverNominaHistorica({
  cursoId: "c6",
  desde: "2026-03-01",
  hasta: "2026-12-15",
  alumnosActualesDelCurso: [alRepite, alRetirado],
  alumnosConActividadEnCurso: [alPromovidoEnTablaActual, alRepite, alRetirado],
  alumnosConActividadEnOtroCurso: new Set(["al-7b-2026"]),
  alumnosSoloMatriculaFutura: new Set(["al-nuevo-2027"]),
});

// Reconstrucción histórica de 7° Básico 2026:
const nomina7b2026 = resolverNominaHistorica({
  cursoId: "c7",
  desde: "2026-03-01",
  hasta: "2026-12-15",
  alumnosActualesDelCurso: [al7b2026, alPromovidoEnTablaActual, alNuevo2027],
  alumnosConActividadEnCurso: [al7b2026],
  alumnosConActividadEnOtroCurso: new Set(["al-promovido", "al-repite", "al-retirado"]),
  alumnosSoloMatriculaFutura: new Set(["al-nuevo-2027"]),
});

const asignaturas2026: AsignaturaInforme[] = [
  { id: "len", nombre: "Lenguaje y Comunicación", tipo_evaluacion: "numerica", peso: 1 },
  { id: "mat", nombre: "Matemática", tipo_evaluacion: "numerica", peso: 1 },
];

const notas6b2026Originales: NotaRegistrada[] = [
  { id: "n1", alumno_id: "al-promovido", asignatura_id: "len", nota: 6.2, concepto: null, ponderacion: 1, fecha: "2026-06-10", descripcion: "Nota 1" },
  { id: "n2", alumno_id: "al-promovido", asignatura_id: "len", nota: 6.4, concepto: null, ponderacion: 1, fecha: "2026-11-10", descripcion: "Nota 1" },
  { id: "n3", alumno_id: "al-promovido", asignatura_id: "mat", nota: 5.8, concepto: null, ponderacion: 1, fecha: "2026-06-12", descripcion: "Nota 1" },
  { id: "n4", alumno_id: "al-promovido", asignatura_id: "mat", nota: 6.0, concepto: null, ponderacion: 1, fecha: "2026-11-12", descripcion: "Nota 1" },
  { id: "n5", alumno_id: "al-repite", asignatura_id: "len", nota: 3.4, concepto: null, ponderacion: 1, fecha: "2026-06-10", descripcion: "Nota 1" },
  { id: "n6", alumno_id: "al-repite", asignatura_id: "len", nota: 3.6, concepto: null, ponderacion: 1, fecha: "2026-11-10", descripcion: "Nota 1" },
  { id: "n7", alumno_id: "al-repite", asignatura_id: "mat", nota: 3.2, concepto: null, ponderacion: 1, fecha: "2026-06-12", descripcion: "Nota 1" },
  { id: "n8", alumno_id: "al-repite", asignatura_id: "mat", nota: 3.4, concepto: null, ponderacion: 1, fecha: "2026-11-12", descripcion: "Nota 1" },
];
const snapshotNotasAntes = JSON.stringify(notas6b2026Originales);

const notasPorAlumno = new Map<string, NotaRegistrada[]>();
for (const n of notas6b2026Originales) {
  const arr = notasPorAlumno.get(n.alumno_id) ?? [];
  arr.push(n);
  notasPorAlumno.set(n.alumno_id, arr);
}

const fechasLectivas2026 = Array.from({ length: 10 }, (_, i) =>
  `2026-06-${String(i + 1).padStart(2, "0")}`,
);
const asistencia6b2026Original: RegistroAsistencia[] = [
  ...fechasLectivas2026.map((f) => ({ alumno_id: "al-promovido", fecha: f, estado: "presente" })),
  ...fechasLectivas2026.map((f) => ({ alumno_id: "al-repite", fecha: f, estado: "presente" })),
  ...fechasLectivas2026.slice(0, 5).map((f) => ({ alumno_id: "al-retirado", fecha: f, estado: "presente" })),
];
const snapshotAsistenciaAntes = JSON.stringify(asistencia6b2026Original);
const asistenciaPorAlumno = new Map<string, RegistroAsistencia[]>();
for (const r of asistencia6b2026Original) {
  const arr = asistenciaPorAlumno.get(r.alumno_id) ?? [];
  arr.push(r);
  asistenciaPorAlumno.set(r.alumno_id, arr);
}

const configActa: ConfigInformes = {
  nombre_oficial: "Escuela Nuevo Porvenir",
  provincia: "Cautín",
  comuna: "Temuco",
  rbd: "12345",
  decreto: "Decreto 67",
  direccion: "Camino Rural S/N",
  telefono: "+56900000000",
};
const anio2026: AnioEscolar = {
  s1: { inicio: "2026-03-01", fin: "2026-07-15" },
  s2: { inicio: "2026-07-20", fin: "2026-12-15" },
};

const acta6b2026 = construirActaAnual({
  anioNumero: 2026,
  anio: anio2026,
  corte: "2026-12-15",
  emision: "2026-12-14",
  config: configActa,
  nombreColegio: "Escuela Nuevo Porvenir",
  cursoId: "c6",
  cursoNombre: "6° Básico",
  profesorJefe: "Prof. 6° Básico",
  asignaturas: asignaturas2026,
  alumnos: nomina6b2026,
  notasPorAlumno,
  asistenciaPorAlumno,
  diasCurso: new Set(fechasLectivas2026),
});

const filaProm = acta6b2026.estudiantes.find((f) => f.alumnoId === "al-promovido");
const filaRep = acta6b2026.estudiantes.find((f) => f.alumnoId === "al-repite");
const filaRet = acta6b2026.estudiantes.find((f) => f.alumnoId === "al-retirado");

caso(
  "Caso 6: Actas Anuales 2026 conservan nómina histórica de 6° Básico y excluyen alumnos 2027 de 7° Básico",
  nomina6b2026.map((a) => a.id).join(",") === "al-promovido,al-repite,al-retirado" &&
    nomina6b2026.every((a) => a.curso_id === "c6") &&
    nomina7b2026.map((a) => a.id).join(",") === "al-7b-2026" &&
    acta6b2026.estudiantes.length === 3 &&
    filaProm?.situacionFinal === "Promovido" &&
    filaRep?.situacionFinal === "Pendiente de revisión" &&
    filaRet?.situacionFinal === "Retirado",
  `6°=${nomina6b2026.map((a) => a.id).join(",")} | 7°=${nomina7b2026.map((a) => a.id).join(",")}`,
);

caso(
  "Caso 7: Calificaciones y asistencias históricas 2026 permanecen inmutables sin mezclarse con 2027",
  JSON.stringify(notas6b2026Originales) === snapshotNotasAntes &&
    JSON.stringify(asistencia6b2026Original) === snapshotAsistenciaAntes &&
    acta6b2026.estadisticas.totalCalificaciones === 8 &&
    acta6b2026.estadisticas.totalCalificacionesS1 === 4 &&
    acta6b2026.estadisticas.totalCalificacionesS2 === 4,
);

console.log(`\nResultado matricula-promocion: ${pruebas - fallos}/${pruebas} pasaron`);
if (fallos > 0) process.exit(1);
