// Datos del colegio del usuario: contexto (nombre y logo) y slug del portal público. Solo lectura, bajo RLS.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export interface ColegioActual {
  id: string;
  nombre: string;
  logo_url: string | null;
  slug: string | null;
}

export function useColegioActual() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  return useQuery({
    queryKey: ["colegio-actual", colegioId],
    enabled: !!colegioId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ColegioActual | null> => {
      const { data, error } = await supabase
        .from("colegios")
        .select("id, nombre, logo_url, slug")
        .eq("id", colegioId!)
        .maybeSingle();
      if (error) throw error;
      return (data as ColegioActual | null) ?? null;
    },
  });
}
