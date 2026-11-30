// Buscador global: navega a cualquier módulo que el usuario pueda abrir (Ctrl/⌘ + K).
// Solo lista rutas permitidas por sus roles; no consulta ni expone datos.
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { puntuarBusqueda, rutasVisibles } from "@/lib/navegacion";
import type { AppRole } from "@/lib/roles";

export function BuscadorGlobal({
  roles,
  compacto = false,
}: {
  roles: AppRole[];
  compacto?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [consulta, setConsulta] = useState("");
  const navigate = useNavigate();
  // Solo rutas permitidas por los roles; el orden por relevancia no amplía permisos.
  const rutas = useMemo(() => rutasVisibles(roles), [roles]);
  const resultados = useMemo(
    () =>
      rutas
        .map((r, i) => ({ r, i, p: puntuarBusqueda(r, consulta) }))
        .filter((x) => x.p > 0)
        .sort((a, b) => b.p - a.p || a.i - b.i)
        .map((x) => x.r),
    [rutas, consulta],
  );
  const grupos = [...new Set(resultados.map((r) => r.grupo))];
  const conConsulta = consulta.trim().length > 0;

  useEffect(() => {
    if (!abierto) setConsulta("");
  }, [abierto]);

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

  const ir = (to: string) => {
    setAbierto(false);
    navigate({ to });
  };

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
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="overflow-hidden p-0">
          <DialogTitle className="sr-only">Buscar módulos y secciones</DialogTitle>
          <DialogDescription className="sr-only">
            Escribe para filtrar los módulos que puedes abrir y presiona Enter para ir.
          </DialogDescription>
          <Command
            shouldFilter={false}
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3"
          >
            <CommandInput
              value={consulta}
              onValueChange={setConsulta}
              placeholder="Escribe el nombre de un módulo o sección…"
            />
            <CommandList>
              <CommandEmpty>No hay módulos con ese nombre entre los que puedes abrir.</CommandEmpty>
              {conConsulta ? (
                // Con búsqueda: una sola lista ordenada por relevancia (exactas primero)
                <CommandGroup heading="Resultados">
                  {resultados.map((r) => (
                    <ItemRuta key={r.to} r={r} conGrupo onIr={() => ir(r.to)} />
                  ))}
                </CommandGroup>
              ) : (
                grupos.map((g) => (
                  <CommandGroup key={g} heading={g}>
                    {resultados
                      .filter((r) => r.grupo === g)
                      .map((r) => (
                        <ItemRuta key={r.to} r={r} onIr={() => ir(r.to)} />
                      ))}
                  </CommandGroup>
                ))
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ItemRuta({
  r,
  conGrupo = false,
  onIr,
}: {
  r: { to: string; label: string; seccion?: string; grupo: string };
  conGrupo?: boolean;
  onIr: () => void;
}) {
  const contexto = [conGrupo ? r.grupo : null, r.seccion].filter(Boolean).join(" · ");
  return (
    <CommandItem value={r.to} onSelect={onIr}>
      <span className="font-medium">{r.label}</span>
      {contexto && <span className="ml-2 text-xs text-muted-foreground">{contexto}</span>}
    </CommandItem>
  );
}
