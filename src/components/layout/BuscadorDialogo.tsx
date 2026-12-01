// Diálogo del buscador global (cmdk). Se carga de forma diferida la primera vez que se abre,
// para no incluir cmdk en el paquete inicial. Solo lista rutas permitidas por los roles.
import { useNavigate } from "@tanstack/react-router";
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

export default function BuscadorDialogo({
  roles,
  abierto,
  setAbierto,
}: {
  roles: AppRole[];
  abierto: boolean;
  setAbierto: (v: boolean) => void;
}) {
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

  const ir = (to: string) => {
    setAbierto(false);
    navigate({ to });
  };

  return (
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
