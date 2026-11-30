// Confirmación accesible para acciones importantes (reemplaza window.confirm).
// Uso: const { confirmar, dialogo } = useConfirmacion();
//      if (await confirmar({ titulo: "¿Eliminar…?", accion: "Eliminar", peligro: true })) …;
//      …y renderizar {dialogo} una vez en el componente.
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Opciones {
  titulo: string;
  descripcion?: string;
  accion?: string;
  peligro?: boolean;
}

export function useConfirmacion(): {
  confirmar: (o: Opciones) => Promise<boolean>;
  dialogo: ReactNode;
} {
  const [opciones, setOpciones] = useState<Opciones | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirmar = useCallback((o: Opciones) => {
    setOpciones(o);
    return new Promise<boolean>((res) => {
      resolver.current = res;
    });
  }, []);

  const cerrar = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpciones(null);
  };

  const dialogo = (
    <AlertDialog open={!!opciones} onOpenChange={(abierto) => !abierto && cerrar(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{opciones?.titulo}</AlertDialogTitle>
          <AlertDialogDescription>
            {opciones?.descripcion ?? "Esta acción no se puede deshacer."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => cerrar(false)}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => cerrar(true)}
            className={
              opciones?.peligro
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : undefined
            }
          >
            {opciones?.accion ?? "Confirmar"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmar, dialogo };
}
