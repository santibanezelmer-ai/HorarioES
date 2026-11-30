// Comprobación de la firma de formato de los documentos de matrícula (v7), lado servidor.
// La implementación vive en firma-archivos.shared.ts para que el navegador avise antes de subir;
// la validación que cuenta es la del servidor, sobre el archivo completo descargado de Storage.
export { MIMES_PERMITIDOS, type MimePermitido } from "@/lib/matricula-documentos.shared";
export { firmaCoincide } from "@/lib/firma-archivos.shared";
