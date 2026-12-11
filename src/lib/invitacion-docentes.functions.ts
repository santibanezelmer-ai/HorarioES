import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DIAS_VIGENCIA, TOKEN_ENLACE_RE } from "@/lib/invitacion-docentes.shared";
import {
  aprobarSolicitudDocenteImpl,
  crearEnlaceDocentesImpl,
  listarSolicitudesDocentesImpl,
  miSolicitudDocenteImpl,
  rechazarSolicitudDocenteImpl,
  solicitarIncorporacionImpl,
  listarEnlacesDocentesImpl,
  reenviarActivacionDocenteImpl,
  registrarDocenteConEnlaceImpl,
  revocarEnlaceDocentesImpl,
  verEnlaceDocentesImpl,
} from "@/lib/invitacion-docentes.server";

const token = z.string().regex(TOKEN_ENLACE_RE, "Invitación no válida");
const accessToken = z.string().min(1);
const origen = z.string().url().max(200).refine((u) => /^https?:\/\//.test(u));

export const crearEnlaceDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        accessToken,
        colegioId: z.string().uuid(),
        dias: z.number().int().refine((n) => (DIAS_VIGENCIA as readonly number[]).includes(n)),
      })
      .parse(d),
  )
  .handler(({ data }) => crearEnlaceDocentesImpl(data.accessToken, data.colegioId, data.dias));

export const listarEnlacesDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken, colegioId: z.string().uuid() }).parse(d))
  .handler(({ data }) => listarEnlacesDocentesImpl(data.accessToken, data.colegioId));

export const revocarEnlaceDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken, id: z.string().uuid() }).parse(d))
  .handler(({ data }) => revocarEnlaceDocentesImpl(data.accessToken, data.id));

export const verEnlaceDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token: z.string().max(100) }).parse(d))
  .handler(({ data }) => verEnlaceDocentesImpl(data.token));

export const registrarDocenteConEnlace = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        token,
        nombre: z.string().trim().min(2).max(120),
        run: z.string().trim().min(3).max(12),
        email: z.string().trim().email().max(200),
        password: z.string().min(8).max(72),
        origen,
      })
      .parse(d),
  )
  .handler(({ data }) => registrarDocenteConEnlaceImpl(data));

export const reenviarActivacionDocente = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token, email: z.string().trim().email(), origen }).parse(d))
  .handler(({ data }) => reenviarActivacionDocenteImpl(data.token, data.email, data.origen));

export const miSolicitudDocente = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token, accessToken }).parse(d))
  .handler(({ data }) => miSolicitudDocenteImpl(data.token, data.accessToken));

export const solicitarIncorporacion = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        token,
        accessToken,
        nombre: z.string().trim().min(2).max(120),
        run: z.string().trim().min(3).max(12),
      })
      .parse(d),
  )
  .handler(({ data }) => solicitarIncorporacionImpl(data));

export const listarSolicitudesDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken, colegioId: z.string().uuid() }).parse(d))
  .handler(({ data }) => listarSolicitudesDocentesImpl(data.accessToken, data.colegioId));

export const aprobarSolicitudDocente = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        accessToken,
        id: z.string().uuid(),
        vinculo: z.discriminatedUnion("tipo", [
          z.object({ tipo: z.literal("existente"), docenteId: z.string().uuid() }),
          z.object({ tipo: z.literal("nueva") }),
          z.object({ tipo: z.literal("ninguna") }),
        ]),
      })
      .parse(d),
  )
  .handler(({ data }) => aprobarSolicitudDocenteImpl(data.accessToken, data.id, data.vinculo));

export const rechazarSolicitudDocente = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken, id: z.string().uuid(), motivo: z.string().max(300).default("") }).parse(d),
  )
  .handler(({ data }) => rechazarSolicitudDocenteImpl(data.accessToken, data.id, data.motivo));
