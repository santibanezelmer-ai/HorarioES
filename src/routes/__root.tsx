import { Outlet, Link, createRootRoute, HeadContent, Scripts, useLocation, useNavigate } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { AppShell } from "@/components/layout/AppShell";
import { esFamilia } from "@/lib/navegacion";
import { ProveedorTema, SCRIPT_TEMA_INICIAL, rutaSiempreClara, useTema } from "@/lib/tema";
import { useUserRoles } from "@/lib/use-role";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useSupabaseKeepAlive } from "@/lib/use-supabase-keep-alive";
import { extraerParametrosRecuperacion } from "@/lib/recuperacion";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página no encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          La página que buscas no existe o fue movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:opacity-90"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "HorarioES — Sistema de Horarios Escolares" },
      { name: "description", content: "Plataforma para crear y gestionar horarios escolares, docentes, cursos, espacios y planificaciones." },
      { property: "og:title", content: "HorarioES — Sistema de Horarios Escolares" },
      { name: "twitter:title", content: "HorarioES — Sistema de Horarios Escolares" },
      { property: "og:description", content: "Plataforma para crear y gestionar horarios escolares, docentes, cursos, espacios y planificaciones." },
      { name: "twitter:description", content: "Plataforma para crear y gestionar horarios escolares, docentes, cursos, espacios y planificaciones." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/1ad7bbbb-6ef5-4123-9ac2-ea79b95a0e14/id-preview-6e09ef6e--be9d25c1-5a4b-40eb-8a13-57bad44bfc13.lovable.app-1777511076278.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/1ad7bbbb-6ef5-4123-9ac2-ea79b95a0e14/id-preview-6e09ef6e--be9d25c1-5a4b-40eb-8a13-57bad44bfc13.lovable.app-1777511076278.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Mono:wght@400;500&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Aplica el tema guardado antes del primer pintado (sin destello) */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA_INICIAL }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  useSupabaseKeepAlive();

  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Catálogos (cursos, bloques, docentes…) cambian poco: se evita
        // volver a pedirlos en cada navegación o al volver a la pestaña.
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  }));

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <CachePorUsuario />
        <TemaSegunUsuario>
          <AuthGate />
          <ToasterConTema />
        </TemaSegunUsuario>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/**
 * La caché de React Query pertenece a un solo usuario: al cerrar sesión o al entrar otra persona
 * en la misma pestaña se vacía, para que ninguna pantalla muestre datos del usuario anterior
 * (varias claves no incluyen el usuario y RLS filtra por quien consulta).
 */
function CachePorUsuario() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const anterior = useRef<string | null | undefined>(undefined);
  const actual = user?.id ?? null;
  useEffect(() => {
    if (anterior.current !== undefined && anterior.current !== null && anterior.current !== actual) {
      queryClient.clear();
    }
    anterior.current = actual;
  }, [actual, queryClient]);
  return null;
}

/** Familias y portales públicos: siempre tema claro. Personal: su preferencia. */
function TemaSegunUsuario({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { data: roles = [] } = useUserRoles();
  const forzarClaro = !user || rutaSiempreClara(pathname) || esFamilia(roles);
  return <ProveedorTema forzarClaro={forzarClaro}>{children}</ProveedorTema>;
}

function ToasterConTema() {
  const { efectivo } = useTema();
  return <Toaster position="top-right" richColors theme={efectivo === "oscuro" ? "dark" : "light"} />;
}

function AuthGate() {
  const { user, loading, enRecuperacion } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Si Supabase redirige al Site URL (/) en vez de /restablecer-clave con un enlace de recuperación
  // (p. ej. #access_token=...&type=recovery o ?token_hash=...&type=recovery), llevamos al usuario
  // automáticamente al formulario de nueva contraseña preservando los parámetros del enlace.
  useEffect(() => {
    if (typeof window === "undefined" || location.pathname === "/restablecer-clave") return;
    const params = extraerParametrosRecuperacion(window.location.hash, window.location.search);
    if (params.esRecuperacionEnUrl) {
      window.location.replace(
        `/restablecer-clave${window.location.search}${window.location.hash}`,
      );
      return;
    }
    if (enRecuperacion) {
      navigate({ to: "/restablecer-clave", replace: true });
    }
  }, [location.pathname, enRecuperacion, navigate]);

  // Inscripción docente y restablecimiento de clave: no esperan el cargador global de AuthGate,
  // así la página lee #access_token / ?token_hash / ?code / #error antes de que supabase-js limpie la URL.
  if (location.pathname.startsWith("/unirse/") || location.pathname === "/restablecer-clave") {
    return (
      <ErrorBoundary>
        <Outlet />
      </ErrorBoundary>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-sm text-muted-foreground">Cargando…</p>
        </div>
      </div>
    );
  }

  // Public routes (no auth required to render)
  const path = location.pathname;
  const isPublic =
    path === "/" ||
    path === "/login" ||
    path === "/register" ||
    path === "/admin/login" ||
    path === "/apoderados/login" ||
    path === "/restablecer-clave" ||
    path === "/recuperar-clave" ||
    path.startsWith("/c/") ||
    path.startsWith("/invitacion/") ||
    path.startsWith("/unirse/");

  if (isPublic) {
    return (
      <ErrorBoundary>
        <Outlet />
      </ErrorBoundary>
    );
  }

  if (!user) {
    if (typeof window !== "undefined") {
      if (path === "/intranet" || path.startsWith("/apoderados")) {
        window.location.href = "/apoderados/login";
      } else {
        window.location.href = "/login";
      }
    }
    return null;
  }

  return (
    <AppShell>
      <ErrorBoundary>
        <Outlet />
      </ErrorBoundary>
    </AppShell>
  );
}
