// Migas de pan de la ruta actual, derivadas de la navegación institucional.
// Versión compacta: solo sección y página (el colegio ya aparece en la cabecera), sin
// truncar texto. La cabecera las oculta en pantallas donde no caben completas.
import { useLocation } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { ubicacionActual } from "@/lib/navegacion";

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const u = ubicacionActual(pathname);
  if (!u || pathname === "/dashboard") return null;
  // Con sección (p. ej. Horarios › Generar horarios); sin ella, grupo › página.
  const partes = [u.seccion ?? u.grupo, u.pagina].filter(
    (p, i, a): p is string => !!p && a.indexOf(p) === i,
  );
  return (
    <nav
      aria-label="Ruta de navegación"
      className="flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground"
    >
      {partes.map((p, i) => (
        <span key={p} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-60" aria-hidden />}
          <span
            className={i === partes.length - 1 ? "font-semibold text-primary" : undefined}
            aria-current={i === partes.length - 1 ? "page" : undefined}
          >
            {p}
          </span>
        </span>
      ))}
    </nav>
  );
}
