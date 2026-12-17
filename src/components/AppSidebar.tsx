// Navegación lateral institucional (azul marino con acento petróleo, inspirada en intranet_escuela).
// Los enlaces provienen de navegacionVisible(): mismos permisos que el menú anterior.
import { Link, useLocation } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, ChevronRight, KeyRound, LogOut } from "lucide-react";
import { CambiarContrasenaDialog } from "@/components/institucional/CambiarContrasenaDialog";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { navegacionVisible, rutaActiva, type EntradaVisible } from "@/lib/navegacion";
import type { AppRole } from "@/lib/roles";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/institucional/Avatar";

export interface DatosSidebar {
  roles: AppRole[];
  rolesCargando: boolean;
  rolEtiqueta: string;
  nombre: string;
  correo?: string | null;
  avatarUrl?: string | null;
  colegio?: { nombre: string; logo_url: string | null } | null;
  onCerrarSesion: () => void;
}

const CLAVE_COLAPSADO = "horarioes-sidebar-collapsed";

function iniciales(nombre: string) {
  return (
    nombre
      .split(/\s+/)
      .filter((p) => p.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(p))
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "HE"
  );
}

/** Contenido de la navegación (lo usan el aside de escritorio y el menú móvil). */
export function NavegacionLateral({
  datos,
  colapsado = false,
  onNavegar,
  onColapsar,
}: {
  datos: DatosSidebar;
  colapsado?: boolean;
  onNavegar?: () => void;
  onColapsar?: () => void;
}) {
  const { pathname } = useLocation();
  const grupos = datos.rolesCargando ? [] : navegacionVisible(datos.roles);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [cambiarClaveAbierto, setCambiarClaveAbierto] = useState(false);

  const estaAbierto = (e: EntradaVisible) =>
    abiertos[e.id] ?? !!e.hijos?.some((h) => rutaActiva(pathname, h.to));
  const activa = (e: EntradaVisible) =>
    e.to ? rutaActiva(pathname, e.to) : !!e.hijos?.some((h) => rutaActiva(pathname, h.to));
  const hijoActivo = (to: string, hermanos: { to: string }[]) =>
    rutaActiva(pathname, to) &&
    !hermanos.some((h) => h.to !== to && h.to.length > to.length && rutaActiva(pathname, h.to));

  const nombreColegio = datos.colegio?.nombre ?? "HorarioES";

  return (
    <div className="flex h-full select-none flex-col bg-sidebar text-sidebar-foreground">
      {/* Identidad institucional */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center gap-3 border-b border-sidebar-border bg-black/20 px-4",
          colapsado && "justify-center px-2",
        )}
      >
        <Link
          to="/dashboard"
          onClick={onNavegar}
          className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          title={nombreColegio}
        >
          {datos.colegio?.logo_url ? (
            <img
              src={datos.colegio.logo_url}
              alt=""
              className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-1"
            />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-sidebar-primary to-sky-500 text-sm font-extrabold tracking-wider text-white shadow-lg">
              {iniciales(nombreColegio)}
            </span>
          )}
          {!colapsado && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-bold text-white">{nombreColegio}</span>
              <span className="block truncate text-[11px] font-medium text-sky-400">
                HorarioES · Gestión escolar
              </span>
            </span>
          )}
        </Link>
        {!colapsado && onColapsar && (
          <button
            type="button"
            onClick={onColapsar}
            aria-label="Contraer menú lateral"
            title="Contraer menú lateral"
            className="ml-auto hidden rounded-lg p-1.5 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-white md:block"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Rol activo */}
      {!colapsado && (
        <div className="flex items-center gap-2 border-b border-sidebar-primary/40 bg-sidebar-primary/30 px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
          <span className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-sky-300">
              Rol activo
            </span>
            <span className="block truncate text-xs font-semibold text-white">
              {datos.rolesCargando ? "Cargando…" : datos.rolEtiqueta}
            </span>
          </span>
        </div>
      )}

      {/* Navegación por áreas */}
      <nav
        aria-label="Navegación principal"
        className={cn("flex-1 space-y-5 overflow-y-auto py-4", colapsado ? "px-2" : "px-3")}
      >
        {datos.rolesCargando && (
          <div className="space-y-2 px-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-9 animate-pulse rounded-xl bg-sidebar-accent/70" />
            ))}
          </div>
        )}
        {grupos.map((g) => (
          <div key={g.id}>
            {colapsado ? (
              <div className="mx-2 mb-2 border-t border-sidebar-border first:hidden" />
            ) : (
              <div className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-sidebar-muted">
                {g.label}
              </div>
            )}
            <div className="space-y-0.5">
              {g.entradas.map((e) => {
                const Icon = e.icon;
                const esActiva = activa(e);
                const claseItem = cn(
                  "group relative flex w-full items-center gap-3 rounded-xl text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  colapsado ? "h-10 justify-center" : "px-3 py-2.5",
                  esActiva && (e.to || colapsado)
                    ? "bg-sidebar-primary text-white shadow-md shadow-black/20"
                    : esActiva
                      ? "bg-sidebar-accent text-white"
                      : "text-slate-300 hover:bg-sidebar-accent hover:text-white",
                );
                const icono = (
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      esActiva ? "text-sky-300" : "text-sidebar-muted group-hover:text-slate-200",
                    )}
                  />
                );

                // Compacto
                if (colapsado) {
                  if (e.hijos) {
                    return (
                      <DropdownMenu key={e.id}>
                        <Tooltip delayDuration={150}>
                          <TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                              <button type="button" aria-label={e.label} className={claseItem}>
                                {icono}
                              </button>
                            </DropdownMenuTrigger>
                          </TooltipTrigger>
                          <TooltipContent side="right">{e.label}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent
                          side="right"
                          align="start"
                          sideOffset={10}
                          className="w-56 rounded-xl"
                        >
                          <DropdownMenuLabel className="text-xs">{e.label}</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {e.hijos.map((h) => (
                            <DropdownMenuItem key={h.to} asChild className="rounded-lg text-xs">
                              <Link to={h.to} onClick={onNavegar}>
                                {h.label}
                              </Link>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    );
                  }
                  return (
                    <Tooltip key={e.id} delayDuration={150}>
                      <TooltipTrigger asChild>
                        <Link
                          to={e.to!}
                          onClick={onNavegar}
                          aria-label={e.label}
                          className={claseItem}
                        >
                          {icono}
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="right">{e.label}</TooltipContent>
                    </Tooltip>
                  );
                }

                // Expandido sin hijos
                if (!e.hijos) {
                  return (
                    <Link
                      key={e.id}
                      to={e.to!}
                      onClick={onNavegar}
                      className={claseItem}
                      aria-current={esActiva ? "page" : undefined}
                    >
                      {icono}
                      <span className="flex-1 truncate">{e.label}</span>
                      {e.insignia && (
                        <span className="rounded-full bg-rose-500/80 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          {e.insignia}
                        </span>
                      )}
                    </Link>
                  );
                }

                // Expandido con hijos
                const abierto = estaAbierto(e);
                return (
                  <div key={e.id}>
                    <button
                      type="button"
                      onClick={() => setAbiertos((p) => ({ ...p, [e.id]: !abierto }))}
                      aria-expanded={abierto}
                      className={claseItem}
                    >
                      {icono}
                      <span className="flex-1 truncate text-left">{e.label}</span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 text-sidebar-muted transition-transform",
                          abierto && "rotate-180",
                        )}
                      />
                    </button>
                    {abierto && (
                      <div className="my-1 ml-5 space-y-0.5 border-l border-sidebar-border pl-3">
                        {e.hijos.map((h) => {
                          const act = hijoActivo(h.to, e.hijos!);
                          return (
                            <Link
                              key={h.to}
                              to={h.to}
                              onClick={onNavegar}
                              aria-current={act ? "page" : undefined}
                              className={cn(
                                "block truncate rounded-lg px-3 py-2 text-[12.5px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                                act
                                  ? "bg-sidebar-primary font-semibold text-white"
                                  : "text-slate-400 hover:bg-sidebar-accent hover:text-white",
                              )}
                            >
                              {h.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Usuario */}
      <div
        className={cn(
          "shrink-0 border-t border-sidebar-border bg-black/25 p-3",
          colapsado && "flex flex-col items-center gap-2 p-2",
        )}
      >
        {colapsado ? (
          <>
            <Tooltip delayDuration={150}>
              <TooltipTrigger asChild>
                <span>
                  <Avatar nombre={datos.nombre} url={datos.avatarUrl} className="h-9 w-9" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="right">
                <div className="font-semibold">{datos.nombre}</div>
                <div className="text-[10px] opacity-80">{datos.rolEtiqueta}</div>
              </TooltipContent>
            </Tooltip>
            <button
              type="button"
              onClick={() => setCambiarClaveAbierto(true)}
              aria-label="Cambiar contraseña"
              title="Cambiar contraseña"
              className="rounded-lg p-2 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-white"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={datos.onCerrarSesion}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="rounded-lg p-2 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
            {onColapsar && (
              <button
                type="button"
                onClick={onColapsar}
                aria-label="Expandir menú lateral"
                title="Expandir menú lateral"
                className="rounded-lg p-2 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </>
        ) : (
          <div className="flex items-center gap-3">
            <Avatar nombre={datos.nombre} url={datos.avatarUrl} className="h-9 w-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-white">{datos.nombre}</div>
              {datos.correo && (
                <div className="truncate text-[10px] text-sidebar-muted">{datos.correo}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCambiarClaveAbierto(true)}
              aria-label="Cambiar contraseña"
              title="Cambiar contraseña"
              className="rounded-lg p-1.5 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-white"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={datos.onCerrarSesion}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="rounded-lg p-1.5 text-sidebar-muted transition hover:bg-sidebar-accent hover:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <CambiarContrasenaDialog
        open={cambiarClaveAbierto}
        onClose={() => setCambiarClaveAbierto(false)}
      />
    </div>
  );
}

/** Aside de escritorio con modo compacto persistente. */
export function AppSidebar({ datos }: { datos: DatosSidebar }) {
  const [colapsado, setColapsado] = useState(false);
  useEffect(() => {
    try {
      setColapsado(localStorage.getItem(CLAVE_COLAPSADO) === "true");
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  const alternar = () =>
    setColapsado((v) => {
      try {
        localStorage.setItem(CLAVE_COLAPSADO, String(!v));
      } catch {
        /* sin almacenamiento */
      }
      return !v;
    });
  return (
    <TooltipProvider>
      <aside
        className={cn(
          "no-print hidden h-screen shrink-0 border-r border-sidebar-border transition-[width] duration-200 md:block",
          colapsado ? "w-[72px]" : "w-72",
        )}
      >
        <NavegacionLateral datos={datos} colapsado={colapsado} onColapsar={alternar} />
      </aside>
    </TooltipProvider>
  );
}
