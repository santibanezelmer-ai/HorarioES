// Buscador global: navega a cualquier módulo que el usuario pueda abrir (Ctrl/⌘ + K).
// Solo lista rutas permitidas por sus roles; no consulta ni expone datos.
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { rutasVisibles } from "@/lib/navegacion";
import type { AppRole } from "@/lib/roles";

export function BuscadorGlobal({
  roles,
  compacto = false,
}: {
  roles: AppRole[];
  compacto?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const navigate = useNavigate();
  const rutas = rutasVisibles(roles);
  const grupos = [...new Set(rutas.map((r) => r.grupo))];

  useEffect(() => {
    if (compacto) return; // el atajo lo registra solo la instancia de escritorio
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAbierto((v) => !v);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [compacto]);

  return (
    <>
      {compacto ? (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          aria-label="Buscar módulo"
          className="rounded-xl p-2 text-muted-foreground transition hover:bg-surface-3 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="h-5 w-5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex h-10 w-full max-w-md items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 text-left text-[13px] text-muted-foreground transition hover:border-primary/30 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Buscar módulo"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate">Buscar módulos y secciones…</span>
          <kbd className="hidden rounded-md border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground lg:inline">
            Ctrl K
          </kbd>
        </button>
      )}
      <CommandDialog open={abierto} onOpenChange={setAbierto}>
        <CommandInput placeholder="Escribe el nombre de un módulo o sección…" />
        <CommandList>
          <CommandEmpty>No hay módulos con ese nombre entre los que puedes abrir.</CommandEmpty>
          {grupos.map((g) => (
            <CommandGroup key={g} heading={g}>
              {rutas
                .filter((r) => r.grupo === g)
                .map((r) => (
                  <CommandItem
                    key={r.to}
                    value={`${r.label} ${r.seccion ?? ""} ${r.grupo}`}
                    onSelect={() => {
                      setAbierto(false);
                      navigate({ to: r.to });
                    }}
                  >
                    <span className="font-medium">{r.label}</span>
                    {r.seccion && (
                      <span className="ml-2 text-xs text-muted-foreground">{r.seccion}</span>
                    )}
                  </CommandItem>
                ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
