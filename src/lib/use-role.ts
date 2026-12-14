import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export type AppRole =
  | "admin"
  | "utp"
  | "editor"
  | "viewer"
  | "docente"
  | "apoderado" // rol derivado en la interfaz; no existe en la base (ver useUserRoles)
  | "superadmin"
  | "direccion"
  | "inspectoria";

const PRIVILEGED: AppRole[] = ["admin", "utp", "editor", "viewer", "direccion", "inspectoria", "superadmin"];

export function useUserRoles() {
  const { user, profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const userId = user?.id;

  return useQuery({
    queryKey: ["user-roles", userId, colegioId],
    enabled: !!userId,
    staleTime: 5 * 60_000, // los roles cambian rara vez; se invalidan al cambiar de usuario
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role, colegio_id")
        .eq("user_id", userId!);
      if (error) throw error;
      const roles = (data ?? []).map((r) => r.role as AppRole);
      // «apoderado» no es un valor de la base (enum app_role): la familia se reconoce por la
      // regla C1 (viewer cuyo correo coincide con una matrícula o la ficha del pupilo). Se
      // consulta a la base para que el portal de familias coincida exactamente con la RLS.
      if (!roles.some((r) => r !== "viewer")) {
        const { data: familia } = await (supabase.rpc as unknown as (
          fn: "soy_familia",
        ) => Promise<{ data: boolean | null }>)("soy_familia");
        if (familia === true) roles.push("apoderado");
      }
      return roles;
    },
  });
}

export function useIsDocenteOnly() {
  const { data: roles = [], isLoading } = useUserRoles();
  const privileged = roles.some((r) => PRIVILEGED.includes(r));
  const isDocente = roles.includes("docente");
  return { isDocenteOnly: isDocente && !privileged, isLoading, roles };
}
