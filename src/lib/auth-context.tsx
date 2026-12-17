import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getMyProfile } from "@/lib/profile.functions";
import { linkPendingInvitations } from "@/lib/tenant.functions";
import { esSesionDeRecuperacion, extraerParametrosRecuperacion } from "@/lib/recuperacion";

interface Profile {
  id: string;
  user_id: string;
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  colegio_id: string | null;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  /** true si la sesión actual proviene de un enlace de recuperación de contraseña (solo en memoria). */
  enRecuperacion: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * Las invitaciones pendientes se vinculan una vez por inicio de sesión real. Supabase emite
 * SIGNED_IN también al restaurar una sesión guardada; para no tratar cada recarga como un ingreso
 * nuevo se compara `last_sign_in_at` (cambia solo cuando la persona vuelve a autenticarse) con el
 * último ingreso ya procesado en este navegador. Se guarda únicamente esa fecha, nunca un token.
 * Si la vinculación falla no se marca, y se reintenta en la próxima carga.
 */
const CLAVE_INGRESO_VINCULADO = "horarioes-ingreso-vinculado:";

function ingresoPendienteDeVincular(user: User): boolean {
  const ingreso = user.last_sign_in_at ?? null;
  if (!ingreso) return true; // sin dato: comportamiento anterior (vincular)
  try {
    return localStorage.getItem(CLAVE_INGRESO_VINCULADO + user.id) !== ingreso;
  } catch {
    return true;
  }
}

function marcarIngresoVinculado(user: User) {
  if (!user.last_sign_in_at) return;
  try {
    localStorage.setItem(CLAVE_INGRESO_VINCULADO + user.id, user.last_sign_in_at);
  } catch {
    /* sin almacenamiento: se volverá a vincular en la próxima carga, como antes */
  }
}

/**
 * Supabase entrega un objeto `User` nuevo en cada evento (incluido TOKEN_REFRESHED). Si los datos
 * no cambiaron se conserva la referencia anterior, para no re-renderizar a quienes dependen de `user`.
 */
function mismoUsuario(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.email === b.email &&
    a.updated_at === b.updated_at &&
    a.last_sign_in_at === b.last_sign_in_at &&
    JSON.stringify(a.user_metadata ?? null) === JSON.stringify(b.user_metadata ?? null) &&
    JSON.stringify(a.app_metadata ?? null) === JSON.stringify(b.app_metadata ?? null)
  );
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const withTimeout = <T,>(promise: Promise<T>, ms = 4000): Promise<T | null> =>
  Promise.race([promise, wait(ms).then(() => null)]);

async function fetchProfile(uid: string, fallbackUser?: User, accessToken?: string): Promise<Profile | null> {
  let lastError: unknown = null;

  if (accessToken) {
    try {
      const serverProfile = await withTimeout(getMyProfile({ data: { accessToken } }), 4000);
      if (serverProfile) return serverProfile as Profile | null;
    } catch (error) {
      lastError = error;
    }
  }

  for (let attempt = 0; attempt < 1; attempt += 1) {
    const result = await withTimeout(Promise.resolve(
      supabase
        .from("profiles")
        .select("*")
        .eq("user_id", uid)
        .maybeSingle()
    ), 3000);

    if (!result) break;
    const { data, error } = result;

    if (!error) return data as Profile | null;

    lastError = error;
    await wait(500 * (attempt + 1));
  }

  console.error("No se pudo cargar el perfil", lastError);
  return fallbackUser ? {
    id: fallbackUser.id,
    user_id: fallbackUser.id,
    display_name: fallbackUser.user_metadata?.full_name ?? fallbackUser.user_metadata?.name ?? null,
    email: fallbackUser.email ?? null,
    avatar_url: fallbackUser.user_metadata?.avatar_url ?? null,
    colegio_id: null,
  } : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUserCrudo] = useState<User | null>(null);
  const setUser = useCallback((siguiente: User | null) => {
    setUserCrudo((previo) => (mismoUsuario(previo, siguiente) ? previo : siguiente));
  }, []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [enRecuperacion, setEnRecuperacion] = useState(() =>
    typeof window !== "undefined" &&
    extraerParametrosRecuperacion(window.location.hash, window.location.search).esRecuperacionEnUrl,
  );

  // Un solo perfil por usuario: las solicitudes simultáneas o repetidas del mismo usuario
  // (INITIAL_SESSION, SIGNED_IN de restauración, getSession, TOKEN_REFRESHED) comparten la misma
  // promesa. `forzar` se usa cuando el perfil pudo cambiar (invitación vinculada, refreshProfile).
  const perfilEnCurso = useRef<{ uid: string; promesa: Promise<Profile | null> } | null>(null);

  const loadProfile = useCallback(
    (uid: string, fallbackUser?: User, accessToken?: string, forzar = false) => {
      const actual = perfilEnCurso.current;
      if (!forzar && actual && actual.uid === uid) return actual.promesa;
      const promesa = fetchProfile(uid, fallbackUser, accessToken).then((p) => {
        // Solo la solicitud vigente actualiza el estado (evita carreras entre usuarios)
        if (perfilEnCurso.current?.promesa === promesa) setProfile(p);
        return p;
      });
      perfilEnCurso.current = { uid, promesa };
      return promesa;
    },
    [],
  );

  const olvidarPerfil = () => {
    perfilEnCurso.current = null;
    setProfile(null);
  };

  // Vinculación de invitaciones: una sola ejecución en curso a la vez
  const vinculacionEnCurso = useRef<Promise<boolean> | null>(null);
  const vincularInvitaciones = (user: User, accessToken: string): Promise<boolean> => {
    if (vinculacionEnCurso.current) return vinculacionEnCurso.current;
    const p = (async () => {
      try {
        const vinculadas = await linkPendingInvitations({ data: { accessToken } });
        marcarIngresoVinculado(user);
        return Array.isArray(vinculadas) && vinculadas.length > 0;
      } catch (err) {
        console.error("link_pending_invitations failed", err);
        return false;
      } finally {
        vinculacionEnCurso.current = null;
      }
    })();
    vinculacionEnCurso.current = p;
    return p;
  };

  useEffect(() => {
    let active = true;
    const safetyTimer = window.setTimeout(() => {
      if (active) setLoading(false);
    }, 5000);

    // Listener PRIMERO (regla de oro de Supabase)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      setUser(newSession?.user ?? null);
      // Supabase emite PASSWORD_RECOVERY al abrir el enlace de recuperación del correo
      if (
        event === "PASSWORD_RECOVERY" ||
        (newSession && esSesionDeRecuperacion(false, newSession.access_token))
      ) {
        setEnRecuperacion(true);
      }
      if (!newSession) setEnRecuperacion(false);
      if (newSession?.user) {
        setLoading(false);
        const usuario = newSession.user;
        // Otro usuario en la misma pestaña: el perfil anterior no se reutiliza
        if (perfilEnCurso.current && perfilEnCurso.current.uid !== usuario.id) olvidarPerfil();
        // Defer fetch para no bloquear el acceso a la app si el backend responde lento
        window.setTimeout(async () => {
          if (!active) return;
          // Inicio de sesión real (o cambio de datos de la cuenta): se reclaman las invitaciones
          // pendientes antes de cargar el perfil, para que colegio_id ya esté asignado.
          const debeVincular =
            event === "USER_UPDATED" || (event === "SIGNED_IN" && ingresoPendienteDeVincular(usuario));
          if (debeVincular) {
            const huboCambios = await vincularInvitaciones(usuario, newSession.access_token);
            if (!active) return;
            // Si se vinculó algo, el perfil pudo cambiar (colegio_id): se vuelve a leer una vez
            await loadProfile(usuario.id, usuario, newSession.access_token, huboCambios);
            return;
          }
          await loadProfile(usuario.id, usuario, newSession.access_token);
        }, 0);
      } else {
        olvidarPerfil();
        setLoading(false);
      }
    });

    // Luego revisar sesión actual
    withTimeout(supabase.auth.getSession()).then(async (result) => {
      if (!active) return;
      const existing = result?.data.session ?? null;
      setSession(existing);
      setUser(existing?.user ?? null);
      if (existing?.user) void loadProfile(existing.user.id, existing.user, existing.access_token);
      if (active) setLoading(false);
    }).catch(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    olvidarPerfil();
  }, []);

  const refreshProfile = useCallback(async () => {
    // Explícito: siempre vuelve a leer el perfil (p. ej. tras validar el colegio activo)
    if (user) await loadProfile(user.id, user, session?.access_token, true);
  }, [user, session?.access_token, loadProfile]);

  // Valor estable: los consumidores solo se re-renderizan cuando cambia algún dato real.
  const valor = useMemo(
    () => ({ user, session, profile, loading, enRecuperacion, signOut, refreshProfile }),
    [user, session, profile, loading, enRecuperacion, signOut, refreshProfile],
  );

  return (
    <AuthContext.Provider value={valor}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
