// Matrícula: estados, permisos, lectura de la verificación, revisión previa del formulario
// presencial, búsqueda/filtros, modelo de la ficha (con datos y en blanco), antecedentes
// complementarios, PDF real fiel a la planilla Cuarto.xlsx (Carta, 2 páginas) y corrección
// auditada de matrículas oficializadas. Datos sintéticos.
// Uso: node pruebas/construir-esm.mjs pruebas/matricula-revision.test.tsx
// (MATRICULA_PDF_SALIDA=/ruta/{v}.pdf escribe los PDF para revisarlos visualmente)
import { readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  ESTADOS_PENDIENTES,
  ESTADO_MATRICULA,
  erroresParaGuardar,
  filtrarMatriculas,
  coincideBusqueda,
  leerPermisos,
  leerVerificacion,
  mensajeErrorMatricula,
  observacionesParaOficializar,
  sePuedeOficializar,
  type DatosPresenciales,
} from "@/lib/matricula-revision";
import {
  construirFichaMatricula,
  edadAnios,
  fechaFicha,
  antecedentesPlanilla,
  nombreArchivoFicha,
} from "@/lib/matricula-ficha";
import {
  construirOpcionesCursoMatricula,
  crearFichaExtendidaVacia,
  empaquetarObservacionesConFicha,
  resolverCursoSeleccionado,
  separarObservacionesYFicha,
} from "@/lib/ficha-matricula-datos";
import { DatosPostulacion } from "@/lib/matricula-publica.shared";
import { DocumentoFichaMatricula, PAGINAS_FILAS } from "@/components/matricula/FichaMatriculaPdf";
import {
  CELDAS_CASILLAS,
  CELDAS_DATOS,
  COLUMNAS_PT,
  FILAS_PT,
  ROTULOS,
} from "@/lib/matricula-plantilla-cuarto";
import * as fichaGeo from "@/lib/matricula-plantilla-ficha";
import {
  CAMPOS_CORREGIBLES,
  cambiosCorreccion,
  camposQueActualizanNomina,
  erroresCorreccion,
} from "@/lib/matricula-correccion";
import type { Matricula } from "@/lib/matricula.types";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

function mat(p: Partial<Matricula>): Matricula {
  return {
    id: "m1",
    colegio_id: "c1",
    periodo_id: "p1",
    alumno_id: null,
    curso_postula_id: "k1",
    curso_asignado_id: null,
    numero_matricula: null,
    codigo_seguimiento: "MAT-2027-0001",
    estado: "solicitada",
    estudiante_nombres: "José Ignacio",
    estudiante_apellidos: "Muñoz Pérez",
    estudiante_rut: "21.333.444-1",
    estudiante_fecha_nacimiento: "2019-05-10",
    estudiante_genero: "masculino",
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "Los Aromos 123",
    estudiante_comuna: "Concepción",
    estudiante_region: "Biobío",
    estudiante_vive_con: "Madre",
    es_pie: false,
    diagnostico_pie: null,
    prevision_salud: "FONASA",
    alergias_enfermedades: null,
    medicamentos: null,
    apoderado_titular_nombres: "Ana",
    apoderado_titular_apellidos: "Pérez Soto",
    apoderado_titular_rut: "12.345.678-5",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "+56 9 8765 4321",
    apoderado_titular_email: "ana@example.com",
    apoderado_titular_direccion: null,
    apoderado_titular_nivel_estudios: null,
    apoderado_titular_ocupacion: null,
    apoderado_suplente_nombres: null,
    apoderado_suplente_rut: null,
    apoderado_suplente_telefono: null,
    apoderado_suplente_parentesco: null,
    apoderado_suplente_email: null,
    colegio_procedencia: null,
    repite_grado: false,
    prioritario_preferente: false,
    observaciones_apoderado: null,
    observaciones_internas: null,
    revisado_por: null,
    fecha_aprobacion: null,
    created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z",
    cursos_postula: { id: "k1", nombre: "1° Básico A", nivel: "1B" },
    cursos_asignado: null,
    periodos_matricula: { id: "p1", anio: 2027, nombre: "Matrícula 2027" },
    ...p,
  };
}

// 1. Estados
caso(
  "cinco estados del flujo con su nombre",
  [
    ESTADO_MATRICULA.solicitada.etiqueta,
    ESTADO_MATRICULA.en_revision.etiqueta,
    ESTADO_MATRICULA.observada.etiqueta,
    ESTADO_MATRICULA.verificada.etiqueta,
    ESTADO_MATRICULA.aprobada.etiqueta,
  ].join("|") === "Pendiente|En revisión|Observada|Verificada|Matriculada",
);
caso(
  "solo los pendientes se oficializan",
  ESTADOS_PENDIENTES.every(sePuedeOficializar) &&
    !sePuedeOficializar("aprobada") &&
    !sePuedeOficializar("rechazada") &&
    !sePuedeOficializar("retirada") &&
    !sePuedeOficializar("borrador"),
);

// 2. Permisos: solo true explícito
caso(
  "permisos: respuesta vacía no da permisos",
  !leerPermisos(null).aprobar && !leerPermisos({}).verificar,
);
caso("permisos: 'true' en texto no cuenta", !leerPermisos({ aprobar: "true" }).aprobar);
caso(
  "permisos: lectura de la base de datos",
  leerPermisos({ aprobar: true, verificar: true, delegar: false }).aprobar,
);

// 3. Verificación
const v = leerVerificacion({
  ok: false,
  errores: [{ codigo: "run_invalido", campo: "estudiante_rut", mensaje: "RUN inválido" }, 5],
  advertencias: [{ codigo: "alumno_existente", mensaje: "Ya está en la nómina" }],
  revisado_en: "2026-12-10T15:00:00Z",
  alumno_existente_id: "a1",
});
caso(
  "verificación: errores y advertencias",
  !!v &&
    !v.ok &&
    v.errores.length === 1 &&
    v.advertencias.length === 1 &&
    v.errores[0].codigo === "run_invalido" &&
    v.alumnoExistenteId === "a1",
);
caso(
  "verificación: sin dato o mal formada",
  leerVerificacion(null) === null && leerVerificacion({ ok: "si" }) === null,
);

// 4. Mensajes de error
caso(
  "error de duplicado legible",
  /ya tiene una ficha vigente/.test(mensajeErrorMatricula({ code: "23505", message: "x" }, "d")),
);
caso(
  "permiso denegado legible",
  /No tienes permiso/.test(
    mensajeErrorMatricula({ message: "permission denied for function x" }, "d"),
  ),
);
caso(
  "mensaje de la base de datos se conserva",
  mensajeErrorMatricula({ message: "No autorizado para aprobar" }, "d") ===
    "No autorizado para aprobar",
);
caso(
  "sin mensaje usa el texto por defecto",
  mensajeErrorMatricula(null, "por defecto") === "por defecto",
);

// 5. Revisión previa del formulario presencial
const base: DatosPresenciales = {
  estudiante_nombres: "José",
  estudiante_apellidos: "Muñoz",
  estudiante_rut: "21.333.444-1",
  estudiante_fecha_nacimiento: "2019-05-10",
  estudiante_direccion: "Los Aromos 123",
  estudiante_comuna: "Concepción",
  curso_id: "k1",
  apoderado_titular_nombres: "Ana",
  apoderado_titular_apellidos: "Pérez",
  apoderado_titular_rut: "12.345.678-5",
  apoderado_titular_telefono: "987654321",
  apoderado_titular_email: "ana@example.com",
};
caso("ficha presencial completa se guarda", erroresParaGuardar(base).length === 0);
caso(
  "sin curso ni apoderado no se guarda",
  erroresParaGuardar({ ...base, curso_id: "", apoderado_titular_rut: "" }).length === 2,
);
caso(
  "ficha completa sin observaciones",
  observacionesParaOficializar(base, "2026-12-10").length === 0,
);
caso(
  "RUN con dígito verificador malo",
  observacionesParaOficializar({ ...base, estudiante_rut: "21.333.444-9" }, "2026-12-10").some(
    (o) => /RUN del estudiante inválido/.test(o),
  ),
);
caso(
  "apoderado con el mismo RUN del estudiante",
  observacionesParaOficializar({ ...base, apoderado_titular_rut: "21333444-1" }, "2026-12-10").some(
    (o) => /igual al del estudiante/.test(o),
  ),
);
caso(
  "nacimiento futuro, teléfono y correo inválidos",
  observacionesParaOficializar(
    {
      ...base,
      estudiante_fecha_nacimiento: "2027-01-01",
      apoderado_titular_telefono: "123",
      apoderado_titular_email: "ana@",
    },
    "2026-12-10",
  ).length === 3,
);
caso(
  "faltan fecha, domicilio y comuna",
  observacionesParaOficializar(
    { ...base, estudiante_fecha_nacimiento: "", estudiante_direccion: " ", estudiante_comuna: "" },
    "2026-12-10",
  ).length === 3,
);

// 6. Búsqueda y filtros
const lista = [
  mat({ id: "a" }),
  mat({
    id: "b",
    estudiante_nombres: "Camila",
    estudiante_apellidos: "Rojas",
    estudiante_rut: "22.111.222-9",
    estado: "aprobada",
    numero_matricula: 4,
  }),
  mat({
    id: "c",
    estudiante_nombres: "Tomás",
    estudiante_apellidos: "Díaz",
    estudiante_rut: null,
    estado: "verificada",
    curso_postula_id: "k2",
  }),
  mat({
    id: "d",
    estado: "observada",
    periodos_matricula: { id: "p0", anio: 2026, nombre: "2026" },
  }),
];
const ids = (f: Parameters<typeof filtrarMatriculas>[1]) =>
  filtrarMatriculas(lista, f)
    .map((m) => m.id)
    .join("");
const F = { consulta: "", cursoId: "", estado: "todas" as const, anio: null };
caso("búsqueda sin tildes y en otro orden", coincideBusqueda(lista[0], "perez munoz jose"));
caso(
  "búsqueda por RUN sin puntos ni guion",
  coincideBusqueda(lista[1], "221112229") && !coincideBusqueda(lista[0], "22111222"),
);
caso("búsqueda por RUN con puntos", coincideBusqueda(lista[0], "21.333.444"));
caso("filtro pendientes", ids({ ...F, estado: "pendientes" }) === "acd");
caso("filtro verificada", ids({ ...F, estado: "verificada" }) === "c");
caso("filtro año", ids({ ...F, anio: 2026 }) === "d" && ids({ ...F, anio: 2027 }) === "abc");
caso("filtro curso", ids({ ...F, cursoId: "k2" }) === "c");
caso(
  "filtros combinados",
  ids({ ...F, estado: "pendientes", anio: 2027, consulta: "tomas" }) === "c",
);

// 7. Antecedentes de la planilla desde datos_ficha (modelo único de la Ficha Admisión 2026)
const conFicha = antecedentesPlanilla(
  mat({
    datos_ficha: {
      estudiante_telefono: "9 1234 5678",
      anio_ingreso: "2023",
      es_estudiante_nuevo: true,
      tiene_enfermedad_cronica: true,
      detalle_enfermedad_cronica: "Asma",
      impedimento_ed_fisica: false,
      credencial_discapacidad: "en_tramite",
      certificado_calidad_indigena: "si",
      modalidad_almuerzo: "JUNAEB",
      vive_con_opciones: ["MADRE", "ABUELO/A"],
      personas_autorizadas_retiro: [
        { nombre: "Abuela", telefono: "912345678" },
        { nombre: "", telefono: "" },
        { nombre: "Tía", telefono: "" },
        { nombre: "Vecina", telefono: "1" },
      ],
      autoriza_fotos_videos: true,
      inventado: "x",
    },
  } as Partial<Matricula>),
);
caso(
  "antecedentes: datos_ficha a la planilla",
  conFicha.estudiante.fono_contacto === "9 1234 5678" &&
    conFicha.estudiante.estudiante_nuevo === "si" &&
    conFicha.salud.enfermedad_cronica === "Asma" &&
    conFicha.salud.impedimento_ed_fisica === "no" &&
    conFicha.pie.credencial_discapacidad === "en_tramite" &&
    conFicha.socioeconomico.certificado_indigena === "si" &&
    conFicha.socioeconomico.almuerzo === "JUNAEB" &&
    conFicha.socioeconomico.vive.MADRE &&
    conFicha.socioeconomico.vive["ABUELO/A"] &&
    !conFicha.socioeconomico.vive.PADRE &&
    conFicha.autorizaciones.fotos_videos === "si" &&
    conFicha.autorizaciones.vacunacion === "no",
  JSON.stringify(conFicha),
);
caso(
  "antecedentes: autorizados vacíos se descartan",
  conFicha.autorizados_retiro.length === 3 && conFicha.autorizados_retiro[1].nombre === "Tía",
);
const sinFicha = antecedentesPlanilla(
  mat({ alergias_enfermedades: "Polen", medicamentos: "Salbutamol" } as Partial<Matricula>),
);
caso(
  "antecedentes: sin datos_ficha los Sí/No quedan vacíos y la salud viene de la postulación",
  sinFicha.estudiante.estudiante_nuevo === "" &&
    sinFicha.salud.impedimento_ed_fisica === "" &&
    sinFicha.autorizaciones.fotos_videos === "" &&
    sinFicha.salud.alergias === "Polen" &&
    sinFicha.salud.medicamento === "Salbutamol",
);
const desdeRespaldo = antecedentesPlanilla(
  mat({
    observaciones_apoderado: empaquetarObservacionesConFicha("Traer certificado", {
      ...crearFichaExtendidaVacia(2026),
      tiene_alergias: true,
      detalle_alergias: "Maní",
    }),
  } as Partial<Matricula>),
);
caso(
  "antecedentes: respaldo antiguo en observaciones se lee",
  desdeRespaldo.salud.alergias === "Maní" && desdeRespaldo.estudiante.anio_ingreso === "2026",
);

// 8. Modelo de la ficha (celdas de la planilla)
const colegio = {
  nombre: "Colegio Prueba",
  nombreOficial: "Escuela Básica Prueba",
  direccion: "Los Aromos 1",
  telefono: "41 222 3333",
};
const aprobada = mat({
  estado: "aprobada",
  numero_matricula: 17,
  created_at: "2027-03-01T12:00:00Z",
  fecha_aprobacion: "2026-12-10T15:20:00Z",
  repite_grado: false,
  es_pie: true,
  diagnostico_pie: "TEL",
  cursos_asignado: { id: "k1", nombre: "1° Básico A", nivel: "1B" },
  datos_ficha: {
    anio_ingreso: "2027",
    es_estudiante_nuevo: true,
    credencial_discapacidad: "no",
    modalidad_retiro_jornada: "CON SU MADRE",
    modalidad_almuerzo: "JUNAEB",
    personas_autorizadas_retiro: [{ nombre: "Rosa Soto", telefono: "912345678" }],
    autoriza_fotos_videos: true,
    autoriza_vacunacion_cesfam: true,
  },
} as Partial<Matricula>);
const ficha = construirFichaMatricula({
  matricula: aprobada,
  colegio,
  anio: 2027,
  emision: "2026-12-10",
});
caso(
  "ficha: encabezado de la planilla",
  ficha.encabezado.nombre === "ESCUELA BÁSICA PRUEBA" &&
    ficha.encabezado.direccion === "LOS AROMOS 1" &&
    ficha.encabezado.telefono === "41 222 3333" &&
    ficha.encabezado.titulo === "FICHA MATRICULA ADMISIÓN 2027",
);
caso(
  "ficha: franja con curso y número, sin marca de no oficializada",
  /CURSO: 1° BÁSICO A/.test(ficha.encabezado.franja) &&
    /N° MATRÍCULA: 17/.test(ficha.encabezado.franja) &&
    !/NO OFICIALIZADA/.test(ficha.encabezado.franja),
);
caso(
  "ficha: datos en sus celdas",
  ficha.datos.C9 === "José Ignacio Muñoz Pérez" &&
    /21\.333\.444-1/.test(ficha.datos.C11 ?? "") &&
    ficha.datos.G11 === "10/05/2019" &&
    ficha.datos.C15 === "Concepción" &&
    ficha.datos.B21 === "EDAD: 7 Años" &&
    ficha.datos.C35 === "2027" &&
    ficha.datos.G35 === "SI" &&
    ficha.datos.D37 === "NO" &&
    ficha.datos.D39 === "SI" &&
    ficha.datos.G39 === "TEL" &&
    ficha.datos.G54 === "CON SU MADRE" &&
    ficha.datos.G59 === "JUNAEB",
  JSON.stringify(ficha.datos),
);
caso(
  "ficha: madre desde el apoderado titular (parentesco Madre)",
  ficha.datos.C74 === "Ana Pérez Soto" && /12\.345\.678-5/.test(ficha.datos.C76 ?? ""),
);
caso(
  "ficha: autorizados para retirar",
  ficha.datos.B64 === "Rosa Soto" && ficha.datos.F64 === "912345678",
);
caso(
  "ficha: casillas (credencial NO, vive con madre, autorizaciones)",
  ficha.casillas.H42 === true &&
    ficha.casillas.G42 === false &&
    ficha.casillas.F57 === true &&
    ficha.casillas.I92 === true &&
    ficha.casillas.I94 === false &&
    ficha.casillas.I96 === true,
);
caso(
  "ficha: celdas conocidas por la plantilla",
  Object.keys(ficha.datos).every((k) => k in fichaGeo.CELDAS_DATOS),
);
{
  const seis = Array.from({ length: 6 }, (_, i) => ({ nombre: `Autorizado ${i + 1}`, telefono: `90000000${i + 1}` }));
  const conSeis = construirFichaMatricula({
    matricula: { ...aprobada, datos_ficha: { ...(aprobada.datos_ficha as object), personas_autorizadas_retiro: seis } } as Matricula,
    colegio,
    anio: 2027,
    emision: "2026-12-10",
  });
  caso(
    "ficha: seis personas autorizadas para retirar, en orden",
    fichaGeo.CELDAS_AUTORIZADOS.length === 6 &&
      fichaGeo.CELDAS_AUTORIZADOS.every(
        ([n, t], i) => conSeis.datos[n] === `Autorizado ${i + 1}` && conSeis.datos[t] === `90000000${i + 1}`,
      ),
    JSON.stringify(conSeis.datos),
  );
}
caso(
  "ficha: identifica al apoderado titular (nombre y RUN sobre «NOMBRE APODERADO»)",
  /Ana/.test(ficha.datos.B104 ?? "") && (ficha.datos.B104 ?? "").includes("RUN 12.345.678-5"),
  String(ficha.datos.B104),
);
{
  const completa = construirFichaMatricula({
    matricula: {
      ...aprobada,
      apoderado_titular_email: "ana@ejemplo.cl",
      datos_ficha: {
        ...(aprobada.datos_ficha as object),
        vive_con_opciones: ["MADRE", "OTRO"],
        vive_con_otro: "Hermana mayor",
        proceso_judicial_vigente: true,
        detalle_proceso_judicial: "Medida de protección vigente",
        declara_adhesion_pei_rice_sae: true,
      },
    } as Matricula,
    colegio,
    anio: 2027,
    emision: "2026-12-10",
  });
  caso(
    "ficha: todos los campos (detalle judicial, otro con quién vive, apoderado titular, PEI)",
    completa.datos.H52 === "SI" &&
      completa.datos.JUDICIAL_DETALLE === "Medida de protección vigente" &&
      completa.datos.VIVE_OTRO === "OTRO: Hermana mayor" &&
      completa.casillas.I57 === true &&
      /Ana Pérez Soto · MADRE · RUN 12\.345\.678-5/.test(completa.datos.APODERADO_TITULAR ?? "") &&
      (completa.datos.APODERADO_TITULAR ?? "").includes("ana@ejemplo.cl") &&
      completa.casillas.PEI === true,
    JSON.stringify(completa.datos),
  );
  caso("ficha: sin declaración PEI no se marca la casilla", ficha.casillas.PEI === false);
}
{
  const ruta = readFileSync("src/routes/matricula.$id.tsx", "utf8");
  caso(
    "impresión unificada: «Imprimir Ficha Oficial» usa el mismo generador PDF (sin ficha HTML propia)",
    !ruta.includes("ficha-matricula-print") &&
      !ruta.includes("printFit") &&
      /setVerFicha\("imprimir"\)/.test(ruta) &&
      /setVerFicha\("ver"\)/.test(ruta) &&
      ruta.includes("imprimirAlAbrir={verFicha === \"imprimir\"}") &&
      !readFileSync("src/styles.css", "utf8").includes("ficha-matricula-print"),
  );
}
const pend = construirFichaMatricula({
  matricula: mat({}),
  colegio,
  anio: 2027,
  emision: "2026-12-10",
});
caso(
  "ficha no oficializada marcada y sin número",
  /FICHA NO OFICIALIZADA/.test(pend.encabezado.franja) &&
    !/N° MATRÍCULA/.test(pend.encabezado.franja),
);
const vacia = construirFichaMatricula({
  matricula: null,
  colegio,
  anio: 2027,
  emision: "2026-12-10",
});
caso(
  "ficha en blanco: solo «EDAD», sin casillas marcadas ni franja",
  vacia.vacia &&
    JSON.stringify(vacia.datos) === JSON.stringify({ B21: "EDAD" }) &&
    Object.values(vacia.casillas).every((v) => !v) &&
    vacia.encabezado.franja === "",
);
caso(
  "edad cumplida (antes y después del cumpleaños)",
  edadAnios("2019-05-10", "2027-05-09") === 7 && edadAnios("2019-05-10", "2027-05-10") === 8,
);
caso("fecha dd/mm/aaaa", fechaFicha("2017-03-20") === "20/03/2017" && fechaFicha(null) === "");
caso(
  "nombre de archivo sin tildes",
  nombreArchivoFicha(aprobada, 2027) === "Ficha_matricula_2027_Munoz_Perez_Jose_Ignacio.pdf" &&
    nombreArchivoFicha(null, 2027) === "Ficha_matricula_2027_en_blanco.pdf",
);

// 8b. Plantilla generada desde Cuarto.xlsx (hoja en blanco «16»)
caso("plantilla: 9 columnas A:I y 106 filas", COLUMNAS_PT.length === 9 && FILAS_PT.length === 106);
const rotulos = ROTULOS.map((r) => r.t).join(" | ");
caso(
  "plantilla: secciones, rótulos y firmas de la planilla",
  [
    "ANTECEDENTES ESTUDIANTE",
    "ANTECEDENTES DE SALUD DEL ESTUDIANTE",
    "ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE",
    "ANTECEDENTES SOCIECONÓMICOS DEL ESTUDIANTE",
    "PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE",
    "ANTECEDENTES PADRES/ APODERADOS/ TUTOR LEGAL",
    "AUTORIZACIONES",
    "NOMBRE APODERADO",
    "FIRMA APODERADO",
    "CON QUIÉN VIVE EL ESTUDIANTE EN CASA",
  ].every((t) => rotulos.includes(t)),
);
caso("plantilla: 12 casillas de verificación", Object.keys(CELDAS_CASILLAS).length === 12);
caso(
  "ficha: corte de página antes de «Personas autorizadas» (fila 61 de la planilla = 62 de la ficha)",
  PAGINAS_FILAS[0][1] === 61 && PAGINAS_FILAS[1][0] === 62 && PAGINAS_FILAS[1][1] === 112,
);

// 8c. Ficha HorarioES derivada de la planilla: seis autorizados y recuadro de firma
{
  const g = fichaGeo;
  const rot = (t: string) => g.ROTULOS.find((r) => r.t === t)!;
  caso(
    "ficha: 112 filas (planilla + detalle judicial + 3 autorizados + apoderado titular)",
    g.FILAS_PT.length === 112,
  );
  caso(
    "ficha: filas de la planilla desplazadas por las filas agregadas",
    g.filaFicha(52) === 52 &&
      g.filaFicha(53) === 54 &&
      rot("PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE").r[0] === 62 &&
      rot("ANTECEDENTES PADRES/ APODERADOS/ TUTOR LEGAL").r[0] === 74 &&
      g.CELDAS_DATOS.C74.r[0] === 78 &&
      g.CELDAS_CASILLAS_FICHA.I92.r[0] === 98 &&
      rot("NOMBRE APODERADO").r[0] === 110,
  );
  caso(
    "ficha: tabla de autorizados con 6 filas bordeadas y bordes verticales hasta la fila 70",
    [65, 66, 67, 68, 69, 70].every((f) => g.LINEAS_H.some(([b, c1, c2]) => b === f && c1 === 2 && c2 === 9)) &&
      g.LINEAS_V.filter(([, f1, f2]) => f1 === 64 && f2 === 70).length === 3,
  );
  caso(
    "ficha: rótulos y celdas de los campos agregados (detalle judicial, apoderado titular, otro, PEI)",
    rot("DETALLE").r[0] === 53 &&
      g.CELDAS_DATOS.JUDICIAL_DETALLE.r[0] === 53 &&
      rot("APODERADO TITULAR").r[0] === 94 &&
      g.CELDAS_DATOS.APODERADO_TITULAR.r[0] === 94 &&
      g.CELDAS_DATOS.VIVE_OTRO.r[0] === 59 &&
      g.CELDAS_CASILLAS_FICHA.PEI.r[1] === 9 &&
      g.ROTULOS.some((r) => r.t.startsWith("DECLARO RECIBIR") && r.r[3] === 8),
  );
  caso(
    "ficha: siete bloques (barras verdes) como en la planilla",
    g.RELLENOS.filter(([f1]) => f1 > 5).length === 7,
  );
  const alto = (a: number, b: number) => g.FILAS_PT.slice(a - 1, b).reduce((x, y) => x + y, 0);
  const firma = g.RECUADRO_FIRMA;
  caso(
    "ficha: recuadro de firma amplio (≥ 85 pt de planilla) a la derecha de «NOMBRE APODERADO»",
    alto(firma[0], firma[2]) >= 85 &&
      firma[1] === 6 &&
      firma[3] === 9 &&
      rot("FIRMA APODERADO").r[0] === firma[0] &&
      rot("NOMBRE APODERADO").r[0] === g.RECUADRO_NOMBRE[0],
  );
  const util = g.PAGINA.alto - 2 * g.PAGINA.margenY;
  const escala = Math.floor(((g.PAGINA.ancho - 2 * g.PAGINA.margenX) / COLUMNAS_PT.reduce((a, b) => a + b, 0)) * 100) / 100;
  caso(
    "ficha: cada página cabe en la hoja Carta",
    PAGINAS_FILAS.every(([d, h]) => alto(d, h) * escala <= util),
    PAGINAS_FILAS.map(([d, h]) => (alto(d, h) * escala).toFixed(0)).join(" / "),
  );
}

// 9. PDF real
for (const [nombre, f] of [
  ["datos", ficha],
  ["blanco", vacia],
] as const) {
  const buf = await renderToBuffer(
    createElement(DocumentoFichaMatricula, { fichas: [f], logo: null, titulo: nombre }) as never,
  );
  const texto = buf.toString("latin1");
  const paginas = (texto.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const carta = /\/MediaBox\s*\[\s*0\s+0\s+612\s+792\s*\]/.test(texto);
  caso(`PDF ${nombre}: Carta vertical, 2 páginas`, carta && paginas === 2, `${paginas} páginas`);
  const salida = process.env.MATRICULA_PDF_SALIDA;
  if (salida) writeFileSync(salida.replace("{v}", nombre), buf);
}
{
  const buf = await renderToBuffer(
    createElement(DocumentoFichaMatricula, {
      fichas: [ficha, pend],
      logo: null,
      titulo: "lote",
    }) as never,
  );
  const paginas = (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  caso("PDF de varias fichas: 2 páginas por ficha", paginas === 4, `${paginas} páginas`);
}
{
  // Logo del colegio (PNG de 1×1) incrustado en la primera hoja del PDF que se imprime y descarga.
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const buf = await renderToBuffer(
    createElement(DocumentoFichaMatricula, {
      fichas: [pend],
      logo: { src: png, ancho: 1, alto: 1 },
      titulo: "logo",
    }) as never,
  );
  const texto = buf.toString("latin1");
  caso("PDF con logo: imagen incrustada", /\/Subtype\s*\/Image/.test(texto));
}

// 10. Corrección auditada de una matrícula oficializada
const original = aprobada as unknown as Record<string, unknown>;
const editado: Record<string, string> = {
  estudiante_apellidos: "Muñoz Peña",
  estudiante_rut: "21.333.444-1",
  apoderado_titular_telefono: " +56 9 8765 4321 ",
  es_pie: "si",
  repite_grado: "",
  estudiante_comuna: "Talcahuano",
};
const cambios = cambiosCorreccion(original, editado);
caso(
  "corrección: solo lo que cambia (espacios y valores iguales no cuentan)",
  JSON.stringify(cambios) ===
    JSON.stringify({
      estudiante_apellidos: "Muñoz Peña",
      estudiante_comuna: "Talcahuano",
      repite_grado: null,
    }),
  JSON.stringify(cambios),
);
caso(
  "corrección: avisa qué datos actualizan la nómina",
  camposQueActualizanNomina(cambios).join(",") === "Estudiante: Apellidos",
);
caso(
  "corrección: motivo obligatorio",
  erroresCorreccion(cambios, "error").some((e) => /motivo/.test(e)),
);
caso(
  "corrección válida",
  erroresCorreccion(cambios, "Apellido mal digitado en la postulación").length === 0,
);
caso(
  "corrección: sin cambios no se envía",
  erroresCorreccion({}, "Motivo suficientemente largo").length === 1,
);
caso(
  "corrección: RUN, fecha y obligatorios validados",
  erroresCorreccion(
    {
      estudiante_rut: "21.333.444-2",
      estudiante_fecha_nacimiento: "2019-02-30",
      estudiante_nombres: null,
    },
    "Motivo suficientemente largo",
  ).length === 3,
);
caso(
  "corrección: nunca ofrece número, estado, curso, período ni alumno",
  !CAMPOS_CORREGIBLES.some((c) =>
    [
      "numero_matricula",
      "estado",
      "curso_asignado_id",
      "periodo_id",
      "alumno_id",
      "colegio_id",
      "fecha_aprobacion",
      "revisado_por",
    ].includes(c.clave),
  ),
);

{
  const sql = readFileSync("supabase/migrations/20261211120200_matricula_correcciones.sql", "utf8");
  const bloque = /campos_corregibles\(\)[\s\S]*?array\[([\s\S]*?)\]::text\[\]/.exec(sql)?.[1] ?? "";
  const enSql = [...bloque.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  const enApp = CAMPOS_CORREGIBLES.map((c) => c.clave).sort();
  caso(
    "corrección: mismos campos en la app y en la migración",
    JSON.stringify(enSql) === JSON.stringify(enApp),
    `${enSql.length}/${enApp.length}`,
  );
}

// 11. Ficha Admisión 2026 (código del establecimiento integrado desde main)
{
  const opciones = construirOpcionesCursoMatricula([
    { id: "k-pk", nombre: "Pre-Kinder" },
    { id: "k-k", nombre: "Kínder" },
    { id: "k-1", nombre: "1° Básico" },
    { id: "k-4", nombre: "4to Básico" },
    { id: "k-1m", nombre: "1° Medio" },
  ]);
  caso(
    "cursos: Pre-Kínder a 8° con su id real cuando existe",
    opciones.length === 10 &&
      opciones[0].cursoId === "k-pk" &&
      opciones[1].cursoId === "k-k" &&
      opciones[2].cursoId === "k-1" &&
      opciones[5].cursoId === "k-4" &&
      opciones[9].cursoId === null &&
      !opciones.some((o) => o.cursoId === "k-1m"),
    JSON.stringify(opciones.map((o) => o.cursoId)),
  );
  caso(
    "cursos: opción sin curso en la base no inventa id",
    resolverCursoSeleccionado("estandar:8°", opciones).cursoId === null &&
      resolverCursoSeleccionado("estandar:8°", opciones).label === "8°",
  );
  const sep = separarObservacionesYFicha(
    empaquetarObservacionesConFicha("Comentario", {
      ...crearFichaExtendidaVacia(2026),
      autoriza_fotos_videos: true,
    }),
  );
  caso(
    "respaldo antiguo: comentario y ficha se separan",
    sep.comentarioLibre === "Comentario" && sep.fichaEmbebida?.autoriza_fotos_videos === true,
  );
  caso(
    "respaldo antiguo incompleto: solo comentario",
    separarObservacionesYFicha('Nota\n---FICHA_MATRICULA_V2---\n{"x":').fichaEmbebida === null,
  );
  const baseP = {
    curso_postula_id: "",
    estudiante_nombres: "A",
    estudiante_apellidos: "B",
    estudiante_rut: "",
    estudiante_fecha_nacimiento: "",
    estudiante_genero: "femenino",
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "",
    estudiante_comuna: "",
    estudiante_region: "",
    estudiante_vive_con: "",
    prevision_salud: "FONASA",
    es_pie: false,
    diagnostico_pie: "",
    alergias_enfermedades: "",
    medicamentos: "",
    colegio_procedencia: "",
    repite_grado: false,
    prioritario_preferente: false,
    apoderado_titular_nombres: "C",
    apoderado_titular_apellidos: "D",
    apoderado_titular_rut: "13.579.246-2",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "+56911111111",
    apoderado_titular_email: "",
    apoderado_titular_direccion: "",
    apoderado_titular_nivel_estudios: "",
    apoderado_titular_ocupacion: "",
    apoderado_suplente_nombres: "",
    apoderado_suplente_rut: "",
    apoderado_suplente_telefono: "",
    apoderado_suplente_parentesco: "",
    apoderado_suplente_email: "",
    observaciones_apoderado: "",
  };
  const conDatos = DatosPostulacion.safeParse({
    ...baseP,
    datos_ficha: { ...crearFichaExtendidaVacia(2026), autoriza_fotos_videos: true },
  });
  caso(
    "portal: acepta datos_ficha válido",
    conDatos.success,
    conDatos.success ? "" : JSON.stringify(conDatos.error.issues.slice(0, 2)),
  );
  caso(
    "portal: rechaza claves desconocidas (esquema estricto)",
    !DatosPostulacion.safeParse({ ...baseP, ficha_complementaria: {} }).success,
  );
  caso(
    "portal: comentario del apoderado admite 8000 caracteres (límite de LeonYaM, cabe el respaldo)",
    DatosPostulacion.safeParse({ ...baseP, observaciones_apoderado: "x".repeat(8000) }).success,
  );
  caso(
    "portal: comentario del apoderado rechaza 8001 caracteres",
    !DatosPostulacion.safeParse({ ...baseP, observaciones_apoderado: "x".repeat(8001) }).success,
  );
}

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
