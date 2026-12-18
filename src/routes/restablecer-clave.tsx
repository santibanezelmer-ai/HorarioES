// Callback del enlace de recuperación de contraseña (Supabase Auth).
// supabase-js procesa el enlace (detectSessionInUrl) y emite PASSWORD_RECOVERY; esta pantalla solo
// muestra el formulario si la sesión viene de ese enlace. updateUser cambia únicamente la contraseña
// de la cuenta de la sesión. Al terminar se cierra la sesión y se vuelve al inicio de sesión.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, Loader2, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { esFamilia } from "@/lib/navegacion";
import {
  destinoTrasRecuperacion,
  errorDelEnlace,
  esSesionDeRecuperacion,
  extraerParametrosRecuperacion,
  LARGO_MINIMO_CLAVE,
  portalDesdeBusqueda,
  validarNuevaClave,
} from "@/lib/recuperacion";

export const Route = createFileRoute("/restablecer-clave")({
  head: () => ({ meta: [{ title: "Restablecer contraseña — HorarioES" }] }),
  component: RestablecerClavePage,
});

function RestablecerClavePage() {
  const navigate = useNavigate();
  const { session, loading, enRecuperacion } = useAuth();
  const [portal] = useState(() =>
    portalDesdeBusqueda(typeof window === "undefined" ? "" : window.location.search),
  );
  // Parámetros y errores del enlace se leen una sola vez al montar (antes de limpiar la URL)
  const [paramsIniciales] = useState(() =>
    typeof window === "undefined"
      ? extraerParametrosRecuperacion("", "")
      : extraerParametrosRecuperacion(window.location.hash, window.location.search),
  );
  const [errorEnlace, setErrorEnlace] = useState<"expirado" | "invalido" | null>(() =>
    typeof window === "undefined"
      ? null
      : errorDelEnlace(window.location.hash, window.location.search),
  );
  const [procesandoEnlace, setProcesandoEnlace] = useState(
    () => !errorEnlace && paramsIniciales.tieneCredencialesEnUrl,
  );
  const [sesionLocal, setSesionLocal] = useState<Session | null>(null);
  const [recuperacionLocal, setRecuperacionLocal] = useState(
    () => paramsIniciales.esRecuperacionEnUrl,
  );
  const procesadoRef = useRef(false);

  // Procesa explícitamente cualquier formato de enlace de Supabase Auth:
  // 1) ?token_hash=...&type=recovery (verifyOtp)
  // 2) ?code=... (PKCE exchangeCodeForSession)
  // 3) #access_token=...&refresh_token=...&type=recovery (setSession de respaldo)
  useEffect(() => {
    if (procesadoRef.current) return;
    procesadoRef.current = true;
    if (errorEnlace || !paramsIniciales.tieneCredencialesEnUrl) {
      setProcesandoEnlace(false);
      return;
    }

    let activo = true;
    (async () => {
      try {
        if (paramsIniciales.tokenHash) {
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: paramsIniciales.tokenHash,
            type: "recovery",
          });
          if (!activo) return;
          if (error || !data.session) {
            setErrorEnlace(
              error && /expired|invalid|already/i.test(error.message) ? "expirado" : "invalido",
            );
            return;
          }
          setSesionLocal(data.session);
          setRecuperacionLocal(true);
        } else if (paramsIniciales.code) {
          // detectSessionInUrl puede haber intercambiado el código en paralelo; revisamos primero
          const existente = await supabase.auth.getSession();
          if (!activo) return;
          if (
            existente.data.session &&
            esSesionDeRecuperacion(enRecuperacion, existente.data.session.access_token)
          ) {
            setSesionLocal(existente.data.session);
            setRecuperacionLocal(true);
          } else {
            const { data, error } = await supabase.auth.exchangeCodeForSession(paramsIniciales.code);
            if (!activo) return;
            if (error || !data.session) {
              setErrorEnlace(
                error && /expired|already|used/i.test(error.message) ? "expirado" : "invalido",
              );
              return;
            }
            setSesionLocal(data.session);
            setRecuperacionLocal(true);
          }
        } else if (paramsIniciales.accessToken && paramsIniciales.refreshToken) {
          const existente = await supabase.auth.getSession();
          if (!activo) return;
          if (existente.data.session?.access_token === paramsIniciales.accessToken) {
            setSesionLocal(existente.data.session);
            setRecuperacionLocal(true);
          } else {
            const { data, error } = await supabase.auth.setSession({
              access_token: paramsIniciales.accessToken,
              refresh_token: paramsIniciales.refreshToken,
            });
            if (!activo) return;
            if (error || !data.session) {
              setErrorEnlace("expirado");
              return;
            }
            setSesionLocal(data.session);
            setRecuperacionLocal(true);
          }
        }

        // Limpiar tokens sensibles de la barra de direcciones tras establecer la sesión
        if (typeof window !== "undefined") {
          const destinoLimpio =
            window.location.pathname + (portal === "apoderados" ? "?portal=apoderados" : "");
          window.history.replaceState({}, document.title, destinoLimpio);
        }
      } catch {
        if (activo) setErrorEnlace("invalido");
      } finally {
        if (activo) setProcesandoEnlace(false);
      }
    })();

    return () => {
      activo = false;
    };
  }, [errorEnlace, paramsIniciales, portal]);

  const [clave, setClave] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  // Destino fijado al guardar (antes de cerrar la sesión, que borra los roles)
  const [destinoFinal, setDestinoFinal] = useState<string | null>(null);
  // Destino: cuentas de familia (solo apoderado) vuelven a su portal; el resto, al acceso institucional
  const { data: roles = [] } = useUserRoles();
  const volver = destinoTrasRecuperacion(portal === "apoderados" || esFamilia(roles) ? "apoderados" : "funcionarios");
  const sesionActiva = session ?? sesionLocal;
  const verificando = loading || procesandoEnlace;
  const habilitado =
    !errorEnlace &&
    !!sesionActiva &&
    esSesionDeRecuperacion(enRecuperacion || recuperacionLocal, sesionActiva.access_token);

  useEffect(() => {
    if (!listo || !destinoFinal) return;
    const t = window.setTimeout(() => navigate({ to: destinoFinal }), 2500);
    return () => window.clearTimeout(t);
  }, [listo, destinoFinal, navigate]);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setAviso(null);
    const problema = validarNuevaClave(clave, confirmacion);
    if (problema) {
      setAviso(problema);
      return;
    }
    setEnviando(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: clave });
      if (error) {
        setAviso(
          /should be different|same/i.test(error.message)
            ? "La nueva contraseña debe ser distinta de la anterior."
            : /weak|short|characters/i.test(error.message)
              ? "La contraseña no cumple los requisitos de seguridad. Usa una más larga y variada."
              : "No fue posible guardar la contraseña. Solicita un nuevo enlace e inténtalo otra vez.",
        );
        return;
      }
      // Se cierra la sesión de recuperación: el ingreso se hace con la nueva contraseña
      setDestinoFinal(volver);
      await supabase.auth.signOut();
      setListo(true);
    } catch {
      setAviso("No fue posible guardar la contraseña. Revisa tu conexión e inténtalo nuevamente.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="space-y-5 rounded-2xl border border-border bg-surface p-6 shadow-elegant sm:p-8">
          <div className="space-y-1 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-primary text-white shadow-sm">
              <KeyRound className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-foreground">
              Crea tu nueva contraseña
            </h1>
            <p className="text-xs text-muted-foreground">
              Define una contraseña personal y segura para tu cuenta.
            </p>
          </div>

          {listo ? (
            <div role="status" className="space-y-3 py-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
              <h2 className="text-sm font-bold text-foreground">Contraseña actualizada</h2>
              <p className="text-xs text-muted-foreground">
                Te llevamos al inicio de sesión para ingresar con tu nueva contraseña…
              </p>
            </div>
          ) : verificando ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"
            >
              <Loader2 className="h-4 w-4 animate-spin" /> Verificando el enlace…
            </div>
          ) : !habilitado ? (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-foreground"
            >
              <div className="flex items-center gap-2 font-bold text-warning">
                <AlertTriangle className="h-4 w-4" />
                {errorEnlace === "expirado"
                  ? "El enlace expiró o ya fue usado"
                  : "Enlace de recuperación no válido"}
              </div>
              <p className="text-xs text-muted-foreground">
                Para cambiar tu contraseña abre el enlace más reciente que te enviamos por correo.
                Si no lo tienes, solicita uno nuevo.
              </p>
              <Link
                to="/recuperar-clave"
                search={portal === "apoderados" ? ({ portal: "apoderados" } as never) : undefined}
                className="inline-block text-xs font-semibold text-primary hover:underline"
              >
                Solicitar un nuevo enlace
              </Link>
            </div>
          ) : (
            <form onSubmit={guardar} className="space-y-4" noValidate>
              <Campo
                id="clave-nueva"
                etiqueta="Nueva contraseña"
                valor={clave}
                onCambio={setClave}
                placeholder={`Mínimo ${LARGO_MINIMO_CLAVE} caracteres`}
              />
              <Campo
                id="clave-confirmacion"
                etiqueta="Confirmar nueva contraseña"
                valor={confirmacion}
                onCambio={setConfirmacion}
                placeholder="Repite la contraseña"
              />
              {aviso && (
                <p
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive"
                >
                  {aviso}
                </p>
              )}
              <button
                type="submit"
                disabled={enviando}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary py-2.5 text-sm font-semibold text-white shadow-elegant transition hover:opacity-90 disabled:opacity-60"
              >
                {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Guardar contraseña"}
              </button>
            </form>
          )}

          <div className="border-t border-border pt-2 text-center">
            <Link
              to={volver}
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Volver al inicio de sesión
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Campo({
  id,
  etiqueta,
  valor,
  onCambio,
  placeholder,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-foreground">
        {etiqueta}
      </label>
      <div className="relative">
        <Lock
          className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          id={id}
          type="password"
          autoComplete="new-password"
          required
          minLength={LARGO_MINIMO_CLAVE}
          value={valor}
          onChange={(e) => onCambio(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-xl border border-input bg-surface py-2.5 pl-9 pr-3 text-sm focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
      </div>
    </div>
  );
}
