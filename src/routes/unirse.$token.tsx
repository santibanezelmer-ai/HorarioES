// Enlace general de inscripción de docentes: el docente llega al colegio del enlace, se registra
// (nombre, RUN, correo y contraseña) y verifica su correo, o inicia sesión, y envía una solicitud
// de incorporación que el administrador aprueba o rechaza. Lógica y validaciones en el servidor
// (src/lib/invitacion-docentes.server.ts).
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Clock, Loader2, MailCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { formatRut, validateRut } from "@/lib/rut";
import {
  miSolicitudDocente,
  reenviarActivacionDocente,
  registrarDocenteConEnlace,
  solicitarIncorporacion,
  verEnlaceDocentes,
} from "@/lib/invitacion-docentes.functions";

// Límite de espera de cada llamada: nada queda girando indefinidamente.
const LIMITE_MS = 20_000;
function conLimite<T>(p: Promise<T>, ms = LIMITE_MS): Promise<T> {
  return new Promise<T>((ok, mal) => {
    const t = window.setTimeout(
      () => mal(new Error("La conexión está tardando demasiado. Revisa tu internet e inténtalo de nuevo.")),
      ms,
    );
    p.then(
      (v) => (window.clearTimeout(t), ok(v)),
      (e) => (window.clearTimeout(t), mal(e)),
    );
  });
}

export const Route = createFileRoute("/unirse/$token")({
  head: () => ({ meta: [{ title: "Inscripción docente — HorarioES" }] }),
  // El colegio del enlace se resuelve en el servidor junto con la página (SSR): el docente ve
  // el formulario de inmediato, sin una segunda llamada desde el navegador.
  loader: ({ params }) => verEnlaceDocentes({ data: { token: params.token } }),
  staleTime: 60_000,
  pendingComponent: Cargando,
  errorComponent: () => (
    <Aviso titulo="No se pudo abrir el enlace" texto="Revisa tu conexión y vuelve a cargar la página." />
  ),
  component: UnirsePage,
});

const campo =
  "w-full px-3 py-2.5 bg-input border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const boton =
  "w-full bg-gradient-primary text-white font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 disabled:opacity-60";

function UnirsePage() {
  const { token } = useParams({ from: "/unirse/$token" });
  const { user } = useAuth();
  const inv = Route.useLoaderData();

  if (!inv || inv.estado === "invalido") {
    return <Aviso titulo="Enlace no válido" texto="El enlace no es correcto. Pide uno nuevo al colegio." />;
  }
  if (inv.estado === "vencido") {
    return <Aviso titulo="Enlace vencido" texto="Este enlace ya no está vigente. Pide uno nuevo al colegio." />;
  }
  if (inv.estado === "revocado") {
    return <Aviso titulo="Enlace revocado" texto="El colegio desactivó este enlace. Pide uno nuevo al colegio." />;
  }
  const colegio = inv.colegio!;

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
            Inscripción de <b className="text-foreground">docentes</b>
          </p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-6 shadow-elegant space-y-4">
          {user ? <ConSesion token={token} colegio={colegio.nombre} /> : <SinSesion token={token} />}
        </div>
        <p className="text-center text-xs text-muted-foreground mt-4">
          Enlace vigente hasta el {new Date(inv.expires_at!).toLocaleDateString("es-CL")}
        </p>
      </div>
    </div>
  );
}

function SinSesion({ token }: { token: string }) {
  const [modo, setModo] = useState<"registrar" | "ingresar">("registrar");
  const [ocupado, setOcupado] = useState(false);
  const [nombre, setNombre] = useState("");
  const [run, setRun] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [activacion, setActivacion] = useState<string | null>(null);
  // Motivo cuando la cuenta se creó pero el correo de verificación no salió.
  const [fallaCorreo, setFallaCorreo] = useState<string | null>(null);
  // Se lee al enviar (no al dibujar): así la página también se genera en el servidor.
  const origen = () => window.location.origin;

  const ingresar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      const { error } = await conLimite(
        supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password }),
      );
      if (error) {
        throw new Error(
          /confirm/i.test(error.message)
            ? "Tu correo aún no está confirmado. Abre el correo de activación que te enviamos."
            : "Correo o contraseña incorrectos.",
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo iniciar sesión");
    } finally {
      setOcupado(false);
    }
  };

  const registrar = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateRut(run)) {
      toast.error("El RUN no es válido. Revisa el dígito verificador.");
      return;
    }
    setOcupado(true);
    try {
      const r = await conLimite(
        registrarDocenteConEnlace({ data: { token, nombre, run, email, password, origen: origen() } }),
        30_000, // incluye el envío del correo de verificación
      );
      if (r.estado === "cuenta_existente") {
        setModo("ingresar");
        toast.info("Ese correo ya tiene cuenta en HorarioES: inicia sesión para enviar tu solicitud.");
        return;
      }
      setFallaCorreo(r.estado === "correo_no_enviado" ? (r.motivo ?? "El correo no se pudo enviar.") : null);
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
      await conLimite(reenviarActivacionDocente({ data: { token, email: activacion, origen: origen() } }), 30_000);
      setFallaCorreo(null);
      toast.success("Correo reenviado");
    } catch (err) {
      const m = err instanceof Error ? err.message : "No se pudo reenviar";
      setFallaCorreo(m);
      toast.error(m);
    } finally {
      setOcupado(false);
    }
  };

  if (activacion) {
    return (
      <div className="space-y-3 text-sm">
        <div className="flex items-center gap-2 font-semibold">
          <MailCheck className="w-5 h-5 text-primary" /> Verifica tu correo
        </div>
        {fallaCorreo ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive">
            Tu cuenta quedó creada, pero <b>no pudimos enviar el correo de verificación</b> a {activacion}. Prueba
            «Reenviar correo» en unos minutos; si sigue fallando, avisa al colegio.
          </p>
        ) : (
          <p className="text-muted-foreground">
            Te enviamos un enlace de verificación a <b className="text-foreground">{activacion}</b>. Ábrelo para
            confirmar tu correo (revisa también Spam o Promociones) y luego inicia sesión aquí para enviar tu
            solicitud al colegio.
          </p>
        )}
        <button type="button" onClick={reenviar} disabled={ocupado} className="text-primary text-sm hover:underline">
          Reenviar correo
        </button>
        <button
          type="button"
          className={boton}
          onClick={() => {
            setActivacion(null);
            setModo("ingresar");
            setEmail(activacion);
            setPassword("");
          }}
        >
          Ya verifiqué mi correo: iniciar sesión
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-1 p-1 bg-surface-2 rounded-xl text-sm">
        {(["registrar", "ingresar"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setModo(m)}
            className={`py-1.5 rounded-lg font-medium ${modo === m ? "bg-surface shadow-sm text-foreground" : "text-muted-foreground"}`}
          >
            {m === "registrar" ? "Crear cuenta" : "Ya tengo cuenta"}
          </button>
        ))}
      </div>
      {modo === "registrar" ? (
        <form onSubmit={registrar} className="space-y-3">
          <input required minLength={2} autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} placeholder="Nombre y apellidos" />
          <input required value={run} onChange={(e) => setRun(e.target.value)} onBlur={() => validateRut(run) && setRun(formatRut(run))} className={campo} placeholder="RUN (ej: 12.345.678-5)" />
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={campo} placeholder="Correo" />
          <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={campo} placeholder="Contraseña (mínimo 8 caracteres)" />
          <button disabled={ocupado} className={boton}>
            {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
            Crear cuenta
          </button>
          <p className="text-xs text-muted-foreground">
            Te enviaremos un correo para verificar tu dirección. Después envías la solicitud y el colegio la aprueba.
          </p>
        </form>
      ) : (
        <form onSubmit={ingresar} className="space-y-3">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={campo} placeholder="Correo" />
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={campo} placeholder="Contraseña" />
          <button disabled={ocupado} className={boton}>
            {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
            Iniciar sesión
          </button>
          <Link to="/recuperar-clave" className="block text-center text-xs text-muted-foreground hover:text-foreground">
            Olvidé mi contraseña
          </Link>
        </form>
      )}
    </>
  );
}

function ConSesion({ token, colegio }: { token: string; colegio: string }) {
  const { user, session } = useAuth();
  const qc = useQueryClient();
  const accessToken = session?.access_token ?? "";
  const [nombre, setNombre] = useState("");
  const [run, setRun] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const clave = ["mi-solicitud-docente", token, user?.id];
  const { data: yo, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: clave,
    enabled: !!accessToken,
    queryFn: () => conLimite(miSolicitudDocente({ data: { token, accessToken } })),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
  useEffect(() => {
    if (yo?.sugerido) {
      setNombre((n) => n || yo.sugerido.nombre);
      setRun((r) => r || yo.sugerido.run);
    }
  }, [yo]);

  const salir = (
    <button type="button" onClick={() => supabase.auth.signOut()} className="w-full text-xs text-muted-foreground hover:text-foreground">
      No soy {user?.email}: cerrar sesión
    </button>
  );
  if (isLoading || !accessToken) return <Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground" />;
  if (error || !yo) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-destructive">{error instanceof Error ? error.message : "No se pudo revisar tu cuenta."}</p>
        <button type="button" onClick={() => refetch()} disabled={isFetching} className={boton}>
          {isFetching && <Loader2 className="w-4 h-4 animate-spin" />}
          Reintentar
        </button>
        {salir}
      </div>
    );
  }
  const irAlColegio = (
    <Link to="/c/$slug/login" params={{ slug: yo.slug }} className={boton}>
      Ir al colegio
    </Link>
  );
  if (yo.miembro) {
    return (
      <Estado icono={<CheckCircle2 className="w-5 h-5 text-success" />} titulo={`Ya perteneces a ${colegio}`}>
        {irAlColegio}
      </Estado>
    );
  }
  if (!yo.verificado) {
    return (
      <Estado icono={<MailCheck className="w-5 h-5 text-primary" />} titulo="Verifica tu correo">
        <p className="text-muted-foreground">Abre el correo de verificación que te enviamos y vuelve a este enlace.</p>
        {salir}
      </Estado>
    );
  }
  if (yo.solicitud?.estado === "pendiente") {
    return (
      <Estado icono={<Clock className="w-5 h-5 text-warning" />} titulo="Solicitud enviada">
        <p className="text-muted-foreground">
          {colegio} revisará tu solicitud. Cuando la aprueben podrás ingresar con tu correo y contraseña.
        </p>
        {salir}
      </Estado>
    );
  }
  if (yo.solicitud?.estado === "rechazada") {
    return (
      <Estado icono={<XCircle className="w-5 h-5 text-destructive" />} titulo="Solicitud no aprobada">
        <p className="text-muted-foreground">El colegio no aprobó tu solicitud. Si es un error, comunícate con el establecimiento.</p>
        {salir}
      </Estado>
    );
  }

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateRut(run)) {
      toast.error("El RUN no es válido. Revisa el dígito verificador.");
      return;
    }
    setOcupado(true);
    try {
      const r = await conLimite(solicitarIncorporacion({ data: { token, accessToken, nombre, run } }));
      if (r.estado === "enviada") toast.success(`Solicitud enviada a ${r.colegio}`);
      // Se actualiza la pantalla con la respuesta, sin volver a consultar al servidor.
      qc.setQueryData(clave, (prev: typeof yo) =>
        prev && {
          ...prev,
          miembro: r.estado === "ya_miembro" || prev.miembro,
          solicitud:
            r.estado === "enviada" || r.estado === "ya_pendiente"
              ? { estado: "pendiente" as const, fecha: new Date().toISOString() }
              : r.estado === "rechazada"
                ? { estado: "rechazada" as const, fecha: prev.solicitud?.fecha ?? new Date().toISOString() }
                : prev.solicitud,
        },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo enviar la solicitud");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <form onSubmit={enviar} className="space-y-3">
      <p className="text-sm">
        Sesión iniciada como <b>{user?.email}</b>. Confirma tus datos y solicita incorporarte a {colegio} como docente.
      </p>
      <input required minLength={2} value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} placeholder="Nombre y apellidos" />
      <input required value={run} onChange={(e) => setRun(e.target.value)} onBlur={() => validateRut(run) && setRun(formatRut(run))} className={campo} placeholder="RUN" />
      <button disabled={ocupado} className={boton}>
        {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
        Solicitar incorporación
      </button>
      {salir}
    </form>
  );
}

function Estado({ icono, titulo, children }: { icono: React.ReactNode; titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        {icono} {titulo}
      </div>
      {children}
    </div>
  );
}

function Cargando() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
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
