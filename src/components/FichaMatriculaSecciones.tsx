// Componentes reutilizables para todas las secciones de la Ficha Oficial de Matrícula
// (Planilla Excel Admisión 2026), usados tanto en el portal público (/c/$slug/matricula)
// como en el modal de matrícula presencial (/matricula).
import { Plus, Trash2, Copy } from "lucide-react";
import { formatRut, validateRut } from "@/lib/rut";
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

interface PreguntaSiNoDetalleProps {
  titulo: string;
  valor: boolean;
  onChangeValor: (v: boolean) => void;
  etiquetaDetalle: string;
  placeholderDetalle: string;
  detalle: string;
  onChangeDetalle: (v: string) => void;
}

export function PreguntaSiNoDetalle({
  titulo,
  valor,
  onChangeValor,
  etiquetaDetalle,
  placeholderDetalle,
  detalle,
  onChangeDetalle,
}: PreguntaSiNoDetalleProps) {
  return (
    <div className="p-3.5 bg-surface-2/40 border border-border rounded-xl space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{titulo}</span>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0">
          <button
            type="button"
            aria-pressed={valor}
            onClick={() => onChangeValor(true)}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              valor
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sí
          </button>
          <button
            type="button"
            aria-pressed={!valor}
            onClick={() => onChangeValor(false)}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              !valor
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            No
          </button>
        </div>
      </div>

      {valor && (
        <div>
          <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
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
      )}
    </div>
  );
}

interface SelectorSiNoTramiteProps {
  titulo: string;
  valor: EstadoTramite;
  onChange: (v: EstadoTramite) => void;
}

export function SelectorSiNoTramite({ titulo, valor, onChange }: SelectorSiNoTramiteProps) {
  const opciones: Array<{ id: EstadoTramite; label: string }> = [
    { id: "si", label: "Sí" },
    { id: "no", label: "No" },
    { id: "en_tramite", label: "En trámite" },
  ];
  return (
    <div className="p-3.5 bg-surface-2/40 border border-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <span className="text-xs font-semibold text-foreground">{titulo}</span>
      <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0">
        {opciones.map((op) => (
          <button
            key={op.id}
            type="button"
            onClick={() => onChange(op.id)}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              valor === op.id
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {op.label}
          </button>
        ))}
      </div>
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-foreground mb-1.5">
            Establecimiento de procedencia
          </label>
          <input
            type="text"
            placeholder="Ej. Escuela anterior (o indicar continuidad en el establecimiento)"
            value={colegioProcedencia}
            onChange={(e) => onChangeColegioProcedencia(e.target.value)}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-foreground mb-1.5">
            Año de ingreso
          </label>
          <input
            type="text"
            placeholder="Ej. 2026"
            value={ficha.anio_ingreso}
            onChange={(e) => onChangeFicha({ ...ficha, anio_ingreso: e.target.value })}
            className={`${inputCls} font-mono`}
          />
        </div>

        <div className="p-3 bg-surface-2/40 border border-border rounded-xl flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Estudiante nuevo/a</span>
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0">
            <button
              type="button"
              aria-pressed={ficha.es_estudiante_nuevo}
              onClick={() => onChangeFicha({ ...ficha, es_estudiante_nuevo: true })}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                ficha.es_estudiante_nuevo
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sí
            </button>
            <button
              type="button"
              aria-pressed={!ficha.es_estudiante_nuevo}
              onClick={() => onChangeFicha({ ...ficha, es_estudiante_nuevo: false })}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                !ficha.es_estudiante_nuevo
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              No
            </button>
          </div>
        </div>
      </div>

      <PreguntaSiNoDetalle
        titulo="¿Has repetido de curso?"
        valor={repiteGrado}
        onChangeValor={(v) => {
          onChangeRepiteGrado(v);
          if (!v) onChangeFicha({ ...ficha, curso_repetido: "" });
        }}
        etiquetaDetalle="¿Cuál?"
        placeholderDetalle="Ej. 3° Básico"
        detalle={ficha.curso_repetido}
        onChangeDetalle={(v) => onChangeFicha({ ...ficha, curso_repetido: v })}
      />

      <PreguntaSiNoDetalle
        titulo="¿Requiere apoyo PIE? (Programa de Integración Escolar)"
        valor={esPie}
        onChangeValor={(v) => onChangeEsPie(v)}
        etiquetaDetalle="Diagnóstico"
        placeholderDetalle="Ej. TEA, TDAH, TEL, Dificultad Específica de Aprendizaje..."
        detalle={diagnosticoPie}
        onChangeDetalle={onChangeDiagnosticoPie}
      />

      {/* Entrega Carpeta PIE (siempre visible, igual que la fila 42 del Excel) */}
      <div className="p-3.5 bg-surface-2/40 border border-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">Entrega carpeta PIE</span>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 shrink-0">
          <button
            type="button"
            aria-pressed={ficha.entrega_carpeta_pie}
            onClick={() => onChangeFicha({ ...ficha, entrega_carpeta_pie: true })}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              ficha.entrega_carpeta_pie
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sí
          </button>
          <button
            type="button"
            aria-pressed={!ficha.entrega_carpeta_pie}
            onClick={() => onChangeFicha({ ...ficha, entrega_carpeta_pie: false })}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              !ficha.entrega_carpeta_pie
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            No
          </button>
        </div>
      </div>

      <SelectorSiNoTramite
        titulo="Tiene credencial de discapacidad"
        valor={ficha.credencial_discapacidad}
        onChange={(v) => onChangeFicha({ ...ficha, credencial_discapacidad: v })}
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
      />

      <PreguntaSiNoDetalle
        titulo="¿Se reconoce con ascendencia indígena?"
        valor={ficha.ascendencia_indigena}
        onChangeValor={(v) =>
          onChange({
            ...ficha,
            ascendencia_indigena: v,
            pueblo_indigena: v ? ficha.pueblo_indigena : "",
          })
        }
        etiquetaDetalle="¿Cuál pueblo originario?"
        placeholderDetalle="Ej. Mapuche, Huilliche, Aymara, Diaguita..."
        detalle={ficha.pueblo_indigena}
        onChangeDetalle={(v) => onChange({ ...ficha, pueblo_indigena: v })}
      />

      <SelectorSiNoTramite
        titulo="¿Tiene certificado de calidad indígena?"
        valor={ficha.certificado_calidad_indigena}
        onChange={(v) => onChange({ ...ficha, certificado_calidad_indigena: v })}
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

      <label className="flex items-center gap-3 p-3 bg-surface-2/40 border border-border rounded-xl cursor-pointer">
        <input
          type="checkbox"
          checked={prioritario}
          onChange={(e) => onChangePrioritario(e.target.checked)}
          className="rounded border-border text-primary focus:ring-primary w-4 h-4"
        />
        <div>
          <span className="text-xs font-semibold text-foreground block">
            Estudiante Prioritario / Preferente (Ley SEP)
          </span>
          <span className="text-[11px] text-muted-foreground">
            Marcar si cuenta con certificado de alumno prioritario o preferente MINEDUC.
          </span>
        </div>
      </label>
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

interface SeccionAutorizacionesProps {
  ficha: FichaMatriculaExtendida;
  onChange: (next: FichaMatriculaExtendida) => void;
  nombreColegio?: string;
}

export function SeccionAutorizaciones({
  ficha,
  onChange,
  nombreColegio,
}: SeccionAutorizacionesProps) {
  const items: Array<{
    key:
      | "autoriza_fotos_videos"
      | "autoriza_salidas_pedagogicas"
      | "autoriza_vacunacion_cesfam"
      | "autoriza_evaluacion_especialista";
    texto: string;
  }> = [
    {
      key: "autoriza_fotos_videos",
      texto:
        "Acepto y autorizo que se tomen fotografías y videos con fines pedagógicos, artísticos y/o culturales.",
    },
    {
      key: "autoriza_salidas_pedagogicas",
      texto:
        "Autorizo que mi pupilo/a participe en salidas pedagógicas dentro de la comuna, con fines pedagógicos.",
    },
    {
      key: "autoriza_vacunacion_cesfam",
      texto:
        "Autorizo que mi pupilo/a participe en los procesos de vacunación obligatorios realizados por el CESFAM comunal.",
    },
    {
      key: "autoriza_evaluacion_especialista",
      texto:
        "Autorizo que un especialista (fonoaudiólogo/a, psicólogo/a, educador/a diferencial) aplique alguna evaluación necesaria.",
    },
  ];

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
        Autorizaciones del Apoderado
      </h4>

      <div className="space-y-2">
        {items.map((item) => (
          <label
            key={item.key}
            className="flex items-start gap-3 p-3 bg-surface-2/40 border border-border rounded-xl cursor-pointer hover:bg-surface-2/70 transition-colors"
          >
            <input
              type="checkbox"
              checked={ficha[item.key]}
              onChange={(e) => onChange({ ...ficha, [item.key]: e.target.checked })}
              className="rounded border-border text-primary focus:ring-primary w-4 h-4 mt-0.5 shrink-0"
            />
            <span className="text-xs text-foreground leading-relaxed">{item.texto}</span>
          </label>
        ))}
      </div>

      {/* Declaración PEI / RICE / SAE */}
      <div className="p-4 bg-primary/5 border border-primary/25 rounded-xl space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={ficha.declara_adhesion_pei_rice_sae}
            onChange={(e) =>
              onChange({ ...ficha, declara_adhesion_pei_rice_sae: e.target.checked })
            }
            className="rounded border-primary text-primary focus:ring-primary w-4 h-4 mt-0.5 shrink-0"
          />
          <span className="text-xs text-foreground leading-relaxed font-medium">
            Declaro recibir, conocer y adherirme al Proyecto Educativo Institucional (PEI),
            Reglamento Interno de Convivencia Escolar (RICE), y el proceso de postulación como
            estudiante nuevo al establecimiento educacional
            {nombreColegio ? ` (${nombreColegio})` : ""}, como es el caso del Sistema de Admisión
            Escolar (SAE). *
          </span>
        </label>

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
