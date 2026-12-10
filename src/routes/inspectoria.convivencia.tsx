import { createFileRoute, redirect } from "@tanstack/react-router";

// Ruta anterior de Anotaciones y convivencia: se conserva para enlaces y marcadores guardados.
export const Route = createFileRoute("/inspectoria/convivencia")({
  beforeLoad: () => {
    throw redirect({ to: "/convivencia", replace: true });
  },
  component: () => null,
});
