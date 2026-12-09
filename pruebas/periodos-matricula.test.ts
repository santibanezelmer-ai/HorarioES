import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluarEstadoPeriodo,
  evaluarEstadoRealPortal,
  extraerFechaISO,
  fechaHoyChileISO,
  formatearFechaCL,
} from "../src/lib/periodos-matricula.shared.ts";

describe("Períodos de Matrícula — Zona horaria Chile y fechas reales", () => {
  it("calcula la fecha actual en America/Santiago aunque el instante ya sea el día siguiente en UTC", () => {
    // 2026-12-04 01:30 UTC corresponde a 2026-12-03 22:30 en Chile (UTC-3 en verano)
    const instante = new Date("2026-12-04T01:30:00Z");
    const hoyChile = fechaHoyChileISO(instante);
    assert.equal(hoyChile, "2026-12-03");

    const periodo = {
      activo: true,
      fecha_inicio: "2026-12-01",
      fecha_fin: "2026-12-03",
    };
    assert.equal(evaluarEstadoPeriodo(periodo, hoyChile), "abierto");
  });

  it("normaliza valores timestamptz sin marcar el día de apertura como programado", () => {
    const periodo = {
      activo: true,
      fecha_inicio: "2026-12-03T00:00:00+00:00",
      fecha_fin: "2026-12-31T23:59:59+00:00",
    };
    assert.equal(evaluarEstadoPeriodo(periodo, "2026-12-03"), "abierto");
    assert.equal(evaluarEstadoPeriodo(periodo, "2026-12-02"), "programado");
    assert.equal(evaluarEstadoPeriodo(periodo, "2026-12-31"), "abierto");
    assert.equal(evaluarEstadoPeriodo(periodo, "2027-01-01"), "vencido");
  });

  it("rechaza fechas calendario imposibles y acepta años bisiestos reales", () => {
    assert.equal(extraerFechaISO("2026-02-31"), null);
    assert.equal(extraerFechaISO("2025-02-29"), null);
    assert.equal(extraerFechaISO("2026-13-01"), null);
    assert.equal(extraerFechaISO("2026-04-31"), null);
    assert.equal(extraerFechaISO("2024-02-29"), "2024-02-29");
    assert.equal(extraerFechaISO("2026-12-03T15:00:00Z"), "2026-12-03");
  });

  it("formatea fechas en formato chileno DD/MM/AAAA", () => {
    assert.equal(formatearFechaCL("2026-12-03"), "03/12/2026");
    assert.equal(formatearFechaCL("2026-12-03T00:00:00+00:00"), "03/12/2026");
    assert.equal(formatearFechaCL(null), "Sin fecha límite");
  });
});

describe("Períodos de Matrícula — Sincronización Admin ↔ Portal Público", () => {
  const periodoAbierto = {
    activo: true,
    fecha_inicio: "2026-12-01",
    fecha_fin: "2026-12-31",
  };

  it("prioriza modo mantenimiento global incluso si el período del colegio está abierto", () => {
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: true,
        modoPortal: "mantenimiento",
        hoyChile: "2026-12-10",
      }),
      "mantenimiento"
    );
  });

  it("falla cerrado a mantenimiento si modoPortal es null", () => {
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: true,
        modoPortal: null,
        hoyChile: "2026-12-10",
      }),
      "mantenimiento"
    );
  });

  it("detecta establecimiento inactivo aunque el período esté activo", () => {
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: false,
        modoPortal: "activo",
        hoyChile: "2026-12-10",
      }),
      "colegio_inactivo"
    );
  });

  it("refleja exactamente abierto, programado, vencido y cerrado cuando portal y colegio están activos", () => {
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: true,
        modoPortal: "activo",
        hoyChile: "2026-12-10",
      }),
      "abierto"
    );
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: true,
        modoPortal: "activo",
        hoyChile: "2026-11-30",
      }),
      "programado"
    );
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: periodoAbierto,
        colegioActivo: true,
        modoPortal: "activo",
        hoyChile: "2027-01-01",
      }),
      "vencido"
    );
    assert.equal(
      evaluarEstadoRealPortal({
        periodoActivo: { ...periodoAbierto, activo: false },
        colegioActivo: true,
        modoPortal: "activo",
        hoyChile: "2026-12-10",
      }),
      "cerrado"
    );
  });
});
