import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { syncAndGetMyDocente } from "@/lib/docentes.functions";

export interface MyDocente {
  id: string;
  nombre: string;
  color: string;
}

export function useMyDocente() {
  const { user, profile, session } = useAuth();
  const colegioId = profile?.colegio_id;
  const userId = user?.id;
  const accessToken = session?.access_token;

  return useQuery({
    queryKey: ["my-docente", userId, colegioId],
    enabled: !!userId && !!colegioId,
    staleTime: 60_000,
    queryFn: async () => {
      // 1. Intento directo por user_id
      const { data, error } = await supabase
        .from("docentes")
        .select("id, nombre, color")
        .eq("colegio_id", colegioId!)
        .eq("user_id", userId!)
        .maybeSingle();

      if (error) throw error;
      if (data) return data as MyDocente;

      // 2. Si no está vinculado aún y tenemos sesión activa, auto-vincular
      if (accessToken) {
        try {
          const synced = await syncAndGetMyDocente({
            data: { accessToken, colegioId: colegioId! },
          });
          if (synced) return synced as MyDocente;
        } catch (e) {
          console.warn("syncAndGetMyDocente auto-sync attempt failed:", e);
        }
      }

      return null;
    },
  });
}
