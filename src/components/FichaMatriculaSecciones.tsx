// Componentes reutilizables para todas las secciones de la Ficha Oficial de Matrícula
// (Planilla Excel Admisión 2026), usados tanto en el portal público (/c/$slug/matricula)
// como en el modal de matrícula presencial (/matricula).
import type { ReactNode } from "react";
import { Plus, Trash2, Copy, Check, X, Info, Clock, FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { formatRut, validateRut } from "@/lib/rut";
import { exportarDeclaracionReligionPDF } from "@/lib/ficha-matricula-pdf";
import {
  OPCIONES_MODALIDAD_ALMUERZO,
  OPCIONES_NIVEL_EDUCACIONAL,
  OPCIONES_RETIRO_JORNADA,
  OPCIONES_VIVE_CON,
  type DatosProgenitor,
  type EstadoTramite,
  type FichaMatriculaExtendida,
  type OpcionViveCon,
} from "@/lib/ficha-matricula-datos";

const inputCls =
  "w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary";

interface SelectorSiNoBotonesProps {
  ariaLabel: string;
  /** null = sin responder (ninguna opción marcada) */
  valor: boolean | null;
  onChange: (v: boolean) => void;
  labelSi?: string;
  labelNo?: string;
}

export function SelectorSiNoBotones({
  ariaLabel,
  valor,
  onChange,
  labelSi = "Sí",
  labelNo = "No",
}: SelectorSiNoBotonesProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0 gap-0.5"
    >
      <button
        type="button"
        role="radio"
        aria-checked={valor === true}
        onClick={() => onChange(true)}
        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
          valor
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground hover:bg-surface-2"
        }`}
      >
        {valor && <Check className="w-3 h-3 shrink-0" />}
        {labelSi}
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={valor === false}
        onClick={() => onChange(false)}
        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
          valor === false
            ? "bg-foreground text-background shadow-sm"
            : "text-muted-foreground hover:text-foreground hover:bg-surface-2"
        }`}
      >
        {valor === false && <X className="w-3 h-3 shrink-0" />}
        {labelNo}
      </button>
    </div>
  );
}

interface PreguntaSiNoDetalleProps {
  titulo: string;
  valor: boolean;
  onChangeValor: (v: boolean) => void;
  etiquetaDetalle: string;
  placeholderDetalle: string;
  detalle: string;
  onChangeDetalle: (v: string) => void;
  notaSi?: string;
  notaNo?: string;
  childrenSi?: ReactNode;
}

export function PreguntaSiNoDetalle({
  titulo,
  valor,
  onChangeValor,
  etiquetaDetalle,
  placeholderDetalle,
  detalle,
  onChangeDetalle,
  notaSi,
  notaNo,
  childrenSi,
}: PreguntaSiNoDetalleProps) {
  return (
    <div
      className={`p-3.5 border rounded-xl space-y-2.5 transition-colors ${
        valor
          ? "bg-primary/5 border-primary/30"
          : "bg-surface-2/40 border-border"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{titulo}</span>
        <SelectorSiNoBotones
          ariaLabel={titulo}
          valor={valor}
          onChange={onChangeValor}
        />
      </div>

      {valor ? (
        <div className="space-y-2.5 pt-1 border-t border-primary/15">
          <div>
            <label className="block text-[11px] font-semibold text-foreground mb-1">
              {etiquetaDetalle}
            </label>
            <input
              type="text"
              placeholder={placeholderDetalle}
              value={detalle}
              onChange={(e) => onChangeDetalle(e.target.value)}
              className={inputCls}
            />
          </div>
          {notaSi && (
            <p className="flex items-start gap-1.5 text-[11px] text-primary">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{notaSi}</span>
            </p>
          )}
          {childrenSi}
        </div>
      ) : (
        notaNo && (
          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground/60 shrink-0" />
            <span>{notaNo}</span>
          </p>
        )
      )}
    </div>
  );
}

interface SelectorSiNoTramiteProps {
  titulo: string;
  valor: EstadoTramite;
  onChange: (v: EstadoTramite) => void;
  notaSi?: string;
  notaNo?: string;
  notaEnTramite?: string;
}

export function SelectorSiNoTramite({
  titulo,
  valor,
  onChange,
  notaSi,
  notaNo,
  notaEnTramite,
}: SelectorSiNoTramiteProps) {
  const opciones: Array<{ id: EstadoTramite; label: string }> = [
    { id: "si", label: "Sí" },
    { id: "no", label: "No" },
    { id: "en_tramite", label: "En trámite" },
  ];

  const notaActual =
    valor === "si" ? notaSi : valor === "en_tramite" ? notaEnTramite : notaNo;

  return (
    <div
      className={`p-3.5 border rounded-xl space-y-2 transition-colors ${
        valor === "si"
          ? "bg-primary/5 border-primary/30"
          : valor === "en_tramite"
          ? "bg-warning/5 border-warning/30"
          : "bg-surface-2/40 border-border"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{titulo}</span>
        <div
          role="radiogroup"
          aria-label={titulo}
          className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0 gap-0.5"
        >
          {opciones.map((op) => {
            const activo = valor === op.id;
            const clsActivo =
              op.id === "si"
                ? "bg-primary text-primary-foreground shadow-sm"
                : op.id === "en_tramite"
                ? "bg-warning text-warning-foreground shadow-sm"
                : "bg-foreground text-background shadow-sm";
            return (
              <button
                key={op.id}
                type="button"
                role="radio"
                aria-checked={activo}
                onClick={() => onChange(op.id)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  activo
                    ? clsActivo
                    : "text-muted-foreground hover:text-foreground hover:bg-surface-2"
                }`}
              >
                {activo && op.id === "si" && <Check className="w-3 h-3 shrink-0" />}
                {activo && op.id === "no" && <X className="w-3 h-3 shrink-0" />}
                {activo && op.id === "en_tramite" && <Clock className="w-3 h-3 shrink-0" />}
                {op.label}
              </button>
            );
          })}
        </div>
      </div>

      {notaActual && (
        <p
          className={`text-[11px] flex items-start gap-1.5 ${
            valor === "si"
              ? "text-primary"
              : valor === "en_tramite"
              ? "text-warning"
              : "text-muted-foreground"
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{notaActual}</span>
        </p>
      )}
    </div>
  );
}

interface SeccionSaludDetalladaProps {
  ficha: FichaMatriculaExtendida;
  onChange: (next: FichaMatriculaExtendida) => void;
}

export function SeccionSaludDetallada({ ficha, onChange }: SeccionSaludDetalladaProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1.5">
            Edad del estudiante
          </label>
          <input
            type="text"
            placeholder="Se calcula desde la fecha de nacimiento (ej. 10 años)"
            value={ficha.estudiante_edad}
            onChange={(e) => onChange({ ...ficha, estudiante_edad: e.target.value })}
            className={inputCls}
          />
        </div>
      </div>

      <PreguntaSiNoDetalle
        titulo="Alergias"
        valor={ficha.tiene_alergias}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            tiene_alergias: v,
            detalle_alergias: v ? ficha.detalle_alergias : "",
          })
        }
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Ej. Alergia a la penicilina, maní, polvo..."
        detalle={ficha.detalle_alergias}
        onChangeDetalle={(v) => onChange({ ...ficha, detalle_alergias: v })}
        notaSi="Indica el tipo de alergia y medidas de resguardo; entrega certificado médico en Secretaría si requiere protocolo especial."
        notaNo="Registrado: el estudiante no presenta alergias declaradas."
      />

      <PreguntaSiNoDetalle
        titulo="Toma algún medicamento"
        valor={ficha.toma_medicamento}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            toma_medicamento: v,
            detalle_medicamento: v ? ficha.detalle_medicamento : "",
          })
        }
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Ej. Inhalador salbutamol SOS, levotiroxina..."
        detalle={ficha.detalle_medicamento}
        onChangeDetalle={(v) => onChange({ ...ficha, detalle_medicamento: v })}
        notaSi="Especifica medicamento y dosis. Si requiere administración durante la jornada escolar, presentar receta médica vigente."
        notaNo="Registrado: el estudiante no toma medicamentos de forma habitual."
      />

      <PreguntaSiNoDetalle
        titulo="Enfermedad crónica"
        valor={ficha.tiene_enfermedad_cronica}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            tiene_enfermedad_cronica: v,
            detalle_enfermedad_cronica: v ? ficha.detalle_enfermedad_cronica : "",
          })
        }
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Ej. Asma, diabetes, epilepsia..."
        detalle={ficha.detalle_enfermedad_cronica}
        onChangeDetalle={(v) => onChange({ ...ficha, detalle_enfermedad_cronica: v })}
        notaSi="Recuerda adjuntar o presentar en Secretaría el informe médico con las indicaciones de cuidado."
        notaNo="Registrado: sin enfermedades crónicas declaradas."
      />

      <PreguntaSiNoDetalle
        titulo="Diagnóstico médico"
        valor={ficha.tiene_diagnostico_medico}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            tiene_diagnostico_medico: v,
            detalle_diagnostico_medico: v ? ficha.detalle_diagnostico_medico : "",
          })
        }
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Indicar diagnóstico médico emitido por especialista..."
        detalle={ficha.detalle_diagnostico_medico}
        onChangeDetalle={(v) => onChange({ ...ficha, detalle_diagnostico_medico: v })}
        notaSi="Puedes adjuntar el informe del especialista en la sección de documentos o entregarlo en Secretaría."
        notaNo="Registrado: sin diagnóstico médico específico informado."
      />

      <PreguntaSiNoDetalle
        titulo="Impedimento para realizar Educación Física"
        valor={ficha.impedimento_ed_fisica}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            impedimento_ed_fisica: v,
            motivo_impedimento_ed_fisica: v ? ficha.motivo_impedimento_ed_fisica : "",
          })
        }
        etiquetaDetalle="Motivo"
        placeholderDetalle="Indicar motivo o indicación médica..."
        detalle={ficha.motivo_impedimento_ed_fisica}
        onChangeDetalle={(v) => onChange({ ...ficha, motivo_impedimento_ed_fisica: v })}
        notaSi="Para eximición o adecuación de Educación Física deberá presentarse certificado médico actualizado."
        notaNo="Registrado: el estudiante está apto para realizar Educación Física."
      />
    </div>
  );
}

interface SeccionAcademicaProps {
  colegioProcedencia: string;
  onChangeColegioProcedencia: (v: string) => void;
  repiteGrado: boolean;
  onChangeRepiteGrado: (v: boolean) => void;
  esPie: boolean;
  onChangeEsPie: (v: boolean) => void;
  diagnosticoPie: string;
  onChangeDiagnosticoPie: (v: string) => void;
  ficha: FichaMatriculaExtendida;
  onChangeFicha: (next: FichaMatriculaExtendida) => void;
}

export function SeccionAcademica({
  colegioProcedencia,
  onChangeColegioProcedencia,
  repiteGrado,
  onChangeRepiteGrado,
  esPie,
  onChangeEsPie,
  diagnosticoPie,
  onChangeDiagnosticoPie,
  ficha,
  onChangeFicha,
}: SeccionAcademicaProps) {
  return (
    <div className="space-y-3.5">
      {/* Estudiante nuevo/a con proceso adjunto */}
      <div
        className={`p-3.5 border rounded-xl space-y-3 transition-colors ${
          ficha.es_estudiante_nuevo
            ? "bg-primary/5 border-primary/30"
            : "bg-surface-2/40 border-border"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Estudiante nuevo/a</span>
          <SelectorSiNoBotones
            ariaLabel="Estudiante nuevo/a"
            valor={ficha.es_estudiante_nuevo}
            onChange={(v) =>
              onChangeFicha({
                ...ficha,
                es_estudiante_nuevo: v,
                anio_ingreso: v
                  ? ficha.anio_ingreso || String(new Date().getFullYear())
                  : ficha.anio_ingreso,
              })
            }
          />
        </div>

        <p
          className={`text-[11px] flex items-start gap-1.5 ${
            ficha.es_estudiante_nuevo ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            {ficha.es_estudiante_nuevo
              ? "Ingreso nuevo / proceso SAE: registra el establecimiento de procedencia y adjunta el certificado anual de notas o estudios."
              : "Estudiante de continuidad en el establecimiento: indica el año en que ingresó originalmente (no requiere certificado de traslado)."}
          </span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border/60">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-foreground mb-1">
              {ficha.es_estudiante_nuevo
                ? "Establecimiento de procedencia *"
                : "Establecimiento de procedencia (Opcional — Continuidad)"}
            </label>
            <input
              type="text"
              placeholder={
                ficha.es_estudiante_nuevo
                  ? "Ej. Escuela / Colegio del cual proviene el estudiante"
                  : "Ej. Continuidad en el establecimiento (dejar vacío si siempre ha asistido aquí)"
              }
              value={colegioProcedencia}
              onChange={(e) => onChangeColegioProcedencia(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-foreground mb-1">
              Año de ingreso al establecimiento
            </label>
            <input
              type="text"
              placeholder={ficha.es_estudiante_nuevo ? "Ej. 2026" : "Ej. 2023"}
              value={ficha.anio_ingreso}
              onChange={(e) => onChangeFicha({ ...ficha, anio_ingreso: e.target.value })}
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>
      </div>

      <PreguntaSiNoDetalle
        titulo="¿Has repetido de curso?"
        valor={repiteGrado}
        onChangeValor={(v) => {
          onChangeRepiteGrado(v);
          if (!v && ficha.curso_repetido) {
            onChangeFicha({ ...ficha, curso_repetido: "" });
          }
        }}
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Ej. 3° Básico"
        detalle={ficha.curso_repetido}
        onChangeDetalle={(v) => onChangeFicha({ ...ficha, curso_repetido: v })}
        notaSi="Indica el curso o nivel repetido para el historial académico de UTP."
        notaNo="Registrado: el estudiante no ha repetido de curso."
      />

      <PreguntaSiNoDetalle
        titulo="¿Requiere apoyo PIE? (Programa de Integración Escolar)"
        valor={esPie}
        onChangeValor={(v) => {
          onChangeEsPie(v);
          if (!v && ficha.entrega_carpeta_pie) {
            onChangeFicha({ ...ficha, entrega_carpeta_pie: false });
          }
        }}
        etiquetaDetalle="Diagnóstico"
        placeholderDetalle="Ej. TEA, TDAH, TEL, Dificultad Específica de Aprendizaje..."
        detalle={diagnosticoPie}
        onChangeDetalle={onChangeDiagnosticoPie}
        notaSi="Se registrará el antecedente para Coordinación PIE. Confirma abajo si entrega la carpeta PIE o adjunta el informe."
        notaNo="Registrado: el estudiante no requiere apoyo del Programa de Integración Escolar (PIE)."
      />

      {/* Entrega Carpeta PIE (siempre visible, igual que la fila 42 del Excel, con proceso adjunto) */}
      <div
        className={`p-3.5 border rounded-xl space-y-2 transition-colors ${
          ficha.entrega_carpeta_pie
            ? "bg-primary/5 border-primary/30"
            : "bg-surface-2/40 border-border"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Entrega carpeta PIE</span>
          <SelectorSiNoBotones
            ariaLabel="Entrega carpeta PIE"
            valor={ficha.entrega_carpeta_pie}
            onChange={(v) => {
              onChangeFicha({ ...ficha, entrega_carpeta_pie: v });
              if (v && !esPie) {
                onChangeEsPie(true);
              }
            }}
          />
        </div>
        <p
          className={`text-[11px] flex items-start gap-1.5 ${
            ficha.entrega_carpeta_pie
              ? "text-primary"
              : esPie
              ? "text-warning"
              : "text-muted-foreground"
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            {ficha.entrega_carpeta_pie
              ? "Carpeta PIE registrada como entregada para evaluación/seguimiento del equipo PIE."
              : esPie
              ? "Pendiente: recuerda entregar la carpeta PIE en Secretaría o Coordinación PIE."
              : "Sin entrega de carpeta PIE."}
          </span>
        </p>
      </div>

      <SelectorSiNoTramite
        titulo="Tiene credencial de discapacidad"
        valor={ficha.credencial_discapacidad}
        onChange={(v) => onChangeFicha({ ...ficha, credencial_discapacidad: v })}
        notaSi="Cuenta con credencial de discapacidad vigente (presentar copia en Secretaría o Coordinación PIE)."
        notaEnTramite="Credencial en trámite: actualizar en Secretaría cuando reciba la resolución COMPIN."
        notaNo="Registrado: no cuenta con credencial de discapacidad."
      />
    </div>
  );
}

interface SeccionSocioeconomicaProps {
  ficha: FichaMatriculaExtendida;
  onChange: (next: FichaMatriculaExtendida) => void;
  prioritario: boolean;
  onChangePrioritario: (v: boolean) => void;
}

export function SeccionSocioeconomica({
  ficha,
  onChange,
  prioritario,
  onChangePrioritario,
}: SeccionSocioeconomicaProps) {
  const toggleViveCon = (op: OpcionViveCon) => {
    const existe = ficha.vive_con_opciones.includes(op);
    const nextOps = existe
      ? ficha.vive_con_opciones.filter((x) => x !== op)
      : [...ficha.vive_con_opciones, op];
    onChange({ ...ficha, vive_con_opciones: nextOps });
  };

  return (
    <div className="space-y-3.5">
      <PreguntaSiNoDetalle
        titulo="¿Requiere movilización rural por subvención del Estado?"
        valor={ficha.requiere_movilizacion_rural}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            requiere_movilizacion_rural: v,
            sector_movilizacion_rural: v ? ficha.sector_movilizacion_rural : "",
          })
        }
        etiquetaDetalle="Sector"
        placeholderDetalle="Ej. Ruta Interlagos km 8, Sector El Bosque..."
        detalle={ficha.sector_movilizacion_rural}
        onChangeDetalle={(v) => onChange({ ...ficha, sector_movilizacion_rural: v })}
        notaSi="Indica el sector o paradero para incorporar al estudiante en la nómina de transporte escolar rural."
        notaNo="Registrado: no requiere movilización rural por subvención del Estado."
      />

      <PreguntaSiNoDetalle
        titulo="¿Se reconoce con ascendencia indígena?"
        valor={ficha.ascendencia_indigena}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            ascendencia_indigena: v,
            pueblo_indigena: v ? ficha.pueblo_indigena : "",
            certificado_calidad_indigena: v ? ficha.certificado_calidad_indigena : "no",
          })
        }
        etiquetaDetalle="¿Cuál pueblo originario?"
        placeholderDetalle="Ej. Mapuche, Huilliche, Aymara, Diaguita..."
        detalle={ficha.pueblo_indigena}
        onChangeDetalle={(v) => onChange({ ...ficha, pueblo_indigena: v })}
        notaSi="Especifica el pueblo originario e indica abajo el estado del certificado de calidad indígena."
        notaNo="Registrado: no declara ascendencia indígena."
      />

      <SelectorSiNoTramite
        titulo="¿Tiene certificado de calidad indígena?"
        valor={ficha.certificado_calidad_indigena}
        onChange={(v) =>
          onChange({
            ...ficha,
            certificado_calidad_indigena: v,
            ascendencia_indigena: v !== "no" ? true : ficha.ascendencia_indigena,
          })
        }
        notaSi="Cuenta con certificado CONADI vigente (presentar copia en Secretaría si se solicita para beneficios)."
        notaEnTramite="Certificado de calidad indígena en trámite ante CONADI."
        notaNo="Registrado: sin certificado de calidad indígena."
      />

      <PreguntaSiNoDetalle
        titulo="¿Existe un proceso judicial vigente vinculado directamente al estudiante?"
        valor={ficha.proceso_judicial_vigente}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            proceso_judicial_vigente: v,
            detalle_proceso_judicial: v ? ficha.detalle_proceso_judicial : "",
          })
        }
        etiquetaDetalle="Detalle / Medida vigente (confidencial para Dirección)"
        placeholderDetalle="Ej. Medida de protección, cuidado personal, restricción de retiro..."
        detalle={ficha.detalle_proceso_judicial}
        onChangeDetalle={(v) => onChange({ ...ficha, detalle_proceso_judicial: v })}
        notaSi="Registro confidencial: recuerda entregar copia de la resolución judicial vigente directamente en Dirección."
        notaNo="Registrado: no existen procesos o medidas judiciales vigentes vinculados al estudiante."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-foreground">
            Al término de jornada escolar, el estudiante se retirará del establecimiento:
          </label>
          <select
            value={
              OPCIONES_RETIRO_JORNADA.includes(
                ficha.modalidad_retiro_jornada as (typeof OPCIONES_RETIRO_JORNADA)[number]
              )
                ? ficha.modalidad_retiro_jornada
                : ficha.modalidad_retiro_jornada
                ? "Otro"
                : ""
            }
            onChange={(e) => onChange({ ...ficha, modalidad_retiro_jornada: e.target.value })}
            className={inputCls}
          >
            <option value="">Selecciona una modalidad…</option>
            {OPCIONES_RETIRO_JORNADA.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
          {(ficha.modalidad_retiro_jornada === "Otro" ||
            (ficha.modalidad_retiro_jornada !== "" &&
              !OPCIONES_RETIRO_JORNADA.includes(
                ficha.modalidad_retiro_jornada as (typeof OPCIONES_RETIRO_JORNADA)[number]
              ))) && (
            <input
              type="text"
              placeholder="Especificar cómo se retira al término de jornada…"
              value={ficha.modalidad_retiro_jornada === "Otro" ? "" : ficha.modalidad_retiro_jornada}
              onChange={(e) =>
                onChange({ ...ficha, modalidad_retiro_jornada: e.target.value || "Otro" })
              }
              className={inputCls}
            />
          )}
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-foreground">
            ¿Qué modalidad de almuerzo tendrá el estudiante?
          </label>
          <select
            value={
              OPCIONES_MODALIDAD_ALMUERZO.includes(
                ficha.modalidad_almuerzo as (typeof OPCIONES_MODALIDAD_ALMUERZO)[number]
              )
                ? ficha.modalidad_almuerzo
                : ficha.modalidad_almuerzo
                ? "Otro"
                : ""
            }
            onChange={(e) => onChange({ ...ficha, modalidad_almuerzo: e.target.value })}
            className={inputCls}
          >
            <option value="">Selecciona modalidad de almuerzo…</option>
            {OPCIONES_MODALIDAD_ALMUERZO.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
          {(ficha.modalidad_almuerzo === "Otro" ||
            (ficha.modalidad_almuerzo !== "" &&
              !OPCIONES_MODALIDAD_ALMUERZO.includes(
                ficha.modalidad_almuerzo as (typeof OPCIONES_MODALIDAD_ALMUERZO)[number]
              ))) && (
            <input
              type="text"
              placeholder="Especificar modalidad de almuerzo…"
              value={ficha.modalidad_almuerzo === "Otro" ? "" : ficha.modalidad_almuerzo}
              onChange={(e) => onChange({ ...ficha, modalidad_almuerzo: e.target.value || "Otro" })}
              className={inputCls}
            />
          )}
        </div>
      </div>

      {/* Con quién vive el estudiante en casa (Casillas del Excel) */}
      <div className="p-3.5 bg-surface-2/40 border border-border rounded-xl space-y-2.5">
        <span className="text-xs font-semibold text-foreground block">
          ¿Con quién vive el estudiante en casa? (Puedes marcar más de una opción)
        </span>
        <div className="flex flex-wrap gap-2">
          {OPCIONES_VIVE_CON.map((op) => {
            const activo = ficha.vive_con_opciones.includes(op);
            return (
              <label
                key={op}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  activo
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-surface border-border text-foreground hover:bg-surface-2"
                }`}
              >
                <input
                  type="checkbox"
                  checked={activo}
                  onChange={() => toggleViveCon(op)}
                  className="rounded border-border text-primary focus:ring-primary w-3.5 h-3.5"
                />
                {op}
              </label>
            );
          })}
        </div>
        {ficha.vive_con_opciones.includes("OTRO") && (
          <input
            type="text"
            placeholder="Especificar con quién vive (ej. Hermano mayor, tutor legal…)"
            value={ficha.vive_con_otro}
            onChange={(e) => onChange({ ...ficha, vive_con_otro: e.target.value })}
            className={inputCls}
          />
        )}
      </div>

      {/* Estudiante Prioritario / Preferente (Ley SEP) como selector Sí / No */}
      <div
        className={`p-3.5 border rounded-xl space-y-2 transition-colors ${
          prioritario ? "bg-primary/5 border-primary/30" : "bg-surface-2/40 border-border"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">
            Estudiante Prioritario / Preferente (Ley SEP)
          </span>
          <SelectorSiNoBotones
            ariaLabel="Estudiante Prioritario / Preferente (Ley SEP)"
            valor={prioritario}
            onChange={onChangePrioritario}
          />
        </div>
        <p
          className={`text-[11px] flex items-start gap-1.5 ${
            prioritario ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            {prioritario
              ? "Registrado como beneficiario Ley SEP (presentar certificado de alumno prioritario/preferente MINEDUC si se solicita)."
              : "Registrado sin categoría prioritario/preferente SEP declarada."}
          </span>
        </p>
      </div>
    </div>
  );
}

interface SeccionPersonasAutorizadasProps {
  ficha: FichaMatriculaExtendida;
  onChange: (next: FichaMatriculaExtendida) => void;
}

export function SeccionPersonasAutorizadas({
  ficha,
  onChange,
}: SeccionPersonasAutorizadasProps) {
  const filas =
    ficha.personas_autorizadas_retiro.length > 0
      ? ficha.personas_autorizadas_retiro
      : [
          { nombre: "", telefono: "" },
          { nombre: "", telefono: "" },
          { nombre: "", telefono: "" },
        ];

  const updateFila = (idx: number, campo: "nombre" | "telefono", val: string) => {
    const next = filas.map((f, i) => (i === idx ? { ...f, [campo]: val } : f));
    onChange({ ...ficha, personas_autorizadas_retiro: next });
  };

  const addFila = () => {
    if (filas.length >= 6) return;
    onChange({
      ...ficha,
      personas_autorizadas_retiro: [...filas, { nombre: "", telefono: "" }],
    });
  };

  const removeFila = (idx: number) => {
    if (filas.length <= 1) return;
    onChange({
      ...ficha,
      personas_autorizadas_retiro: filas.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
            Personas Autorizadas para Retirar al Estudiante
          </h4>
          <p className="text-[11px] text-muted-foreground">
            Indica nombre completo y teléfono de las personas habilitadas para retirar al alumno.
          </p>
        </div>
        {filas.length < 6 && (
          <button
            type="button"
            onClick={addFila}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface-2 hover:bg-surface-3 text-[11px] font-semibold text-foreground shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Agregar persona
          </button>
        )}
      </div>

      <div className="space-y-2">
        {filas.map((fila, idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 sm:grid-cols-[1fr_200px_auto] gap-2 items-center"
          >
            <input
              type="text"
              placeholder={`Nombre completo persona autorizada #${idx + 1}`}
              value={fila.nombre}
              onChange={(e) => updateFila(idx, "nombre", e.target.value)}
              className={inputCls}
            />
            <input
              type="tel"
              placeholder="Teléfono (+56 9…)"
              value={fila.telefono}
              onChange={(e) => updateFila(idx, "telefono", e.target.value)}
              className={`${inputCls} font-mono`}
            />
            {filas.length > 1 && (
              <button
                type="button"
                onClick={() => removeFila(idx)}
                title="Quitar fila"
                className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

interface BloqueProgenitorProps {
  titulo: string;
  datos: DatosProgenitor;
  onChange: (next: DatosProgenitor) => void;
  onCopiarATitular?: () => void;
}

export function BloqueProgenitor({
  titulo,
  datos,
  onChange,
  onCopiarATitular,
}: BloqueProgenitorProps) {
  return (
    <div className="p-4 bg-surface-2/30 border border-border rounded-xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-primary">{titulo}</h4>
        {onCopiarATitular && (
          <button
            type="button"
            onClick={onCopiarATitular}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
          >
            <Copy className="w-3 h-3" /> Usar como Apoderado Titular
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="sm:col-span-2">
          <label className="block font-semibold text-foreground mb-1">Nombre completo</label>
          <input
            type="text"
            placeholder="Nombres y apellidos"
            value={datos.nombre_completo}
            onChange={(e) => onChange({ ...datos, nombre_completo: e.target.value })}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1 flex items-center justify-between">
            <span>RUT</span>
            {datos.rut && validateRut(datos.rut) && (
              <span className="text-[10px] text-success font-bold">Válido ✓</span>
            )}
          </label>
          <input
            type="text"
            placeholder="Ej. 14.567.890-K"
            value={datos.rut}
            onChange={(e) => onChange({ ...datos, rut: e.target.value })}
            onBlur={() => {
              if (datos.rut.trim()) {
                onChange({ ...datos, rut: formatRut(datos.rut) });
              }
            }}
            className={`${inputCls} font-mono`}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1">Fecha de nacimiento</label>
          <input
            type="date"
            value={datos.fecha_nacimiento}
            onChange={(e) => onChange({ ...datos, fecha_nacimiento: e.target.value })}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1">Profesión u oficio</label>
          <input
            type="text"
            placeholder="Ej. Agricultor, Dueña de casa, Técnico…"
            value={datos.profesion_oficio}
            onChange={(e) => onChange({ ...datos, profesion_oficio: e.target.value })}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1">Nivel educacional</label>
          <select
            value={datos.nivel_educacional}
            onChange={(e) => onChange({ ...datos, nivel_educacional: e.target.value })}
            className={inputCls}
          >
            <option value="">Selecciona nivel…</option>
            {OPCIONES_NIVEL_EDUCACIONAL.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block font-semibold text-foreground mb-1">Dirección</label>
          <input
            type="text"
            placeholder="Domicilio particular"
            value={datos.direccion}
            onChange={(e) => onChange({ ...datos, direccion: e.target.value })}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1">Teléfono</label>
          <input
            type="tel"
            placeholder="Ej. +56 9 8765 4321"
            value={datos.telefono}
            onChange={(e) => onChange({ ...datos, telefono: e.target.value })}
            className={`${inputCls} font-mono`}
          />
        </div>

        <div>
          <label className="block font-semibold text-foreground mb-1">Correo electrónico</label>
          <input
            type="email"
            placeholder="correo@ejemplo.cl"
            value={datos.correo}
            onChange={(e) => onChange({ ...datos, correo: e.target.value })}
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}

export interface ContextoDeclaracionReligion {
  anio?: number | string | null;
  comuna?: string | null;
  cursoNombre?: string | null;
  estudianteNombre?: string | null;
  estudianteRut?: string | null;
  apoderadoNombre?: string | null;
  apoderadoRut?: string | null;
}

interface SeccionAutorizacionesProps {
  ficha: FichaMatriculaExtendida;
  onChange: (next: FichaMatriculaExtendida) => void;
  nombreColegio?: string;
  contextoDeclaracion?: ContextoDeclaracionReligion;
}

export function SeccionAutorizaciones({
  ficha,
  onChange,
  nombreColegio,
  contextoDeclaracion,
}: SeccionAutorizacionesProps) {
  const items: Array<{
    key:
      | "autoriza_fotos_videos"
      | "autoriza_salidas_pedagogicas"
      | "autoriza_vacunacion_cesfam"
      | "autoriza_evaluacion_especialista";
    texto: string;
    notaSi: string;
    notaNo: string;
  }> = [
    {
      key: "autoriza_fotos_videos",
      texto:
        "Acepto y autorizo que se tomen fotografías y videos con fines pedagógicos, artísticos y/o culturales.",
      notaSi:
        "Autorizado: se permite registro fotográfico y audiovisual con fines institucionales y pedagógicos.",
      notaNo:
        "No autorizado: el establecimiento resguardará que no se publique la imagen del estudiante.",
    },
    {
      key: "autoriza_salidas_pedagogicas",
      texto:
        "Autorizo que mi pupilo/a participe en salidas pedagógicas dentro de la comuna, con fines pedagógicos.",
      notaSi:
        "Autorizado: el estudiante podrá participar en salidas pedagógicas dentro de la comuna.",
      notaNo:
        "No autorizado: requerirá autorización expresa previa por cada salida o permanecerá en el establecimiento.",
    },
    {
      key: "autoriza_vacunacion_cesfam",
      texto:
        "Autorizo que mi pupilo/a participe en los procesos de vacunación obligatorios realizados por el CESFAM comunal.",
      notaSi:
        "Autorizado: el estudiante participará en los operativos de vacunación escolar del CESFAM.",
      notaNo:
        "No autorizado: el apoderado deberá informar el rechazo formal según protocolo del CESFAM.",
    },
    {
      key: "autoriza_evaluacion_especialista",
      texto:
        "Autorizo que un especialista (fonoaudiólogo/a, psicólogo/a, educador/a diferencial) aplique alguna evaluación necesaria.",
      notaSi:
        "Autorizado: especialistas del establecimiento podrán aplicar evaluaciones de apoyo cuando se requiera.",
      notaNo:
        "No autorizado: toda evaluación especializada requerirá consentimiento escrito previo del apoderado.",
    },
  ];

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
        Autorizaciones del Apoderado
      </h4>

      <div className="space-y-2.5">
        {items.map((item) => {
          const autorizado = ficha[item.key];
          return (
            <div
              key={item.key}
              className={`p-3.5 border rounded-xl space-y-2 transition-colors ${
                autorizado
                  ? "bg-primary/5 border-primary/30"
                  : "bg-surface-2/40 border-border"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <span className="text-xs font-medium text-foreground leading-relaxed">
                  {item.texto}
                </span>
                <SelectorSiNoBotones
                  ariaLabel={item.texto}
                  valor={autorizado}
                  onChange={(v) => onChange({ ...ficha, [item.key]: v })}
                  labelSi="Sí, autorizo"
                  labelNo="No autorizo"
                />
              </div>
              <p
                className={`text-[11px] flex items-start gap-1.5 ${
                  autorizado ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{autorizado ? item.notaSi : item.notaNo}</span>
              </p>
            </div>
          );
        })}
      </div>

      {/* Clases de religión (Sí/No + documento de Declaración Simple firmable solo si elige Sí) */}
      <div
        className={`p-3.5 border rounded-xl space-y-3 transition-colors ${
          ficha.opta_religion === ""
            ? "bg-warning/5 border-warning/40"
            : ficha.opta_religion === "si"
              ? "bg-primary/5 border-primary/30"
              : "bg-surface-2/40 border-border"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-foreground leading-relaxed block">
              ¿El estudiante optará a clases de religión? *
            </span>
            <span className="text-[11px] text-muted-foreground block mt-0.5">
              Si seleccionas «Sí», se habilita la Declaración Simple imprimible para firma del apoderado. Si no deseas clases de religión, solo marca «No».
            </span>
          </div>
          <SelectorSiNoBotones
            ariaLabel="¿El estudiante optará a clases de religión?"
            valor={ficha.opta_religion === "" ? null : ficha.opta_religion === "si"}
            onChange={(v) =>
              onChange({
                ...ficha,
                opta_religion: v ? "si" : "no",
                religion_credo: v ? ficha.religion_credo : "",
                religion_declaracion_aceptada: v ? ficha.religion_declaracion_aceptada : false,
              })
            }
          />
        </div>

        {ficha.opta_religion === "si" ? (
          <div className="space-y-3 pt-2.5 border-t border-primary/20">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">
                  Credo / Religión (Opcional)
                </label>
                <select
                  value={
                    ["", "Católica", "Evangélica"].includes(ficha.religion_credo)
                      ? ficha.religion_credo
                      : "Otra"
                  }
                  onChange={(e) =>
                    onChange({
                      ...ficha,
                      religion_credo: e.target.value === "Otra" ? "Otra" : e.target.value,
                    })
                  }
                  className={inputCls}
                >
                  <option value="">Sin especificar / General</option>
                  <option value="Católica">Católica</option>
                  <option value="Evangélica">Evangélica</option>
                  <option value="Otra">Otra (especificar)</option>
                </select>
              </div>
              {ficha.religion_credo !== "" &&
                !["Católica", "Evangélica"].includes(ficha.religion_credo) && (
                  <div>
                    <label className="block text-[11px] font-semibold text-foreground mb-1">
                      Especificar credo
                    </label>
                    <input
                      type="text"
                      placeholder="Indicar credo o confesión…"
                      value={ficha.religion_credo === "Otra" ? "" : ficha.religion_credo}
                      onChange={(e) =>
                        onChange({ ...ficha, religion_credo: e.target.value || "Otra" })
                      }
                      className={inputCls}
                    />
                  </div>
                )}
            </div>

            {/* Recuadro de Declaración Simple + botón para generar el documento firmable */}
            <div className="p-3.5 rounded-xl bg-surface border border-primary/25 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  Declaración Simple — Autorización Clases de Religión
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const apoderadoNom =
                      ficha.nombre_apoderado_firma.trim() ||
                      contextoDeclaracion?.apoderadoNombre?.trim() ||
                      "";
                    const ok = exportarDeclaracionReligionPDF({
                      colegioNombre: nombreColegio,
                      anio: contextoDeclaracion?.anio,
                      comuna: contextoDeclaracion?.comuna,
                      cursoNombre: contextoDeclaracion?.cursoNombre,
                      estudianteNombre: contextoDeclaracion?.estudianteNombre,
                      estudianteRut: contextoDeclaracion?.estudianteRut,
                      apoderadoNombre: apoderadoNom,
                      apoderadoRut: contextoDeclaracion?.apoderadoRut,
                      credo:
                        ficha.religion_credo && ficha.religion_credo !== "Otra"
                          ? ficha.religion_credo
                          : "",
                    });
                    if (!ok) {
                      toast.error(
                        "Habilita las ventanas emergentes en tu navegador para descargar/imprimir la declaración simple."
                      );
                    } else {
                      toast.success("Declaración Simple de Religión generada para firma");
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-[11px] font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Descargar / Imprimir Declaración (PDF)
                </button>
              </div>

              <p className="text-[11px] text-foreground leading-relaxed bg-surface-2/60 p-2.5 rounded-lg border border-border">
                Yo,{" "}
                <strong>
                  {ficha.nombre_apoderado_firma.trim() ||
                    contextoDeclaracion?.apoderadoNombre?.trim() ||
                    "el/la apoderado/a titular"}
                </strong>
                , autorizo libre y voluntariamente que mi pupilo/a{" "}
                <strong>
                  {contextoDeclaracion?.estudianteNombre?.trim() || "el/la estudiante"}
                </strong>{" "}
                curse las clases de <strong>Religión</strong>
                {ficha.religion_credo && ficha.religion_credo !== "Otra"
                  ? ` (${ficha.religion_credo})`
                  : ""}{" "}
                durante el año escolar {contextoDeclaracion?.anio || new Date().getFullYear()}{" "}
                (Decreto Supremo N° 924/1983, MINEDUC).
              </p>

              <label className="flex items-start gap-2.5 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={ficha.religion_declaracion_aceptada}
                  onChange={(e) =>
                    onChange({ ...ficha, religion_declaracion_aceptada: e.target.checked })
                  }
                  className="rounded border-primary text-primary focus:ring-primary w-4 h-4 mt-0.5 shrink-0"
                />
                <span className="text-[11px] font-medium text-foreground leading-snug">
                  Confirmo esta declaración simple de autorización para clases de Religión (puedes descargar e imprimir el documento arriba para firmarlo y entregarlo en Secretaría).
                </span>
              </label>
            </div>
          </div>
        ) : (
          <p
            className={`text-[11px] flex items-start gap-1.5 ${
              ficha.opta_religion === "" ? "text-warning" : "text-muted-foreground"
            }`}
          >
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {ficha.opta_religion === "no"
                ? "Registrado: el estudiante no optará a clases de religión (no requiere declaración adjunta)."
                : "Pendiente: selecciona Sí o No."}
            </span>
          </p>
        )}
      </div>

      {/* Declaración PEI / RICE / SAE */}
      <div className="p-4 bg-primary/5 border border-primary/25 rounded-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <span className="text-xs text-foreground leading-relaxed font-medium">
            Declaro recibir, conocer y adherirme al Proyecto Educativo Institucional (PEI),
            Reglamento Interno de Convivencia Escolar (RICE), y el proceso de postulación como
            estudiante nuevo al establecimiento educacional
            {nombreColegio ? ` (${nombreColegio})` : ""}, como es el caso del Sistema de Admisión
            Escolar (SAE). *
          </span>
          <SelectorSiNoBotones
            ariaLabel="Declaración de adhesión al PEI, RICE y SAE"
            valor={ficha.declara_adhesion_pei_rice_sae}
            onChange={(v) => onChange({ ...ficha, declara_adhesion_pei_rice_sae: v })}
            labelSi="Sí, declaro"
            labelNo="No"
          />
        </div>
        <p
          className={`text-[11px] flex items-start gap-1.5 ${
            ficha.declara_adhesion_pei_rice_sae ? "text-primary" : "text-warning"
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            {ficha.declara_adhesion_pei_rice_sae
              ? "Declaración aceptada: adhesión registrada al PEI, RICE y normativa SAE."
              : "Pendiente: debes seleccionar «Sí, declaro» para formalizar la matrícula."}
          </span>
        </p>

        <div>
          <label className="block text-[11px] font-semibold text-foreground mb-1">
            Nombre completo del Apoderado que suscribe (para firma de ficha)
          </label>
          <input
            type="text"
            placeholder="Nombre y apellidos del apoderado titular"
            value={ficha.nombre_apoderado_firma}
            onChange={(e) => onChange({ ...ficha, nombre_apoderado_firma: e.target.value })}
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}
