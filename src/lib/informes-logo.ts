// Logo institucional para los informes: es el mismo recurso del colegio (colegios.logo_url) que
// usan la barra lateral y la impresión de horarios. No se usa ni se crea otro logo.
// Se convierte a PNG en el navegador (react-pdf no acepta SVG ni WebP) conservando su tamaño
// natural y sus proporciones.
import type { LogoPdf } from "@/components/informes/FichaInformePdf";

const LADO_MAXIMO = 1600; // px: calidad de impresión sin inflar el PDF

function cargarImagen(src: string, cors: boolean): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error("No se pudo cargar el logo"));
    img.src = src;
  });
}

export async function cargarLogoParaPdf(url: string | null | undefined): Promise<LogoPdf | null> {
  if (!url) return null;
  let objeto: string | null = null;
  try {
    let img: HTMLImageElement;
    try {
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
      if (!res.ok) throw new Error(String(res.status));
      objeto = URL.createObjectURL(await res.blob());
      img = await cargarImagen(objeto, false);
    } catch {
      img = await cargarImagen(url, true);
    }
    const ancho = img.naturalWidth || img.width;
    const alto = img.naturalHeight || img.height;
    if (!ancho || !alto) return null;
    const escala = Math.min(1, LADO_MAXIMO / Math.max(ancho, alto));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(ancho * escala);
    canvas.height = Math.round(alto * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { src: canvas.toDataURL("image/png"), ancho: canvas.width, alto: canvas.height };
  } catch {
    return null;
  } finally {
    if (objeto) URL.revokeObjectURL(objeto);
  }
}
