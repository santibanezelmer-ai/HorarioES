// Menú del usuario: identidad, rol, colegio, tema (solo personal), cambio de contraseña, ajustes y cierre de sesión.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, KeyRound, LogOut, Moon, Settings, Sun, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTema } from "@/lib/tema";
import { Avatar } from "./Avatar";
import { CambiarContrasenaDialog } from "./CambiarContrasenaDialog";

interface Props {
  nombre: string;
  correo?: string | null;
  avatarUrl?: string | null;
  rol: string;
  colegio?: string | null;
  puedeAjustes: boolean;
  onCerrarSesion: () => void;
}

export function UserMenu({
  nombre,
  correo,
  avatarUrl,
  rol,
  colegio,
  puedeAjustes,
  onCerrarSesion,
}: Props) {
  const { efectivo, puedeCambiar, cambiar } = useTema();
  const [cambiarClaveAbierto, setCambiarClaveAbierto] = useState(false);
  return (
    <>
      <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-xl p-1 pr-2 transition hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Menú de usuario"
        >
          <Avatar nombre={nombre} url={avatarUrl} className="h-8 w-8" />
          <span className="hidden text-left lg:block">
            <span className="block max-w-[160px] truncate text-xs font-bold text-foreground">
              {nombre}
            </span>
            <span className="block text-[10px] font-semibold text-primary">{rol}</span>
          </span>
          <ChevronDown className="hidden h-4 w-4 text-muted-foreground sm:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
        <DropdownMenuLabel className="px-2 py-2">
          <div className="truncate text-sm font-bold">{nombre}</div>
          {correo && (
            <div className="truncate text-xs font-normal text-muted-foreground">{correo}</div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1">
            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-primary">
              {rol}
            </span>
            {colegio && (
              <span className="max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {colegio}
              </span>
            )}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {puedeCambiar && (
          <DropdownMenuItem
            onSelect={() => cambiar(efectivo === "oscuro" ? "claro" : "oscuro")}
            className="gap-2 rounded-lg"
          >
            {efectivo === "oscuro" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {efectivo === "oscuro" ? "Usar tema claro" : "Usar tema oscuro"}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => setCambiarClaveAbierto(true)}
          className="gap-2 rounded-lg"
        >
          <KeyRound className="h-4 w-4" /> Cambiar contraseña
        </DropdownMenuItem>
        {puedeAjustes ? (
          <DropdownMenuItem asChild className="gap-2 rounded-lg">
            <Link to="/ajustes">
              <Settings className="h-4 w-4" /> Ajustes y perfil
            </Link>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild className="gap-2 rounded-lg">
            <Link to="/ajustes">
              <User className="h-4 w-4" /> Mi perfil
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={onCerrarSesion}
          className="gap-2 rounded-lg text-destructive focus:text-destructive"
        >
          <LogOut className="h-4 w-4" /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
      </DropdownMenu>

      <CambiarContrasenaDialog
        open={cambiarClaveAbierto}
        onClose={() => setCambiarClaveAbierto(false)}
      />
    </>
  );
}
