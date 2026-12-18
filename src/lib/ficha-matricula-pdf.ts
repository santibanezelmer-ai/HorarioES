// Generador de Ficha Oficial de Matrícula en PDF (impresión Tamaño Carta / Guardar como PDF)
// basado íntegramente en la planilla "FICHA MATRÍCULA ADMISIÓN 2026".
import {
  OPCIONES_VIVE_CON,
  calcularEdadDesdeFecha,
  etiquetaEstadoTramite,
  type FichaMatriculaExtendida,
} from "@/lib/ficha-matricula-datos";

export interface DatosExportarFichaPDF {
  colegioNombre?: string | null;
  anio?: number | string | null;
  numeroMatricula?: number | string | null;
  codigoSeguimiento?: string | null;
  cursoNombre?: string | null;
  estudiante: {
    nombres?: string | null;
    apellidos?: string | null;
    rut?: string | null;
    fecha_nacimiento?: string | null;
    genero?: string | null;
    nacionalidad?: string | null;
    direccion?: string | null;
    comuna?: string | null;
  };
  academico: {
    colegio_procedencia?: string | null;
    repite_grado?: boolean;
    es_pie?: boolean;
    diagnostico_pie?: string | null;
    prioritario_preferente?: boolean;
  };
  salud: {
    prevision_salud?: string | null;
  };
  apoderadoTitular: {
    nombres?: string | null;
    apellidos?: string | null;
    rut?: string | null;
    parentesco?: string | null;
    telefono?: string | null;
    email?: string | null;
    direccion?: string | null;
    nivel_estudios?: string | null;
    ocupacion?: string | null;
  };
  apoderadoSuplente?: {
    nombres?: string | null;
    rut?: string | null;
    telefono?: string | null;
  };
  observaciones?: string | null;
  ficha: FichaMatriculaExtendida;
}

function esc(v: string | number | null | undefined): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function val(v: string | number | null | undefined, fallback = "—"): string {
  const s = String(v ?? "").trim();
  return s ? esc(s) : fallback;
}

export function exportarFichaMatriculaPDF(datos: DatosExportarFichaPDF): boolean {
  const win = window.open("", "_blank", "width=900,height=1050");
  if (!win) return false;

  const { ficha, estudiante, academico, salud, apoderadoTitular, apoderadoSuplente } = datos;
  const nombreColegio = datos.colegioNombre?.trim() || "ESCUELA ESTACIÓN NUEVO PORVENIR";
  const anio = datos.anio || new Date().getFullYear();
  const nombreEstudiante = `${estudiante.nombres ?? ""} ${estudiante.apellidos ?? ""}`.trim();
  const nombreApoderado =
    ficha.nombre_apoderado_firma.trim() ||
    `${apoderadoTitular.nombres ?? ""} ${apoderadoTitular.apellidos ?? ""}`.trim();
  const edadMostrar =
    ficha.estudiante_edad.trim() || calcularEdadDesdeFecha(estudiante.fecha_nacimiento);

  const autorizadasBase =
    ficha.personas_autorizadas_retiro.length >= 3
      ? ficha.personas_autorizadas_retiro
      : [
          ...ficha.personas_autorizadas_retiro,
          ...Array.from(
            { length: Math.max(0, 3 - ficha.personas_autorizadas_retiro.length) },
            () => ({ nombre: "", telefono: "" })
          ),
        ];

  const viveConHtml =
    OPCIONES_VIVE_CON.map(
      (op) =>
        `<span style="margin-right:10px;">${ficha.vive_con_opciones.includes(op) ? "☑" : "☐"} ${esc(op)}</span>`
    ).join("") +
    (ficha.vive_con_opciones.includes("OTRO") && ficha.vive_con_otro.trim()
      ? ` (${esc(ficha.vive_con_otro)})`
      : "");

  const filasAutorizadasHtml = autorizadasBase
    .map(
      (p) =>
        `<tr><td style="height:18px;">${esc(p.nombre)}</td><td class="mono">${esc(p.telefono)}</td></tr>`
    )
    .join("");

  const tituloDoc = `Ficha de Matrícula ${anio}${nombreEstudiante ? ` — ${nombreEstudiante}` : ""}`;

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${esc(tituloDoc)}</title>
  <style>
    @page { size: letter portrait; margin: 9mm 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      margin: 0;
      padding: 12px;
      font-size: 8pt;
      line-height: 1.2;
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 10px;
      padding-bottom: 8px;
      border-bottom: 1px solid #e2e8f0;
    }
    .toolbar button {
      background: #0f4c5c;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 7px 14px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .toolbar button.sec {
      background: #f1f5f9;
      color: #0f172a;
      border: 1px solid #cbd5e1;
    }
    /* Ancho útil de hoja Carta (215.9mm - 20mm márgenes = 195.9mm) */
    .sheet { width: 100%; max-width: 195mm; margin: 0 auto; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: #0f4c5c;
      color: #fff;
      border-radius: 6px 6px 0 0;
      border-bottom: 3px solid #0f172a;
      padding: 8px 10px;
      margin-bottom: 8px;
    }
    .school h1 { margin: 0; font-size: 11pt; text-transform: uppercase; color: #fff; }
    .school p { margin: 2px 0 0; font-size: 7.2pt; color: #e0f2f1; }
    .badge-title {
      border: 1.5px solid #e0f2f1;
      background: #0a3642;
      color: #fff;
      padding: 4px 8px;
      font-weight: 700;
      font-size: 9pt;
      text-transform: uppercase;
      text-align: center;
      border-radius: 4px;
    }
    .num-box {
      border: 1px solid #e0f2f1;
      background: #e0f2f1;
      color: #0f172a;
      border-radius: 4px;
      padding: 3px 7px;
      text-align: right;
      min-width: 102px;
    }
    .num-box .lbl { font-size: 6.2pt; text-transform: uppercase; font-weight: 700; color: #0f4c5c; }
    .num-box .val { font-size: 9.5pt; font-weight: 700; font-family: ui-monospace, Consolas, monospace; color: #0f172a; }
    .num-box .sub { font-size: 6.2pt; font-family: ui-monospace, Consolas, monospace; color: #334155; }
    .section { margin-bottom: 6px; break-inside: avoid; page-break-inside: avoid; }
    .sec-title {
      background: #0f4c5c;
      color: #fff;
      border: 1px solid #0f4c5c;
      border-bottom: none;
      padding: 3px 6px;
      font-weight: 700;
      font-size: 7.6pt;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    table { width: 100%; border-collapse: collapse; font-size: 7.4pt; }
    th, td { border: 1px solid #64748b; padding: 2.5px 5px; vertical-align: top; text-align: left; color: #0f172a; }
    th { background: #e6f1f3; color: #0a3642; font-weight: 700; }
    .lbl-cell { font-weight: 700; background: #f8fafc; color: #0f172a; }
    .center { text-align: center; font-weight: 700; color: #0f4c5c; }
    .mono { font-family: ui-monospace, Consolas, monospace; }
    .firmas {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      margin-top: 24px;
      text-align: center;
      font-size: 7.8pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .firma-box { border-top: 1.5px solid #0f4c5c; padding-top: 4px; }
    .firma-name { font-weight: 700; text-transform: uppercase; margin: 0; color: #0f172a; }
    .firma-sub { font-size: 6.8pt; color: #475569; margin: 2px 0 0; }
    .footer {
      text-align: center;
      font-size: 6.5pt;
      color: #64748b;
      margin-top: 10px;
      padding-top: 4px;
      border-top: 1px solid #cbd5e1;
    }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
      .sheet { max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" onclick="window.print()">Imprimir / Guardar PDF (Carta)</button>
    <button type="button" class="sec" onclick="window.close()">Cerrar</button>
  </div>

  <div class="sheet">
    <div class="header">
      <div class="school">
        <h1>${esc(nombreColegio)}</h1>
        <p>Libro de Matrícula y Registro Escolar Oficial</p>
      </div>
      <div class="badge-title">FICHA MATRÍCULA ADMISIÓN ${esc(anio)}</div>
      <div class="num-box">
        <div class="lbl">N° Matrícula</div>
        <div class="val">${datos.numeroMatricula ? `#${esc(datos.numeroMatricula)}` : "BORRADOR"}</div>
        ${datos.codigoSeguimiento ? `<div class="sub">${esc(datos.codigoSeguimiento)}</div>` : ""}
      </div>
    </div>

    <!-- 1. ANTECEDENTES ESTUDIANTE -->
    <div class="section">
      <div class="sec-title">1. ANTECEDENTES DEL ESTUDIANTE</div>
      <table>
        <tbody>
          <tr>
            <td class="lbl-cell" style="width:22%;">NOMBRE COMPLETO</td>
            <td colspan="3"><strong>${val(nombreEstudiante)}</strong></td>
          </tr>
          <tr>
            <td class="lbl-cell">RUT / IPE</td>
            <td class="mono" style="width:28%;">${val(estudiante.rut, "Sin RUT (IPE)")}</td>
            <td class="lbl-cell" style="width:22%;">FECHA NACIMIENTO</td>
            <td>${val(estudiante.fecha_nacimiento)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">DOMICILIO</td>
            <td colspan="3">${val(estudiante.direccion)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">COMUNA</td>
            <td>${val(estudiante.comuna)}</td>
            <td class="lbl-cell">SEXO / GÉNERO</td>
            <td style="text-transform:capitalize;">${val(estudiante.genero)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">FONO CONTACTO</td>
            <td class="mono">${val(ficha.estudiante_telefono || apoderadoTitular.telefono)}</td>
            <td class="lbl-cell">NACIONALIDAD</td>
            <td>${val(estudiante.nacionalidad, "Chilena")}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 2. ANTECEDENTES DE SALUD -->
    <div class="section">
      <div class="sec-title">2. ANTECEDENTES DE SALUD DEL ESTUDIANTE</div>
      <table>
        <tbody>
          <tr>
            <td class="lbl-cell" style="width:14%;">EDAD</td>
            <td style="width:16%;">${val(edadMostrar)}</td>
            <td class="lbl-cell" style="width:18%;">PREVISIÓN</td>
            <td colspan="3">${val(salud.prevision_salud, "FONASA")}</td>
          </tr>
          <tr>
            <td class="lbl-cell" colspan="3">ALERGIAS</td>
            <td class="center" style="width:8%;">${ficha.tiene_alergias ? "SÍ" : "NO"}</td>
            <td class="lbl-cell" style="width:10%;">¿CUÁL?</td>
            <td>${ficha.tiene_alergias ? val(ficha.detalle_alergias) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell" colspan="3">TOMA ALGÚN MEDICAMENTO</td>
            <td class="center">${ficha.toma_medicamento ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">¿CUÁL?</td>
            <td>${ficha.toma_medicamento ? val(ficha.detalle_medicamento) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell" colspan="3">ENFERMEDAD CRÓNICA</td>
            <td class="center">${ficha.tiene_enfermedad_cronica ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">¿CUÁL?</td>
            <td>${ficha.tiene_enfermedad_cronica ? val(ficha.detalle_enfermedad_cronica) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell" colspan="3">DIAGNÓSTICO MÉDICO</td>
            <td class="center">${ficha.tiene_diagnostico_medico ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">¿CUÁL?</td>
            <td>${ficha.tiene_diagnostico_medico ? val(ficha.detalle_diagnostico_medico) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell" colspan="3">IMPEDIMENTO PARA REALIZAR EDUCACIÓN FÍSICA</td>
            <td class="center">${ficha.impedimento_ed_fisica ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">MOTIVO</td>
            <td>${ficha.impedimento_ed_fisica ? val(ficha.motivo_impedimento_ed_fisica) : "—"}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 3. ANTECEDENTES ACADÉMICOS -->
    <div class="section">
      <div class="sec-title">3. ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE</div>
      <table>
        <tbody>
          <tr>
            <td class="lbl-cell" style="width:32%;">ESTABLECIMIENTO DE PROCEDENCIA</td>
            <td colspan="2">${val(academico.colegio_procedencia, "Continuidad en el establecimiento")}</td>
            <td class="lbl-cell" style="width:12%;">CURSO</td>
            <td><strong>${val(datos.cursoNombre)}</strong></td>
          </tr>
          <tr>
            <td class="lbl-cell">AÑO DE INGRESO</td>
            <td class="mono">${val(ficha.anio_ingreso)}</td>
            <td class="lbl-cell" colspan="2">ESTUDIANTE NUEVO/A</td>
            <td class="center">${ficha.es_estudiante_nuevo ? "SÍ" : "NO"}</td>
          </tr>
          <tr>
            <td class="lbl-cell">¿HAS REPETIDO DE CURSO?</td>
            <td class="center">${academico.repite_grado ? "SÍ" : "NO"}</td>
            <td class="lbl-cell" style="width:14%;">¿CUÁL?</td>
            <td colspan="2">${academico.repite_grado ? val(ficha.curso_repetido) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell">¿REQUIERE APOYO PIE?</td>
            <td class="center">${academico.es_pie ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">DIAGNÓSTICO</td>
            <td colspan="2">${academico.es_pie ? val(academico.diagnostico_pie) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell">ENTREGA CARPETA PIE</td>
            <td class="center">${ficha.entrega_carpeta_pie ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">CREDENCIAL DISCAPACIDAD</td>
            <td colspan="2">
              <span style="margin-right:8px;">${ficha.credencial_discapacidad === "si" ? "☑" : "☐"} SÍ</span>
              <span style="margin-right:8px;">${ficha.credencial_discapacidad === "no" ? "☑" : "☐"} NO</span>
              <span>${ficha.credencial_discapacidad === "en_tramite" ? "☑" : "☐"} EN TRÁMITE</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 4. ANTECEDENTES SOCIOECONÓMICOS -->
    <div class="section">
      <div class="sec-title">4. ANTECEDENTES SOCIOECONÓMICOS DEL ESTUDIANTE</div>
      <table>
        <tbody>
          <tr>
            <td class="lbl-cell" style="width:48%;">REQUIERE MOVILIZACIÓN RURAL POR SUBVENCIÓN DEL ESTADO</td>
            <td class="center" style="width:8%;">${ficha.requiere_movilizacion_rural ? "SÍ" : "NO"}</td>
            <td class="lbl-cell" style="width:12%;">SECTOR</td>
            <td>${ficha.requiere_movilizacion_rural ? val(ficha.sector_movilizacion_rural) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell">SE RECONOCE CON ASCENDENCIA INDÍGENA</td>
            <td class="center">${ficha.ascendencia_indigena ? "SÍ" : "NO"}</td>
            <td class="lbl-cell">¿CUÁL?</td>
            <td>${ficha.ascendencia_indigena ? val(ficha.pueblo_indigena) : "—"}</td>
          </tr>
          <tr>
            <td class="lbl-cell">TIENE CERTIFICADO DE CALIDAD INDÍGENA</td>
            <td colspan="3">${esc(etiquetaEstadoTramite(ficha.certificado_calidad_indigena))}</td>
          </tr>
          <tr>
            <td class="lbl-cell">PROCESO JUDICIAL VIGENTE VINCULADO AL ESTUDIANTE</td>
            <td colspan="3">
              <strong>${ficha.proceso_judicial_vigente ? "SÍ" : "NO"}</strong>${
    ficha.proceso_judicial_vigente && ficha.detalle_proceso_judicial.trim()
      ? ` — ${esc(ficha.detalle_proceso_judicial)}`
      : ""
  }
            </td>
          </tr>
          <tr>
            <td class="lbl-cell">AL TÉRMINO DE JORNADA ESCOLAR SE RETIRARÁ DEL ESTABLECIMIENTO</td>
            <td colspan="3">${val(ficha.modalidad_retiro_jornada)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">CON QUIÉN VIVE EL ESTUDIANTE EN CASA</td>
            <td colspan="3">${viveConHtml}</td>
          </tr>
          <tr>
            <td class="lbl-cell">MODALIDAD DE ALMUERZO</td>
            <td>${val(ficha.modalidad_almuerzo)}</td>
            <td class="lbl-cell">PRIORITARIO / PREFERENTE SEP</td>
            <td class="center">${academico.prioritario_preferente ? "SÍ" : "NO"}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 5. PERSONAS AUTORIZADAS PARA RETIRAR -->
    <div class="section">
      <div class="sec-title">5. PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE</div>
      <table>
        <thead>
          <tr>
            <th style="width:65%;">NOMBRE COMPLETO</th>
            <th style="width:35%;">NÚMERO DE TELÉFONO</th>
          </tr>
        </thead>
        <tbody>
          ${filasAutorizadasHtml}
        </tbody>
      </table>
    </div>

    <!-- 6. ANTECEDENTES PADRES / APODERADOS / TUTOR LEGAL -->
    <div class="section">
      <div class="sec-title">6. ANTECEDENTES PADRES / APODERADOS / TUTOR LEGAL</div>
      <table>
        <thead>
          <tr>
            <th style="width:20%;">CAMPO</th>
            <th style="width:40%;">DATOS DE LA MADRE</th>
            <th style="width:40%;">DATOS DEL PADRE</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="lbl-cell">NOMBRE COMPLETO</td>
            <td>${val(ficha.madre.nombre_completo)}</td>
            <td>${val(ficha.padre.nombre_completo)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">RUT</td>
            <td class="mono">${val(ficha.madre.rut)}</td>
            <td class="mono">${val(ficha.padre.rut)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">FECHA NACIMIENTO</td>
            <td>${val(ficha.madre.fecha_nacimiento)}</td>
            <td>${val(ficha.padre.fecha_nacimiento)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">PROFESIÓN U OFICIO</td>
            <td>${val(ficha.madre.profesion_oficio)}</td>
            <td>${val(ficha.padre.profesion_oficio)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">NIVEL EDUCACIONAL</td>
            <td>${val(ficha.madre.nivel_educacional)}</td>
            <td>${val(ficha.padre.nivel_educacional)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">DIRECCIÓN</td>
            <td>${val(ficha.madre.direccion)}</td>
            <td>${val(ficha.padre.direccion)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">TELÉFONO</td>
            <td class="mono">${val(ficha.madre.telefono)}</td>
            <td class="mono">${val(ficha.padre.telefono)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">CORREO</td>
            <td>${val(ficha.madre.correo)}</td>
            <td>${val(ficha.padre.correo)}</td>
          </tr>
          <tr>
            <td class="lbl-cell">APODERADO TITULAR</td>
            <td colspan="2">
              <strong>${val(`${apoderadoTitular.nombres ?? ""} ${apoderadoTitular.apellidos ?? ""}`)}</strong>
              (${val(apoderadoTitular.parentesco)}) · RUN: <span class="mono">${val(apoderadoTitular.rut)}</span>
              · Fono: <span class="mono">${val(apoderadoTitular.telefono)}</span>
              ${apoderadoTitular.email ? ` · Email: ${esc(apoderadoTitular.email)}` : ""}
            </td>
          </tr>
          ${
            apoderadoSuplente?.nombres?.trim()
              ? `<tr>
            <td class="lbl-cell">APODERADO SUPLENTE</td>
            <td colspan="2">
              <strong>${esc(apoderadoSuplente.nombres)}</strong>
              ${apoderadoSuplente.rut ? ` · RUN: <span class="mono">${esc(apoderadoSuplente.rut)}</span>` : ""}
              ${apoderadoSuplente.telefono ? ` · Fono: <span class="mono">${esc(apoderadoSuplente.telefono)}</span>` : ""}
            </td>
          </tr>`
              : ""
          }
        </tbody>
      </table>
    </div>

    <!-- 7. AUTORIZACIONES -->
    <div class="section">
      <div class="sec-title">7. AUTORIZACIONES Y DECLARACIÓN INSTITUCIONAL</div>
      <table>
        <tbody>
          <tr>
            <td>ACEPTO Y AUTORIZO QUE SE TOMEN FOTOGRAFÍAS Y VIDEOS CON FINES PEDAGÓGICOS, ARTÍSTICOS Y/O CULTURALES</td>
            <td class="center" style="width:14%;">${ficha.autoriza_fotos_videos ? "☑ SÍ" : "☐ NO"}</td>
          </tr>
          <tr>
            <td>AUTORIZO QUE MI PUPILO/A PARTICIPE EN SALIDAS PEDAGÓGICAS DENTRO DE LA COMUNA, CON FINES PEDAGÓGICOS</td>
            <td class="center">${ficha.autoriza_salidas_pedagogicas ? "☑ SÍ" : "☐ NO"}</td>
          </tr>
          <tr>
            <td>AUTORIZO QUE MI PUPILO/A PARTICIPE DE LOS PROCESOS DE VACUNACIÓN OBLIGATORIOS POR EL CESFAM COMUNAL</td>
            <td class="center">${ficha.autoriza_vacunacion_cesfam ? "☑ SÍ" : "☐ NO"}</td>
          </tr>
          <tr>
            <td>AUTORIZO QUE UN ESPECIALISTA (FONOAUDIÓLOGO, PSICÓLOGO, ED. DIFERENCIAL) APLIQUE ALGUNA EVALUACIÓN NECESARIA</td>
            <td class="center">${ficha.autoriza_evaluacion_especialista ? "☑ SÍ" : "☐ NO"}</td>
          </tr>
          <tr>
            <td>
              ¿EL ESTUDIANTE OPTARÁ A CLASES DE RELIGIÓN?${
                ficha.opta_religion === "si" && ficha.religion_credo.trim()
                  ? ` <strong>(${esc(ficha.religion_credo)})</strong>`
                  : ""
              }${
                ficha.opta_religion === "si" && ficha.religion_declaracion_aceptada
                  ? " · <em>Declaración simple aceptada</em>"
                  : ""
              }
            </td>
            <td class="center">${ficha.opta_religion === "si" ? "☑ SÍ" : ficha.opta_religion === "no" ? "☑ NO" : "☐ SÍ ☐ NO"}</td>
          </tr>
          <tr>
            <td colspan="2" style="text-align:justify; font-size:7.3pt;">
              <strong>${ficha.declara_adhesion_pei_rice_sae ? "☑ " : "☐ "}DECLARO RECIBIR, CONOCER Y ADHERIRME AL PROYECTO EDUCATIVO INSTITUCIONAL (PEI), REGLAMENTO INTERNO DE CONVIVENCIA ESCOLAR (RICE), Y EL PROCESO DE POSTULACIÓN COMO ESTUDIANTE NUEVO AL ESTABLECIMIENTO EDUCACIONAL, COMO ES EL CASO DEL SISTEMA DE ADMISIÓN ESCOLAR (SAE).</strong>
            </td>
          </tr>
          ${
            datos.observaciones?.trim()
              ? `<tr><td colspan="2"><strong>Observaciones:</strong> ${esc(datos.observaciones)}</td></tr>`
              : ""
          }
        </tbody>
      </table>
    </div>

    <div class="firmas">
      <div class="firma-box">
        <p class="firma-name">${val(nombreApoderado, "&nbsp;")}</p>
        <p class="firma-sub mono">${apoderadoTitular.rut ? `RUN: ${esc(apoderadoTitular.rut)}` : "&nbsp;"}</p>
        <p class="firma-sub"><strong>NOMBRE APODERADO</strong></p>
      </div>
      <div class="firma-box">
        <p class="firma-name">&nbsp;</p>
        <p class="firma-sub">&nbsp;</p>
        <p class="firma-sub"><strong>FIRMA APODERADO</strong></p>
      </div>
    </div>

    <div class="footer">
      Documento generado por HorarioES — Fecha de emisión: ${esc(new Date().toLocaleDateString("es-CL"))} ${esc(new Date().toLocaleTimeString("es-CL"))}
    </div>
  </div>

  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  win.document.write(html);
  win.document.close();
  return true;
}

export interface DatosDeclaracionReligionPDF {
  colegioNombre?: string | null;
  anio?: number | string | null;
  comuna?: string | null;
  cursoNombre?: string | null;
  estudianteNombre?: string | null;
  estudianteRut?: string | null;
  apoderadoNombre?: string | null;
  apoderadoRut?: string | null;
  credo?: string | null;
}

/**
 * Genera una Declaración Simple lista para imprimir o guardar como PDF y firmar por el apoderado,
 * autorizando que el estudiante curse clases de Religión (Decreto Supremo N° 924/1983 MINEDUC).
 */
export function exportarDeclaracionReligionPDF(datos: DatosDeclaracionReligionPDF): boolean {
  const win = window.open("", "_blank", "width=860,height=980");
  if (!win) return false;

  const nombreColegio = datos.colegioNombre?.trim() || "ESCUELA ESTACIÓN NUEVO PORVENIR";
  const anio = datos.anio || new Date().getFullYear();
  const comuna = datos.comuna?.trim() || "______________________";
  const apoderadoNombre =
    datos.apoderadoNombre?.trim() || "_____________________________________________";
  const apoderadoRut = datos.apoderadoRut?.trim() || "____________________";
  const estudianteNombre =
    datos.estudianteNombre?.trim() || "_____________________________________________";
  const estudianteRut = datos.estudianteRut?.trim() || "____________________";
  const cursoNombre = datos.cursoNombre?.trim() || "______________";
  const credo = datos.credo?.trim();
  const fechaHoy = new Date().toLocaleDateString("es-CL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const titulo = `Declaración Simple Clases de Religión ${anio}${
    datos.estudianteNombre?.trim() ? ` — ${datos.estudianteNombre.trim()}` : ""
  }`;

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${esc(titulo)}</title>
  <style>
    @page { size: letter portrait; margin: 14mm 16mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      margin: 0;
      padding: 16px;
      font-size: 10.5pt;
      line-height: 1.55;
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 14px;
      padding-bottom: 10px;
      border-bottom: 1px solid #e2e8f0;
    }
    .toolbar button {
      background: #0f4c5c;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .toolbar button.sec {
      background: #f1f5f9;
      color: #0f172a;
      border: 1px solid #cbd5e1;
    }
    /* Ancho útil de hoja Carta (215.9mm - 32mm márgenes = 183.9mm) */
    .doc {
      width: 100%;
      max-width: 183mm;
      margin: 0 auto;
      border: 1.5px solid #cbd5e1;
      border-radius: 10px;
      overflow: hidden;
    }
    .banner {
      background: #0f4c5c;
      color: #fff;
      padding: 18px 24px;
      border-bottom: 4px solid #0f172a;
    }
    .banner .school {
      font-size: 12pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      margin: 0;
    }
    .banner .sub {
      font-size: 9pt;
      color: #e0f2f1;
      margin: 3px 0 0;
    }
    .body {
      padding: 28px 30px 32px;
    }
    .doc-title {
      text-align: center;
      margin: 0 0 6px;
      font-size: 14pt;
      font-weight: 700;
      color: #0f172a;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .doc-ref {
      text-align: center;
      margin: 0 0 22px;
      font-size: 9pt;
      color: #0f4c5c;
      font-weight: 600;
    }
    .meta-bar {
      display: flex;
      justify-content: space-between;
      font-size: 9.5pt;
      color: #475569;
      margin-bottom: 20px;
      padding: 8px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
    }
    .paragraph {
      text-align: justify;
      margin: 0 0 16px;
      font-size: 10.8pt;
    }
    .data-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #0f4c5c;
      border-radius: 6px;
      padding: 12px 16px;
      margin: 18px 0 22px;
      font-size: 9.8pt;
    }
    .data-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 3px 0;
      border-bottom: 1px dashed #e2e8f0;
    }
    .data-row:last-child { border-bottom: none; }
    .data-lbl { font-weight: 700; color: #0f4c5c; }
    .mono { font-family: ui-monospace, Consolas, monospace; }
    .sign-area {
      margin-top: 56px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      text-align: center;
    }
    .sign-line {
      border-top: 1.5px solid #0f4c5c;
      padding-top: 8px;
    }
    .sign-name {
      font-weight: 700;
      font-size: 10pt;
      text-transform: uppercase;
      margin: 0;
    }
    .sign-sub {
      font-size: 8.5pt;
      color: #475569;
      margin: 2px 0 0;
    }
    .footer {
      margin-top: 28px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      text-align: center;
      font-size: 8pt;
      color: #64748b;
    }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
      .doc { border: none; border-radius: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" onclick="window.print()">Imprimir / Guardar PDF (Carta)</button>
    <button type="button" class="sec" onclick="window.close()">Cerrar</button>
  </div>

  <div class="doc">
    <div class="banner">
      <p class="school">${esc(nombreColegio)}</p>
      <p class="sub">Proceso de Matrícula y Registro Escolar · Año Académico ${esc(anio)}</p>
    </div>

    <div class="body">
      <h1 class="doc-title">Declaración Simple — Clases de Religión</h1>
      <p class="doc-ref">Decreto Supremo N° 924 de 1983 · Ministerio de Educación de Chile</p>

      <div class="meta-bar">
        <span><strong>Lugar:</strong> ${esc(comuna)}</span>
        <span><strong>Fecha:</strong> ${esc(fechaHoy)}</span>
      </div>

      <p class="paragraph">
        Yo, <strong>${esc(apoderadoNombre)}</strong>, cédula nacional de identidad (RUN)
        <strong class="mono">${esc(apoderadoRut)}</strong>, en mi calidad de apoderado/a titular
        del/de la estudiante <strong>${esc(estudianteNombre)}</strong>, RUN
        <strong class="mono">${esc(estudianteRut)}</strong>, matriculado/a en el curso
        <strong>${esc(cursoNombre)}</strong> de <strong>${esc(nombreColegio)}</strong>,
        mediante la presente declaración simple manifiesto libre y voluntariamente que
        <strong>AUTORIZO</strong> a mi pupilo/a para participar y cursar las clases de la
        asignatura de <strong>Religión${credo ? ` (${esc(credo)})` : ""}</strong> durante el año
        escolar <strong>${esc(anio)}</strong>.
      </p>

      <div class="data-box">
        <div class="data-row">
          <span class="data-lbl">Estudiante</span>
          <span>${esc(estudianteNombre)}</span>
        </div>
        <div class="data-row">
          <span class="data-lbl">RUN Estudiante</span>
          <span class="mono">${esc(estudianteRut)}</span>
        </div>
        <div class="data-row">
          <span class="data-lbl">Curso / Año Escolar</span>
          <span>${esc(cursoNombre)} · ${esc(anio)}</span>
        </div>
        <div class="data-row">
          <span class="data-lbl">Opción Clases de Religión</span>
          <span><strong>SÍ, AUTORIZO${credo ? ` (${esc(credo)})` : ""}</strong></span>
        </div>
      </div>

      <p class="paragraph">
        Extiendo y firmo la presente declaración simple para ser presentada y archivada junto con la
        ficha de matrícula del establecimiento educacional.
      </p>

      <div class="sign-area">
        <div class="sign-line">
          <p class="sign-name">${esc(apoderadoNombre)}</p>
          <p class="sign-sub mono">RUN: ${esc(apoderadoRut)}</p>
          <p class="sign-sub"><strong>Nombre y RUN del Apoderado/a</strong></p>
        </div>
        <div class="sign-line">
          <p class="sign-name">&nbsp;</p>
          <p class="sign-sub">&nbsp;</p>
          <p class="sign-sub"><strong>Firma del Apoderado/a</strong></p>
        </div>
      </div>

      <div class="footer">
        Documento generado por HorarioES · ${esc(nombreColegio)} · Emisión: ${esc(
    new Date().toLocaleDateString("es-CL")
  )}
      </div>
    </div>
  </div>

  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  win.document.write(html);
  win.document.close();
  return true;
}
