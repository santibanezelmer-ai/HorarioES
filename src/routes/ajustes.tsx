import { handleDbError } from "@/lib/db-errors";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImagePlus, KeyRound, Save, Trash2 as QuitarIcono, UserPlus } from "lucide-react";
import { InvitarDocentesPanel } from "@/components/InvitarDocentesPanel";
import { CambiarContrasenaDialog } from "@/components/institucional/CambiarContrasenaDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { getColegioData, subirLogoColegio, updateColegio } from "@/lib/school.functions";
import { LOGO_TIPOS_ACEPTADOS, logoComoPngBase64 } from "@/lib/logo-subida";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/ajustes")({
  head: () => ({ meta: [{ title: "Ajustes — HorarioES" }] }),
  component: AjustesPage,
});

function AjustesPage() {
  const { profile, user, refreshProfile, session } = useAuth();
  const { data: roles = [] } = useUserRoles();
  const esAdmin = roles.some((r) => ["admin", "superadmin", "direccion"].includes(r));
  const colegioId = profile?.colegio_id;
  const accessToken = session?.access_token;
  const qc = useQueryClient();

  const { data: colegio } = useQuery({
    queryKey: ["colegio", colegioId],
    enabled: !!accessToken && esAdmin,
    retry: false,
    queryFn: async () => getColegioData({ data: { accessToken: accessToken! } }),
  });

  const [nombre, setNombre] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [cambiarClaveAbierto, setCambiarClaveAbierto] = useState(false);

  useEffect(() => {
    if (colegio) {
      setNombre(colegio.nombre ?? "");
      setLogoUrl(colegio.logo_url ?? "");
    }
  }, [colegio]);

  useEffect(() => {
    if (profile) setDisplayName(profile.display_name ?? "");
  }, [profile]);

  const saveColegio = useMutation({
    mutationFn: async () => {
      if (!accessToken) throw new Error("Sesión no disponible");
      await updateColegio({ data: { accessToken, colegio: { nombre, logo_url: logoUrl.trim() || null } } });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["colegio", colegioId] });
      qc.invalidateQueries({ queryKey: ["colegio-actual"] });
      toast.success("Colegio actualizado");
    },
    onError: (e: unknown) => toast.error(handleDbError(e)),
  });

  const archivoLogo = useRef<HTMLInputElement>(null);
  const subirLogo = useMutation({
    mutationFn: async (archivo: File) => {
      if (!accessToken) throw new Error("Sesión no disponible");
      const pngBase64 = await logoComoPngBase64(archivo);
      return subirLogoColegio({ data: { accessToken, pngBase64 } });
    },
    onSuccess: (r) => {
      setLogoUrl(r.logo_url);
      qc.invalidateQueries({ queryKey: ["colegio", colegioId] });
      qc.invalidateQueries({ queryKey: ["colegio-actual"] });
      toast.success("Logo actualizado");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : handleDbError(e)),
    onSettled: () => {
      if (archivoLogo.current) archivoLogo.current.value = "";
    },
  });

  const saveProfile = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("profiles")
        .update({ display_name: displayName.trim() })
        .eq("user_id", profile!.user_id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshProfile();
      toast.success("Perfil actualizado");
    },
    onError: (e: unknown) => toast.error(handleDbError(e)),
  });

  return (
    <div>
      <PageHeader
        title="Ajustes"
        subtitle={esAdmin ? "Información del colegio y de tu perfil" : "Configuración de tu perfil y seguridad"}
      />

      <div className="grid gap-6 max-w-2xl">
        {esAdmin && (
          <section className="bg-surface border border-border rounded-2xl p-5 shadow-card">
          <h2 className="text-sm font-semibold mb-4">Colegio</h2>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cnombre">Nombre</Label>
              <Input id="cnombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Logo del colegio</Label>
              <p className="text-xs text-muted-foreground">
                Se usa en el menú, los horarios, los informes y la ficha de matrícula. Súbelo desde
                tu computador o celular (PNG, JPG, WEBP o SVG); se guarda al instante.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-20 w-20 shrink-0 rounded border border-border bg-white p-1 flex items-center justify-center">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo del colegio" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-neutral-400 text-center">Sin logo</span>
                  )}
                </div>
                <input
                  ref={archivoLogo}
                  type="file"
                  accept={LOGO_TIPOS_ACEPTADOS}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) subirLogo.mutate(f);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => archivoLogo.current?.click()}
                  disabled={subirLogo.isPending || !accessToken}
                >
                  <ImagePlus className="w-4 h-4 mr-2" />
                  {subirLogo.isPending ? "Subiendo…" : logoUrl ? "Cambiar logo" : "Subir logo"}
                </Button>
                {logoUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setLogoUrl("")}
                    disabled={subirLogo.isPending}
                    title="Quita el logo al guardar el colegio"
                  >
                    <QuitarIcono className="w-4 h-4 mr-2" /> Quitar
                  </Button>
                )}
              </div>
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">O usar un enlace (URL) a la imagen</summary>
                <Input
                  id="clogo"
                  className="mt-2"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://…"
                />
                <p className="mt-1">El enlace se guarda con «Guardar colegio».</p>
              </details>
            </div>
            <Button onClick={() => saveColegio.mutate()} disabled={saveColegio.isPending || !nombre.trim()}>
              <Save className="w-4 h-4 mr-2" />
              {saveColegio.isPending ? "Guardando…" : "Guardar colegio"}
            </Button>
          </div>
        </section>
        )}

        <section className="bg-surface border border-border rounded-2xl p-5 shadow-card">
          <h2 className="text-sm font-semibold mb-4">Mi perfil</h2>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="dname">Nombre para mostrar</Label>
              <Input id="dname" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={profile?.email ?? user?.email ?? ""} disabled />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button onClick={() => saveProfile.mutate()} disabled={saveProfile.isPending || !displayName.trim()}>
                <Save className="w-4 h-4 mr-2" />
                {saveProfile.isPending ? "Guardando…" : "Guardar perfil"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCambiarClaveAbierto(true)}
              >
                <KeyRound className="w-4 h-4 mr-2" />
                Cambiar contraseña
              </Button>
            </div>
            <div className="border-t border-border pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-foreground">Seguridad de la cuenta</p>
                <p className="text-xs text-muted-foreground">
                  Actualiza tu contraseña de acceso sin cerrar tu sesión actual.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setCambiarClaveAbierto(true)}
              >
                <KeyRound className="w-3.5 h-3.5 mr-1.5" />
                Actualizar clave
              </Button>
            </div>
          </div>
        </section>

        <CambiarContrasenaDialog
          open={cambiarClaveAbierto}
          onClose={() => setCambiarClaveAbierto(false)}
        />

        {esAdmin && colegioId && accessToken && (
          <section className="bg-surface border border-border rounded-2xl p-5 shadow-card">
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <UserPlus className="w-4 h-4" /> Inscripción de docentes con enlace
            </h2>
            <InvitarDocentesPanel
              colegioId={colegioId}
              colegioNombre={colegio?.nombre ?? nombre}
              accessToken={accessToken}
            />
          </section>
        )}

        {esAdmin && colegioId && accessToken && (
          <InvitacionesSection colegioId={colegioId} accessToken={accessToken} />
        )}

        {esAdmin && colegioId && accessToken && <CorreosPanel colegioId={colegioId} accessToken={accessToken} />}
      </div>
    </div>
  );
}

import { Mail, Trash2, Copy } from "lucide-react";
import { listInvitaciones, createInvitacion, revokeInvitacion } from "@/lib/tenant.functions";
import { enviarInvitacionPorCorreo } from "@/lib/correo.functions";
import { CorreosPanel } from "@/components/CorreosPanel";

type ResultadoCorreo = { estado: string; error: string | null };
function avisarCorreo(r: ResultadoCorreo, email: string) {
  if (r.estado === "aceptado") toast.success(`Correo de invitación aceptado por el proveedor para ${email}`);
  else toast.warning(`El correo a ${email} NO se envió: ${r.error ?? "motivo desconocido"} Copia el enlace y compártelo.`, { duration: 12000 });
}

function InvitacionesSection({ colegioId, accessToken }: { colegioId: string; accessToken: string }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "utp" | "editor" | "viewer" | "docente">("docente");

  const { data: invs } = useQuery({
    queryKey: ["invitaciones", colegioId],
    queryFn: () => listInvitaciones({ data: { accessToken, colegioId } }),
    retry: false,
  });

  const create = useMutation({
    mutationFn: async () => {
      await createInvitacion({ data: { accessToken, colegioId, email, role } });
      // La invitación ya existe; el correo se envía aparte y su resultado se informa tal cual.
      const destino = email.trim().toLowerCase();
      const correo = await enviarInvitacionPorCorreo({
        data: { accessToken, colegioId, email: destino, origen: window.location.origin },
      }).catch((e: unknown) => ({ estado: "rechazado", error: e instanceof Error ? e.message : "Error al enviar" }));
      return { destino, correo };
    },
    onSuccess: ({ destino, correo }) => {
      setEmail("");
      avisarCorreo(correo, destino);
      qc.invalidateQueries({ queryKey: ["invitaciones", colegioId] });
      qc.invalidateQueries({ queryKey: ["correos-envios", colegioId] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Error"),
  });
  const reenviar = useMutation({
    mutationFn: (destino: string) =>
      enviarInvitacionPorCorreo({ data: { accessToken, colegioId, email: destino, origen: window.location.origin } }),
    onSuccess: (r, destino) => {
      avisarCorreo(r, destino);
      qc.invalidateQueries({ queryKey: ["correos-envios", colegioId] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Error"),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeInvitacion({ data: { accessToken, id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invitaciones", colegioId] }),
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Error"),
  });

  if (!invs) return null;

  const linkFor = (token: string) => `${window.location.origin}/invitacion/${token}`;

  return (
    <section className="bg-surface border border-border rounded-2xl p-5 shadow-card">
      <h2 className="text-sm font-semibold mb-4 flex items-center gap-2"><Mail className="w-4 h-4" /> Invitaciones</h2>
      <div className="grid sm:grid-cols-[1fr_140px_auto] gap-2 mb-4">
        <Input type="email" placeholder="email@colegio.cl" value={email} onChange={(e) => setEmail(e.target.value)} />
        <select className="bg-input border border-border rounded-xl px-3 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
          <option value="docente">Docente</option>
          <option value="utp">UTP</option>
          <option value="editor">Editor</option>
          <option value="viewer">Viewer</option>
          <option value="admin">Admin</option>
        </select>
        <Button onClick={() => create.mutate()} disabled={!email || create.isPending}>Invitar</Button>
      </div>
      <div className="space-y-1.5">
        {invs.length === 0 && <p className="text-sm text-muted-foreground">Sin invitaciones pendientes</p>}
        {invs.map((i) => (
          <div key={i.id} className="flex items-center justify-between p-2.5 bg-surface-2 rounded text-sm">
            <div className="flex-1 min-w-0">
              <div className="truncate"><b>{i.email}</b> <span className="text-muted-foreground">— {i.role}</span></div>
              <div className="text-xs text-muted-foreground">
                {i.accepted_at ? `Aceptada ${new Date(i.accepted_at).toLocaleDateString()}` : `Expira ${new Date(i.expires_at).toLocaleDateString()}`}
              </div>
            </div>
            {!i.accepted_at && (
              <div className="flex items-center gap-1">
                <button title="Enviar invitación por correo" disabled={reenviar.isPending} onClick={() => reenviar.mutate(i.email)}
                  className="p-1.5 hover:bg-surface-3 rounded disabled:opacity-50"><Mail className="w-4 h-4" /></button>
                <button title="Copiar enlace" onClick={() => { navigator.clipboard.writeText(linkFor(i.token)); toast.success("Enlace copiado"); }}
                  className="p-1.5 hover:bg-surface-3 rounded"><Copy className="w-4 h-4" /></button>
                <button title="Revocar" onClick={() => revoke.mutate(i.id)} className="p-1.5 hover:bg-surface-3 rounded text-destructive">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
