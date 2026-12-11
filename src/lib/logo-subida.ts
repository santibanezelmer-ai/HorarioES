// Prepara en el navegador un logo elegido desde el computador o el celular: lo dibuja en un
// canvas y lo entrega como PNG (con transparencia) de a lo más LADO_MAXIMO px por lado, para que
// la barra lateral, los horarios, los informes y la ficha de matrícula lo usen sin conversiones.
const LADO_MAXIMO = 800;
export const LOGO_TIPOS_ACEPTADOS = "image/png,image/jpeg,image/webp,image/svg+xml,image/heic,image/heif,image/*";
export const LOGO_ARCHIVO_MAX_MB = 15;

export async function logoComoPngBase64(archivo: File): Promise<string> {
  if (!archivo.type.startsWith("image/") && !/\.(png|jpe?g|webp|svg|heic|heif)$/i.test(archivo.name)) {
    throw new Error("Elige una imagen (PNG, JPG, WEBP o SVG).");
  }
  if (archivo.size > LOGO_ARCHIVO_MAX_MB * 1024 * 1024) {
    throw new Error(`La imagen pesa más de ${LOGO_ARCHIVO_MAX_MB} MB.`);
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () =>
        mal(new Error("No se pudo leer la imagen. Prueba con un archivo PNG o JPG."));
      i.src = url;
    });
    let ancho = img.naturalWidth || img.width;
    let alto = img.naturalHeight || img.height;
    if (!ancho || !alto) {
      // SVG sin tamaño propio
      ancho = LADO_MAXIMO;
      alto = LADO_MAXIMO;
    }
    const escala = Math.min(1, LADO_MAXIMO / Math.max(ancho, alto));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(ancho * escala));
    canvas.height = Math.max(1, Math.round(alto * escala));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Tu navegador no permite procesar la imagen.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl.slice(dataUrl.indexOf(",") + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}
