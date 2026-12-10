// Permisos del usuario en Matrícula. Los decide la base de datos (public.mis_permisos_matricula);
// la pantalla solo los usa para mostrar u ocultar acciones. Cada RPC vuelve a validarlos.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { leerPermisos, SIN_PERMISOS, type PermisosMatricula } from "@/lib/matricula-revision";

export function usePermisosMatricula() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id ?? null;
  const q = useQuery({
    queryKey: ["permisos-matricula", colegioId],
    enabled: !!colegioId,
    staleTime: 60_000,
    queryFn: async (): Promise<PermisosMatricula> => {
      const { data, error } = await supabase.rpc("mis_permisos_matricula", {
        p_colegio_id: colegioId!,
      });
      if (error) throw error;
      return leerPermisos(data);
    },
  });
  return { permisos: q.data ?? SIN_PERMISOS, cargando: q.isLoading, colegioId };
}
