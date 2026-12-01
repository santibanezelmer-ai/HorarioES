// Solicitud de recuperación de contraseña para funcionarios y docentes (y apoderados con ?portal=apoderados).
// No pide el identificador del colegio: la cuenta se identifica por su correo en Supabase Auth.
// El mensaje es siempre el mismo, exista o no la cuenta, para no revelar qué correos están registrados.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ArrowLeft, KeyRound, Loader2, Mail, MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  correoValido,
  destinoTrasRecuperacion,
  portalDesdeBusqueda,
  urlRetornoRecuperacion,
} from "@/lib/recuperacion";

export const Route = createFileRoute("/recuperar-clave")({
  head: () => ({ meta: [{ title: "Recuperar contraseña — HorarioES" }] }),
  component: RecuperarClavePage,
});

function RecuperarClavePage() {
  const portal = portalDesdeBusqueda(typeof window === "undefined" ? "" : window.location.search);
  const volver = destinoTrasRecuperacion(portal);
  const [correo, setCorreo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setAviso(null);
    if (!correoValido(correo)) {
      setAviso("Ingresa un correo electrónico válido.");
      return;
    }
    setEnviando(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(correo.trim().toLowerCase(), {
        redirectTo: urlRetornoRecuperacion(window.location.origin, portal),
      });
      // Límite de envíos: se informa sin revelar si la cuenta existe
      if (error && (error.status === 429 || /rate limit/i.test(error.message))) {
        setAviso("Se enviaron demasiadas solicitudes. Espera unos minutos e inténtalo nuevamente.");
        return;
      }
      // Cualquier otro resultado muestra la misma confirmación (no se revela si el correo existe)
      setEnviado(true);
    } catch {
      setAviso("No fue posible enviar la solicitud. Revisa tu conexión e inténtalo nuevamente.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-primary text-white shadow-elegant">
            <KeyRound className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
            Recuperar contraseña
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Te enviaremos un enlace para crear una nueva contraseña.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6 shadow-elegant">
          {enviado ? (
            <div role="status" className="space-y-3 py-2 text-center">
              <MailCheck className="mx-auto h-10 w-10 text-success" />
              <h2 className="text-base font-bold text-foreground">Revisa tu correo</h2>
              <p className="text-sm text-muted-foreground">
                Si <strong className="text-foreground">{correo.trim().toLowerCase()}</strong>{" "}
                corresponde a una cuenta de HorarioES, recibirás un enlace para crear una nueva
                contraseña. El enlace es de un solo uso y vence pronto.
              </p>
              <p className="text-xs text-muted-foreground">
                ¿No llegó? Revisa la carpeta de spam o vuelve a intentarlo en unos minutos.
              </p>
            </div>
          ) : (
            <form onSubmit={enviar} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="correo-recuperacion"
                  className="mb-1.5 block text-xs font-semibold text-foreground"
                >
                  Correo electrónico de tu cuenta
                </label>
                <div className="relative">
                  <Mail
                    className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    id="correo-recuperacion"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    value={correo}
                    onChange={(e) => setCorreo(e.target.value)}
                    placeholder="nombre@colegio.cl"
                    className="w-full rounded-xl border border-input bg-surface py-2.5 pl-9 pr-3 text-sm focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
                  />
                </div>
              </div>
              {aviso && (
                <p
                  role="alert"
                  className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs font-medium text-warning"
                >
                  {aviso}
                </p>
              )}
              <button
                type="submit"
                disabled={enviando}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary py-2.5 text-sm font-semibold text-white shadow-elegant transition hover:opacity-90 disabled:opacity-60"
              >
                {enviando ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Enviar enlace de recuperación"
                )}
              </button>
            </form>
          )}
        </div>

        <div className="mt-6 text-center">
          <Link
            to={volver}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver al inicio de sesión
          </Link>
        </div>
      </div>
    </div>
  );
}
