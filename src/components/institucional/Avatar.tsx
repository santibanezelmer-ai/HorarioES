import { cn } from "@/lib/utils";

export function Avatar({
  nombre,
  url,
  className,
}: {
  nombre: string;
  url?: string | null;
  className?: string;
}) {
  const iniciales =
    nombre
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";
  if (url)
    return (
      <img
        src={url}
        alt=""
        className={cn("rounded-full object-cover ring-2 ring-primary/20", className)}
      />
    );
  return (
    <span
      aria-hidden
      className={cn(
        "flex items-center justify-center rounded-full bg-gradient-primary text-[11px] font-bold text-white ring-2 ring-primary/20",
        className,
      )}
    >
      {iniciales}
    </span>
  );
}
