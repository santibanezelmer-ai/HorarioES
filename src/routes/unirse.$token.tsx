// Enlace «Invitar docentes»: el docente llega al colegio del enlace, se registra o inicia sesión,
// acepta y queda con rol Docente. La lógica y las validaciones están en el servidor
// (src/lib/invitacion-docentes.server.ts).
import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CheckCircle2, Loader2, MailCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import {
  aceptarEnlaceDocentes,
  reenviarActivacionDocente,
  registrarDocenteConEnlace,
  verEnlaceDocentes,
} from "@/lib/invitacion-docentes.functions";

export const Route = createFileRoute("/unirse/$token")({
  head: () => ({ meta: [{ title: "Invitación docente — HorarioES" }] }),
  component: UnirsePage,
});

const campo =
  "w-full px-3 py-2.5 bg-input border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const boton =
  "w-full bg-gradient-primary text-white font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 disabled:opacity-60";

function UnirsePage() {
  const { token } = useParams({ from: "/unirse/$token" });
  const navigate = useNavigate();
  const { user, session } = useAuth();
  const [modo, setModo] = useState<"ingresar" | "registrar">("ingresar");
  const [ocupado, setOcupado] = useState(false);
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [activacion, setActivacion] = useState<string | null>(null);

  const { data: inv, isLoading } = useQuery({
    queryKey: ["enlace-docentes", token],
    queryFn: () => verEnlaceDocentes({ data: { token } }),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!inv || inv.estado === "invalido") {
    return <Aviso titulo="Invitación no válida" texto="El enlace no es correcto. Pide uno nuevo al colegio." />;
  }
  if (inv.estado === "vencido") {
    return <Aviso titulo="Invitación vencida" texto="Este enlace ya no está vigente. Pide uno nuevo al colegio." />;
  }
  if (inv.estado === "revocado") {
    return <Aviso titulo="Invitación revocada" texto="El colegio desactivó este enlace. Pide uno nuevo al colegio." />;
  }
  const colegio = inv.colegio!;
  const origen = window.location.origin;

  const aceptar = async (accessToken: string) => {
    const r = await aceptarEnlaceDocentes({ data: { token, accessToken } });
    toast.success(
      r.resultado === "ya_miembro"
        ? `Ya perteneces a ${r.colegio}. Te llevamos al colegio.`
        : `¡Listo! Te uniste a ${r.colegio} como docente.`,
    );
    navigate({ to: "/c/$slug/login", params: { slug: r.slug } });
  };

  const conSesion = async () => {
    if (!session?.access_token) return;
    setOcupado(true);
    try {
      await aceptar(session.access_token);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo aceptar la invitación");
    } finally {
      setOcupado(false);
    }
  };

  const ingresar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error || !data.session) {
        throw new Error(
          /confirm/i.test(error?.message ?? "")
            ? "Tu correo aún no está confirmado. Abre el correo de activación que te enviamos."
            : "Correo o contraseña incorrectos.",
        );
      }
      await aceptar(data.session.access_token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo iniciar sesión");
    } finally {
      setOcupado(false);
    }
  };

  const registrar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      const r = await registrarDocenteConEnlace({
        data: { token, nombre, email, password, origen },
      });
      if (r.estado === "cuenta_existente") {
        setModo("ingresar");
        toast.info("Ese correo ya tiene cuenta en HorarioES: inicia sesión para aceptar.");
        return;
      }
      setActivacion(r.email);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo crear la cuenta");
    } finally {
      setOcupado(false);
    }
  };

  const reenviar = async () => {
    if (!activacion) return;
    setOcupado(true);
    try {
      await reenviarActivacionDocente({ data: { token, email: activacion, origen } });
      toast.success("Correo reenviado");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo reenviar");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6 text-center">
          {colegio.logo_url ? (
            <img src={colegio.logo_url} alt={colegio.nombre} className="w-16 h-16 rounded-2xl object-contain bg-white mb-3" />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-gradient-primary flex items-center justify-center mb-3">
              <Building2 className="w-7 h-7 text-white" />
            </div>
          )}
          <h1 className="text-xl font-bold">{colegio.nombre}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Te invitan a unirte como <b className="text-foreground">Docente</b>
          </p>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-6 shadow-elegant space-y-4">
          {activacion ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2 font-semibold">
                <MailCheck className="w-5 h-5 text-primary" /> Revisa tu correo
              </div>
              <p className="text-muted-foreground">
                Te enviamos un enlace de activación a <b className="text-foreground">{activacion}</b>. Ábrelo
                para confirmar tu correo; luego vuelve a este enlace de invitación, inicia sesión y acepta.
              </p>
              <button type="button" onClick={reenviar} disabled={ocupado} className="text-primary text-sm hover:underline">
                Reenviar correo
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivacion(null);
                  setModo("ingresar");
                  setEmail(activacion);
                }}
                className={boton}
              >
                Ya confirmé mi correo: iniciar sesión
              </button>
            </div>
          ) : user ? (
            <div className="space-y-3">
              <p className="text-sm">
                Sesión iniciada como <b>{user.email}</b>. Acepta para unirte a {colegio.nombre}.
              </p>
              <button onClick={conSesion} disabled={ocupado} className={boton}>
                {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Aceptar invitación
              </button>
              <button
                type="button"
                onClick={() => supabase.auth.signOut()}
                className="w-full text-xs text-muted-foreground hover:text-foreground"
              >
                No soy yo: cerrar sesión
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 bg-surface-2 rounded-xl text-sm">
                {(["ingresar", "registrar"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModo(m)}
                    className={`py-1.5 rounded-lg font-medium ${modo === m ? "bg-surface shadow-sm text-foreground" : "text-muted-foreground"}`}
                  >
                    {m === "ingresar" ? "Ya tengo cuenta" : "Crear cuenta"}
                  </button>
                ))}
              </div>
              {modo === "ingresar" ? (
                <form onSubmit={ingresar} className="space-y-3">
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={campo} placeholder="Correo" />
                  <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={campo} placeholder="Contraseña" />
                  <button disabled={ocupado} className={boton}>
                    {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
                    Iniciar sesión y aceptar
                  </button>
                  <Link to="/recuperar-clave" className="block text-center text-xs text-muted-foreground hover:text-foreground">
                    Olvidé mi contraseña
                  </Link>
                </form>
              ) : (
                <form onSubmit={registrar} className="space-y-3">
                  <input required minLength={2} autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} placeholder="Nombre y apellido" />
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={campo} placeholder="Correo" />
                  <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={campo} placeholder="Contraseña (mínimo 8 caracteres)" />
                  <button disabled={ocupado} className={boton}>
                    {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
                    Crear cuenta
                  </button>
                  <p className="text-xs text-muted-foreground">
                    Te enviaremos un correo para confirmar tu dirección antes de unirte.
                  </p>
                </form>
              )}
            </>
          )}
        </div>
        <p className="text-center text-xs text-muted-foreground mt-4">
          Vigente hasta el {new Date(inv.expires_at!).toLocaleDateString("es-CL")}
        </p>
      </div>
    </div>
  );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="max-w-md text-center">
        <XCircle className="w-12 h-12 text-destructive mx-auto mb-3" />
        <h1 className="text-xl font-bold">{titulo}</h1>
        <p className="text-sm text-muted-foreground mt-2">{texto}</p>
        <Link to="/login" className="text-primary hover:underline text-sm mt-4 inline-block">
          ← Ir al inicio
        </Link>
      </div>
    </div>
  );
}
