// Constantes compartidas entre cliente y servidor para documentos de matrícula (v7).
export const MIMES_PERMITIDOS = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
] as const;
export type MimePermitido = (typeof MIMES_PERMITIDOS)[number];
export const TAMANO_MAXIMO_DOCUMENTO = 10_485_760; // 10 MB, igual que el bucket
