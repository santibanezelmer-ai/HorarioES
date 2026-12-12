import { supabase } from "@/integrations/supabase/client";

/**
 * Archivos de la Intranet (bucket privado «intranet»).
 *
 * Los adjuntos nuevos se guardan como `storage:intranet/<ruta>`; los antiguos como URL pública
 * (`…/storage/v1/object/public/intranet/<ruta>`). En ambos casos se abren con una URL firmada de
 * corta duración, que Storage solo emite si la RLS permite al usuario ver el archivo. Los enlaces
 * externos (escritos a mano) se abren tal cual.
 */
export const PREFIJO_INTRANET = "storage:intranet/";
const PUBLICA = "/storage/v1/object/public/intranet/";
const FIRMADA = "/storage/v1/object/sign/intranet/";
const SEGUNDOS_URL_FIRMADA = 600;

/** Referencia que se guarda en la base para un archivo subido a la Intranet. */
export function referenciaIntranet(ruta: string): string {
  return PREFIJO_INTRANET + ruta;
}

/** Ruta dentro del bucket, o null si el valor es un enlace externo. */
export function rutaIntranet(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (valor.startsWith(PREFIJO_INTRANET)) return valor.slice(PREFIJO_INTRANET.length) || null;
  for (const marca of [PUBLICA, FIRMADA]) {
    const i = valor.indexOf(marca);
    if (i >= 0) {
      const ruta = valor.slice(i + marca.length).split("?")[0];
      try {
        return decodeURIComponent(ruta) || null;
      } catch {
        return ruta || null;
      }
    }
  }
  return null;
}

/** ¿El valor apunta a un archivo descargable (subido o enlace externo)? */
export function tieneArchivo(valor: string | null | undefined): boolean {
  return !!valor && valor !== "#";
}

/**
 * Abre un adjunto. La ventana se abre antes de pedir la URL firmada para que el navegador no la
 * bloquee como emergente.
 */
export async function abrirArchivoIntranet(valor: string): Promise<void> {
  const ruta = rutaIntranet(valor);
  if (!ruta) {
    window.open(valor, "_blank", "noopener,noreferrer");
    return;
  }
  const ventana = window.open("", "_blank");
  const { data, error } = await supabase.storage.from("intranet").createSignedUrl(ruta, SEGUNDOS_URL_FIRMADA);
  if (error || !data?.signedUrl) {
    ventana?.close();
    throw new Error("No tienes acceso a este archivo o ya no está disponible.");
  }
  if (ventana) {
    ventana.opener = null;
    ventana.location.href = data.signedUrl;
  } else {
    window.location.href = data.signedUrl;
  }
}
