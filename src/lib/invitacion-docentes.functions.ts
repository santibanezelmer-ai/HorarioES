import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DIAS_VIGENCIA, TOKEN_ENLACE_RE } from "@/lib/invitacion-docentes.shared";
import {
  aceptarEnlaceDocentesImpl,
  crearEnlaceDocentesImpl,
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

export const aceptarEnlaceDocentes = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token, accessToken }).parse(d))
  .handler(({ data }) => aceptarEnlaceDocentesImpl(data.token, data.accessToken));
