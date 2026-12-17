// Diálogo para que cualquier usuario autenticado cambie su propia contraseña dentro de la sesión.
// Si la cuenta tiene proveedor de correo/clave, verifica primero la contraseña actual antes de
// aplicar el cambio con `supabase.auth.updateUser({ password })`.
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Loader2, Lock, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { LARGO_MINIMO_CLAVE, validarNuevaClave } from "@/lib/recuperacion";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

interface CambiarContrasenaDialogProps {
  open: boolean;
  onClose: () => void;
}

export function CambiarContrasenaDialog({ open, onClose }: CambiarContrasenaDialogProps) {
  const { user } = useAuth();
  const correo = user?.email?.trim().toLowerCase() ?? "";

  // Cuentas que solo ingresaron con Google/OAuth pueden no tener clave local previa.
  const proveedores: string[] = Array.isArray(user?.app_metadata?.providers)
    ? (user.app_metadata.providers as string[])
    : user?.app_metadata?.provider
      ? [String(user.app_metadata.provider)]
      : ["email"];
  const tieneClaveEmail = proveedores.includes("email") || proveedores.length === 0;

  const [claveActual, setClaveActual] = useState("");
  const [claveNueva, setClaveNueva] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [mostrarActual, setMostrarActual] = useState(false);
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [mostrarConf, setMostrarConf] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const limpiarYCerrar = () => {
    setClaveActual("");
    setClaveNueva("");
    setConfirmacion("");
    setMostrarActual(false);
    setMostrarNueva(false);
    setMostrarConf(false);
    setAviso(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAviso(null);

    if (tieneClaveEmail && !claveActual.trim()) {
      setAviso("Ingresa tu contraseña actual.");
      return;
    }

    const problema = validarNuevaClave(claveNueva, confirmacion);
    if (problema) {
      setAviso(problema);
      return;
    }

    if (tieneClaveEmail && claveActual === claveNueva) {
      setAviso("La nueva contraseña debe ser distinta de la contraseña actual.");
      return;
    }

    setGuardando(true);
    try {
      // 1. Verificar contraseña actual si la cuenta usa correo y clave
      if (tieneClaveEmail && correo) {
        const { error: errVerif } = await supabase.auth.signInWithPassword({
          email: correo,
          password: claveActual,
        });
        if (errVerif) {
          setAviso("La contraseña actual no es correcta.");
          return;
        }
      }

      // 2. Actualizar la contraseña de la cuenta autenticada
      const { error } = await supabase.auth.updateUser({ password: claveNueva });
      if (error) {
        setAviso(
          /should be different|same/i.test(error.message)
            ? "La nueva contraseña debe ser distinta de la anterior."
            : /weak|short|characters/i.test(error.message)
              ? "La contraseña no cumple los requisitos de seguridad. Usa una más larga y variada."
              : "No fue posible actualizar la contraseña. Inténtalo nuevamente.",
        );
        return;
      }

      toast.success("Contraseña actualizada correctamente");
      limpiarYCerrar();
    } catch {
      setAviso("No fue posible actualizar la contraseña. Revisa tu conexión e inténtalo nuevamente.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(abierto) => {
        if (!abierto && !guardando) limpiarYCerrar();
      }}
    >
      <DialogContent
        ocultarCerrar
        aria-describedby={undefined}
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-elegant"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <DialogTitle asChild>
                <h2 className="text-base font-bold text-foreground">Cambiar contraseña</h2>
              </DialogTitle>
              {correo && <p className="text-xs text-muted-foreground">{correo}</p>}
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            disabled={guardando}
            onClick={limpiarYCerrar}
            className="rounded-lg p-1 text-muted-foreground transition hover:bg-surface-2 hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
          {!tieneClaveEmail && (
            <p className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs text-foreground">
              Tu cuenta ingresó con un proveedor externo (por ejemplo Google). Puedes definir aquí
              una contraseña para iniciar sesión también con tu correo.
            </p>
          )}

          {tieneClaveEmail && (
            <CampoClave
              id="perfil-clave-actual"
              etiqueta="Contraseña actual"
              valor={claveActual}
              onCambio={setClaveActual}
              mostrar={mostrarActual}
              onAlternarMostrar={() => setMostrarActual((v) => !v)}
              autoComplete="current-password"
              placeholder="Ingresa tu contraseña actual"
            />
          )}

          <CampoClave
            id="perfil-clave-nueva"
            etiqueta="Nueva contraseña"
            valor={claveNueva}
            onCambio={setClaveNueva}
            mostrar={mostrarNueva}
            onAlternarMostrar={() => setMostrarNueva((v) => !v)}
            autoComplete="new-password"
            placeholder={`Mínimo ${LARGO_MINIMO_CLAVE} caracteres`}
          />

          <CampoClave
            id="perfil-clave-confirmar"
            etiqueta="Confirmar nueva contraseña"
            valor={confirmacion}
            onCambio={setConfirmacion}
            mostrar={mostrarConf}
            onAlternarMostrar={() => setMostrarConf((v) => !v)}
            autoComplete="new-password"
            placeholder="Repite la nueva contraseña"
          />

          {aviso && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive"
            >
              {aviso}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={guardando}
              onClick={limpiarYCerrar}
              className="rounded-xl bg-surface-2 px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-surface-3 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-primary px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
            >
              {guardando ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Guardando…
                </>
              ) : (
                "Actualizar contraseña"
              )}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CampoClave({
  id,
  etiqueta,
  valor,
  onCambio,
  mostrar,
  onAlternarMostrar,
  autoComplete,
  placeholder,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  mostrar: boolean;
  onAlternarMostrar: () => void;
  autoComplete: string;
  placeholder: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-foreground">
        {etiqueta}
      </label>
      <div className="relative">
        <Lock
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          id={id}
          type={mostrar ? "text" : "password"}
          autoComplete={autoComplete}
          required
          value={valor}
          onChange={(e) => onCambio(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-xl border border-input bg-surface py-2.5 pl-9 pr-10 text-sm text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
        <button
          type="button"
          onClick={onAlternarMostrar}
          aria-label={mostrar ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:text-foreground"
        >
          {mostrar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
