import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { extraerFechaISO } from "./periodos-matricula.shared";
import {
  deletePeriodoMatriculaImpl,
  getPeriodosMatriculaImpl,
  savePeriodoMatriculaImpl,
  togglePeriodoMatriculaImpl,
} from "./periodos-matricula.server";

const fechaIsoReal = z
  .string()
  .refine((v) => extraerFechaISO(v) !== null, "Debe ser una fecha calendario válida (AAAA-MM-DD)");

const tokenSchema = z
  .object({
    accessToken: z.string().min(1),
  })
  .strict();

const savePeriodoSchema = z
  .object({
    accessToken: z.string().min(1),
    periodo: z
      .object({
        id: z.string().uuid().optional(),
        anio: z.number().int().min(2020).max(2040),
        nombre: z.string().trim().min(2).max(120),
        fecha_inicio: fechaIsoReal,
        fecha_fin: fechaIsoReal.nullable().optional(),
        activo: z.boolean(),
        instrucciones: z.string().max(1500).nullable().optional(),
        requiere_documentos: z.boolean().optional(),
      })
      .strict()
      .refine(
        (p) => !p.fecha_fin || p.fecha_fin >= p.fecha_inicio,
        "La fecha de término debe ser igual o posterior a la fecha de inicio"
      ),
  })
  .strict();

const togglePeriodoSchema = z
  .object({
    accessToken: z.string().min(1),
    periodoId: z.string().uuid(),
    activo: z.boolean(),
  })
  .strict();

const deletePeriodoSchema = z
  .object({
    accessToken: z.string().min(1),
    periodoId: z.string().uuid(),
  })
  .strict();

export const getPeriodosMatricula = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenSchema.parse(data))
  .handler(async ({ data }) => getPeriodosMatriculaImpl(data.accessToken));

export const savePeriodoMatricula = createServerFn({ method: "POST" })
  .inputValidator((data) => savePeriodoSchema.parse(data))
  .handler(async ({ data }) => savePeriodoMatriculaImpl(data.accessToken, data.periodo));

export const togglePeriodoMatricula = createServerFn({ method: "POST" })
  .inputValidator((data) => togglePeriodoSchema.parse(data))
  .handler(async ({ data }) =>
    togglePeriodoMatriculaImpl(data.accessToken, data.periodoId, data.activo)
  );

export const deletePeriodoMatricula = createServerFn({ method: "POST" })
  .inputValidator((data) => deletePeriodoSchema.parse(data))
  .handler(async ({ data }) => deletePeriodoMatriculaImpl(data.accessToken, data.periodoId));
