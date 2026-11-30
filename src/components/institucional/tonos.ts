// Tonos semánticos compartidos (un único sistema visual de estados). Solo tokens.
export type Tono = "neutral" | "primario" | "exito" | "advertencia" | "peligro" | "info";

/** Fondo suave + texto + borde para etiquetas, insignias y avisos. */
export const TONO_SUAVE: Record<Tono, string> = {
  neutral: "bg-muted text-muted-foreground border-border",
  primario: "bg-primary-soft text-primary border-primary/20",
  exito: "bg-success/10 text-success border-success/25",
  advertencia: "bg-warning/10 text-warning border-warning/25",
  peligro: "bg-destructive/10 text-destructive border-destructive/25",
  info: "bg-info/10 text-info border-info/25",
};

/** Solo color de texto (interpretaciones de KPI, iconos). */
export const TONO_TEXTO: Record<Tono, string> = {
  neutral: "text-muted-foreground",
  primario: "text-primary",
  exito: "text-success",
  advertencia: "text-warning",
  peligro: "text-destructive",
  info: "text-info",
};

/** Fondo del icono de las tarjetas. */
export const TONO_ICONO: Record<Tono, string> = {
  neutral: "bg-muted text-muted-foreground",
  primario: "bg-primary-soft text-primary",
  exito: "bg-success/10 text-success",
  advertencia: "bg-warning/10 text-warning",
  peligro: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
};
