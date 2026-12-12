import { describe, expect, mock, test } from "bun:test";

mock.module("@/integrations/supabase/client", () => ({ supabase: {} }));
const { rutaIntranet, referenciaIntranet, tieneArchivo, PREFIJO_INTRANET } = await import("../src/lib/intranet-archivos");

describe("archivos de la Intranet (bucket privado)", () => {
  test("referencia nueva ida y vuelta", () => {
    const ruta = "7436f414-b209-44f7-b5f5-0c00b7b724b3/documentos/1_circular.pdf";
    expect(referenciaIntranet(ruta)).toBe(PREFIJO_INTRANET + ruta);
    expect(rutaIntranet(referenciaIntranet(ruta))).toBe(ruta);
  });
  test("URL pública antigua → ruta", () => {
    expect(rutaIntranet("https://x.supabase.co/storage/v1/object/public/intranet/abc/1_a%20b.pdf")).toBe("abc/1_a b.pdf");
  });
  test("URL firmada → ruta, sin el token", () => {
    expect(rutaIntranet("https://x.supabase.co/storage/v1/object/sign/intranet/abc/f.pdf?token=zzz")).toBe("abc/f.pdf");
  });
  test("enlace externo no es del bucket", () => {
    expect(rutaIntranet("https://drive.google.com/file/d/1")).toBeNull();
    expect(rutaIntranet("https://x.supabase.co/storage/v1/object/public/logos/a.png")).toBeNull();
    expect(rutaIntranet(null)).toBeNull();
  });
  test("«#» y vacío no son archivos", () => {
    expect(tieneArchivo("#")).toBe(false);
    expect(tieneArchivo("")).toBe(false);
    expect(tieneArchivo("storage:intranet/a")).toBe(true);
  });
});
