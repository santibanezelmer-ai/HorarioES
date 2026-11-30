// Doble de "@tanstack/react-start/server": registra el estado HTTP fijado por el código.
export const respuesta: { status: number | null; request: Request } = {
  status: null,
  request: new Request("https://test.local/"),
};
export function setResponseStatus(code?: number) {
  respuesta.status = code ?? null;
}
export function getRequest(): Request {
  return respuesta.request;
}
