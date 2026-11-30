// Comprobación de la firma de formato (primeros bytes) de los documentos de matrícula (v7).
// Pura y sin dependencias: la usa el servidor (validación definitiva tras descargar el archivo
// completo) y el navegador (aviso temprano antes de subir). El MIME que valida el bucket es el
// declarado por el cliente; esto valida el contenido real.
function empiezaCon(bytes: Uint8Array, firma: number[], desde = 0): boolean {
  if (bytes.length < desde + firma.length) return false;
  return firma.every((b, i) => bytes[desde + i] === b);
}

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const MARCAS_HEIC = ["heic", "heix", "mif1", "msf1", "heim", "heis"];

export function firmaCoincide(bytes: Uint8Array, mime: string): boolean {
  switch (mime) {
    case "application/pdf":
      return empiezaCon(bytes, ascii("%PDF-"));
    case "image/jpeg":
      return empiezaCon(bytes, [0xff, 0xd8, 0xff]);
    case "image/png":
      return empiezaCon(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp":
      return empiezaCon(bytes, ascii("RIFF")) && empiezaCon(bytes, ascii("WEBP"), 8);
    case "image/heic":
      return (
        empiezaCon(bytes, ascii("ftyp"), 4) &&
        MARCAS_HEIC.some((m) => empiezaCon(bytes, ascii(m), 8))
      );
    default:
      return false;
  }
}
