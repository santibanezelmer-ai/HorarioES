// Tema visual de HorarioES: claro por defecto, oscuro como alternativa para el personal.
// - La preferencia se guarda en localStorage (solo es una comodidad por navegador).
// - Portales públicos, de apoderados y de estudiantes usan siempre el tema claro.
// - El script SCRIPT_TEMA_INICIAL se inyecta en <head> para aplicar la clase antes de pintar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

export type PreferenciaTema = "claro" | "oscuro";
const CLAVE = "horarioes-tema";

/** Rutas que siempre se muestran en tema claro (portales públicos y familias). */
export function rutaSiempreClara(path: string): boolean {
  return (
    path === "/" ||
    path === "/login" ||
    path === "/register" ||
    path === "/admin/login" ||
    path === "/restablecer-clave" ||
    path === "/recuperar-clave" ||
    path === "/intranet" ||
    path.startsWith("/apoderados") ||
    path.startsWith("/c/") ||
    path.startsWith("/invitacion/") ||
    path.startsWith("/unirse/")
  );
}

/** Se ejecuta antes del primer pintado: evita el destello de tema incorrecto. */
export const SCRIPT_TEMA_INICIAL = `(function(){try{var p=location.pathname;var clara=p==='/'||p==='/login'||p==='/register'||p==='/admin/login'||p==='/restablecer-clave'||p==='/recuperar-clave'||p==='/intranet'||p.indexOf('/apoderados')===0||p.indexOf('/c/')===0||p.indexOf('/invitacion/')===0||p.indexOf('/unirse/')===0;if(!clara&&localStorage.getItem('${CLAVE}')==='oscuro'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

function leerPreferencia(): PreferenciaTema {
  if (typeof window === "undefined") return "claro";
  try {
    return localStorage.getItem(CLAVE) === "oscuro" ? "oscuro" : "claro";
  } catch {
    return "claro";
  }
}

interface ContextoTema {
  /** Preferencia guardada por el usuario. */
  preferencia: PreferenciaTema;
  /** Tema realmente aplicado (puede forzarse a claro). */
  efectivo: PreferenciaTema;
  /** Si el usuario puede cambiar el tema en la vista actual. */
  puedeCambiar: boolean;
  cambiar: (t: PreferenciaTema) => void;
}

const Ctx = createContext<ContextoTema>({
  preferencia: "claro",
  efectivo: "claro",
  puedeCambiar: false,
  cambiar: () => {},
});

/**
 * forzarClaro: true para familias (apoderados/estudiantes) o rutas públicas.
 */
export function ProveedorTema({
  forzarClaro,
  children,
}: {
  forzarClaro: boolean;
  children: ReactNode;
}) {
  const [preferencia, setPreferencia] = useState<PreferenciaTema>(leerPreferencia);
  const efectivo: PreferenciaTema = forzarClaro ? "claro" : preferencia;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", efectivo === "oscuro");
  }, [efectivo]);

  const cambiar = useCallback((t: PreferenciaTema) => {
    setPreferencia(t);
    try {
      localStorage.setItem(CLAVE, t);
    } catch {
      /* almacenamiento no disponible: se aplica solo en esta sesión */
    }
  }, []);

  const valor = useMemo(
    () => ({ preferencia, efectivo, puedeCambiar: !forzarClaro, cambiar }),
    [preferencia, efectivo, forzarClaro, cambiar],
  );
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export const useTema = () => useContext(Ctx);
