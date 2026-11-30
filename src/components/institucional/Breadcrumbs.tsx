// Migas de pan de la ruta actual, derivadas de la navegación institucional.
import { Link, useLocation } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { ubicacionActual } from "@/lib/navegacion";

export function Breadcrumbs({ colegio }: { colegio?: string | null }) {
  const { pathname } = useLocation();
  const u = ubicacionActual(pathname);
  if (!u || pathname === "/dashboard") return null;
  const partes = [u.grupo, u.seccion, u.pagina].filter(
    (p, i, a): p is string => !!p && a.indexOf(p) === i,
  );
  return (
    <nav
      aria-label="Ruta de navegación"
      className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground"
    >
      <Link to="/dashboard" className="truncate font-medium hover:text-primary">
        {colegio || "Inicio"}
      </Link>
      {partes.map((p, i) => (
        <span key={p} className="flex min-w-0 items-center gap-1">
          <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
          <span
            className={i === partes.length - 1 ? "truncate font-semibold text-primary" : "truncate"}
          >
            {p}
          </span>
        </span>
      ))}
    </nav>
  );
}
