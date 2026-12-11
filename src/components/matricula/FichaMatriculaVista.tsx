// Vista previa, impresión y descarga en PDF de la ficha de matrícula (con datos o en blanco).
// Un solo documento PDF sirve para las tres acciones, así lo impreso es igual a lo descargado.
// Es el único generador de la ficha: «Imprimir Ficha Oficial» y «Ficha: imprimir / PDF» lo usan.
import { useEffect, useRef, useState } from "react";
import { Download, FileText, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useColegioActual } from "@/lib/use-colegio-actual";
import { useColegioConfig } from "@/lib/use-colegio-config";
import { cargarLogoParaPdf } from "@/lib/informes-logo";
import { construirFichaMatricula, nombreArchivoFicha } from "@/lib/matricula-ficha";
import { hoyLocal } from "@/lib/informes-fichas";
import type { Matricula } from "@/lib/matricula.types";

interface Generado {
  url: string;
  nombreArchivo: string;
  avisoLogo: boolean;
}

export function FichaMatriculaVista({
  matricula,
  anio,
  imprimirAlAbrir = false,
  onClose,
}: {
  /** null = ficha en blanco para completar a mano */
  matricula: Matricula | null;
  anio: number | null;
  /** Lanza la impresión del PDF apenas se carga la vista previa. */
  imprimirAlAbrir?: boolean;
  onClose: () => void;
}) {
  const colegio = useColegioActual();
  const cfg = useColegioConfig();
  const [generado, setGenerado] = useState<Generado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const impresionLanzada = useRef(false);

  const listo = !colegio.isLoading && !cfg.isLoading;

  useEffect(() => {
    if (!listo) return;
    let cancelado = false;
    let url: string | null = null;
    (async () => {
      try {
        const informes = cfg.data?.informes;
        const [logo, { pdf }, { DocumentoFichaMatricula }] = await Promise.all([
          cargarLogoParaPdf(colegio.data?.logo_url),
          import("@react-pdf/renderer"),
          import("@/components/matricula/FichaMatriculaPdf"),
        ]);
        const ficha = construirFichaMatricula({
          matricula,
          anio,
          emision: hoyLocal(),
          colegio: {
            nombre: colegio.data?.nombre ?? "",
            nombreOficial: informes?.nombre_oficial,
            direccion: informes?.direccion,
            telefono: informes?.telefono,
          },
        });
        const titulo = matricula
          ? `Ficha de matrícula · ${matricula.estudiante_apellidos}, ${matricula.estudiante_nombres}`
          : "Ficha de matrícula en blanco";
        const blob = await pdf(
          <DocumentoFichaMatricula fichas={[ficha]} logo={logo} titulo={titulo} />,
        ).toBlob();
        if (cancelado) return;
        url = URL.createObjectURL(blob);
        setGenerado({
          url,
          nombreArchivo: nombreArchivoFicha(matricula, anio),
          avisoLogo: !!colegio.data?.logo_url && !logo,
        });
      } catch (e) {
        if (!cancelado) setError((e as Error).message);
      }
    })();
    return () => {
      cancelado = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [listo, matricula, anio, colegio.data, cfg.data]);

  const imprimir = () => {
    const w = iframe.current?.contentWindow;
    if (!w || !generado) return;
    try {
      w.focus();
      w.print();
    } catch {
      window.open(generado.url, "_blank", "noopener");
    }
  };

  const descargar = () => {
    if (!generado) return;
    const a = document.createElement("a");
    a.href = generado.url;
    a.download = generado.nombreArchivo;
    a.click();
    toast.success("Ficha descargada en PDF");
  };

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onClose()}>
      <DialogContent
        ocultarCerrar
        aria-describedby={undefined}
        className="bg-surface border border-border rounded-2xl max-w-5xl w-[96vw] h-[92vh] p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <DialogTitle asChild>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              {matricula ? "Ficha de matrícula" : "Ficha de matrícula en blanco"}
            </h3>
          </DialogTitle>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={imprimir} disabled={!generado}>
              <Printer className="w-4 h-4" /> Imprimir
            </Button>
            <Button size="sm" onClick={descargar} disabled={!generado}>
              <Download className="w-4 h-4" /> Descargar PDF
            </Button>
            <button
              aria-label="Cerrar"
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {matricula && matricula.estado !== "aprobada" && (
          <p className="text-xs text-warning">
            Esta ficha aún no está oficializada: se imprime con la marca «FICHA NO OFICIALIZADA» y
            sin número de matrícula.
          </p>
        )}
        {generado?.avisoLogo && (
          <p className="text-xs text-muted-foreground">
            No se pudo cargar el logo del colegio; la ficha se generó sin él.
          </p>
        )}
        <div className="flex-1 min-h-0 rounded-xl border border-border bg-surface-2 overflow-hidden">
          {error ? (
            <p className="p-6 text-sm text-destructive">No se pudo generar la ficha: {error}</p>
          ) : generado ? (
            <iframe
              ref={iframe}
              src={generado.url}
              title="Vista previa de la ficha"
              onLoad={() => {
                if (!imprimirAlAbrir || impresionLanzada.current) return;
                impresionLanzada.current = true;
                // El visor de PDF del navegador termina de montar el documento tras el onLoad.
                window.setTimeout(imprimir, 400);
              }}
              className="w-full h-full bg-white"
            />
          ) : (
            <div className="h-full flex items-center justify-center gap-3 text-sm text-muted-foreground">
              <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              Generando ficha…
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
