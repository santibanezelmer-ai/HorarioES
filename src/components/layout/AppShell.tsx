// Estructura principal autenticada: navegación lateral, cabecera, contenido y (para familias)
// barra inferior móvil. Solo presentación: no cambia autenticación, roles ni rutas.
import { Link, useLocation } from "@tanstack/react-router";
import { FolderOpen, Home, Megaphone, Menu, MoreHorizontal } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { primaryRole, ROLE_LABEL, type AppRole } from "@/lib/roles";
import { ubicacionActual } from "@/lib/navegacion";
import { useColegioActual } from "@/lib/use-colegio-actual";
import { cn } from "@/lib/utils";
import { AppSidebar, NavegacionLateral, type DatosSidebar } from "@/components/AppSidebar";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Breadcrumbs } from "@/components/institucional/Breadcrumbs";
import { NotificationBell } from "@/components/institucional/NotificationBell";
import { UserMenu } from "@/components/institucional/UserMenu";
import { BuscadorGlobal } from "./BuscadorGlobal";

const PERSONAL: AppRole[] = [
  "superadmin",
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "docente",
  "editor",
  "viewer",
];
/** Roles que ya veían las notificaciones operativas en el dashboard anterior. */
const CON_NOTIFICACIONES: AppRole[] = [
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "editor",
  "viewer",
];

/** Familia: solo rol apoderado (portal con tema claro y barra inferior móvil). */
export function esFamilia(roles: AppRole[]) {
  return roles.includes("apoderado") && !roles.some((r) => PERSONAL.includes(r));
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { profile, user, signOut } = useAuth();
  const { data: roles = [], isLoading: rolesCargando } = useUserRoles();
  const { data: colegio } = useColegioActual();
  const [menuMovil, setMenuMovil] = useState(false);

  useEffect(() => setMenuMovil(false), [pathname]);

  const rol = primaryRole(roles);
  const familia = !rolesCargando && esFamilia(roles);
  const nombre = profile?.display_name || user?.email || "Usuario";
  const ubicacion = ubicacionActual(pathname);
  const titulo = ubicacion?.pagina ?? (pathname === "/dashboard" ? "Dashboard" : "HorarioES");
  const IconoModulo = ubicacion?.icon;

  const datos: DatosSidebar = {
    roles,
    rolesCargando,
    rolEtiqueta: ROLE_LABEL[rol],
    nombre,
    correo: user?.email,
    avatarUrl: profile?.avatar_url,
    colegio: colegio ?? null,
    onCerrarSesion: () => void signOut(),
  };
  const puedeAjustes = roles.some((r) => ["admin", "superadmin", "direccion"].includes(r));
  const verNotificaciones =
    !!profile?.colegio_id && roles.some((r) => CON_NOTIFICACIONES.includes(r));

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <AppSidebar datos={datos} />

      {/* Menú móvil */}
      <Sheet open={menuMovil} onOpenChange={setMenuMovil}>
        <SheetContent
          side="left"
          className="w-[300px] max-w-[85vw] border-0 p-0 [&>button]:text-white"
        >
          <SheetTitle className="sr-only">Navegación principal</SheetTitle>
          <TooltipProvider>
            <NavegacionLateral datos={datos} onNavegar={() => setMenuMovil(false)} />
          </TooltipProvider>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Cabecera */}
        <header className="no-print sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-surface/90 px-3 backdrop-blur-md sm:px-6">
          <button
            type="button"
            onClick={() => setMenuMovil(true)}
            aria-label="Abrir menú de navegación"
            className="rounded-xl p-2 text-muted-foreground transition hover:bg-surface-3 hover:text-foreground md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            {IconoModulo && (
              <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary sm:flex">
                <IconoModulo className="h-[18px] w-[18px]" />
              </span>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold text-foreground sm:text-[15px]">
                {titulo}
              </div>
              <div className="hidden sm:block">
                <Breadcrumbs colegio={colegio?.nombre} />
              </div>
            </div>
          </div>

          {!familia && !rolesCargando && (
            <div className="hidden flex-1 justify-center lg:flex">
              <BuscadorGlobal roles={roles} />
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {!familia && !rolesCargando && (
              <div className="lg:hidden">
                <BuscadorGlobal roles={roles} compacto />
              </div>
            )}
            {colegio?.nombre && (
              <span
                className="hidden max-w-[220px] truncate rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-bold text-foreground xl:inline-block"
                title="Colegio"
              >
                {colegio.nombre}
              </span>
            )}
            {verNotificaciones && <NotificationBell />}
            <UserMenu
              nombre={nombre}
              correo={user?.email}
              avatarUrl={profile?.avatar_url}
              rol={rolesCargando ? "…" : ROLE_LABEL[rol]}
              colegio={colegio?.nombre}
              puedeAjustes={puedeAjustes}
              onCerrarSesion={() => void signOut()}
            />
          </div>
        </header>

        <main className={cn("flex-1 overflow-y-auto", familia && "pb-20 md:pb-0")}>
          <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</div>
        </main>

        {familia && <BarraInferiorFamilia onMas={() => setMenuMovil(true)} />}
      </div>
    </div>
  );
}

/** Barra inferior para familias en teléfonos: solo destinos que ya existen. */
function BarraInferiorFamilia({ onMas }: { onMas: () => void }) {
  const { pathname, searchStr } = useLocation();
  const seccion = new URLSearchParams(searchStr).get("seccion");
  const enIntranet = pathname === "/intranet";
  const item =
    "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition";
  const activo = "text-primary";
  const inactivo = "text-muted-foreground";
  return (
    <nav
      aria-label="Navegación de familias"
      className="no-print pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-surface/95 backdrop-blur-md md:hidden"
    >
      <Link to="/intranet" className={cn(item, enIntranet && !seccion ? activo : inactivo)}>
        <Home className="h-5 w-5" /> Inicio
      </Link>
      <Link
        to="/intranet"
        search={{ seccion: "comunicados" }}
        className={cn(item, enIntranet && seccion === "comunicados" ? activo : inactivo)}
      >
        <Megaphone className="h-5 w-5" /> Comunicados
      </Link>
      <Link
        to="/intranet"
        search={{ seccion: "documentos" }}
        className={cn(item, enIntranet && seccion === "documentos" ? activo : inactivo)}
      >
        <FolderOpen className="h-5 w-5" /> Documentos
      </Link>
      <button type="button" onClick={onMas} className={cn(item, inactivo)}>
        <MoreHorizontal className="h-5 w-5" /> Más
      </button>
    </nav>
  );
}
