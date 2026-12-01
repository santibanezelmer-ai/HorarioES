# Propuesta: alertas de asistencia agregadas en la base de datos

> **Estado: implementada en la rama `ccr-d6671ce5-wn24nf-alertas`; migración PENDIENTE DE
> AUTORIZACIÓN DE EJECUCIÓN.** La migración definitiva es
> `supabase/migrations/20261202120000_resumen_alertas_convivencia.sql` y no se ha aplicado en
> Supabase ni en ningún entorno compartido. Mientras no se aplique, la aplicación usa el cálculo
> anterior en el navegador como respaldo (mismo resultado que hoy).
>
> Diferencias de la implementación respecto del borrador de la sección 3: los umbrales se reciben
> como `double precision` (no `numeric`) y los cocientes se calculan en `double precision`, la misma
> aritmética IEEE 754 de JavaScript, para que los casos límite den exactamente el mismo resultado.
> Las pruebas están en `pruebas/alertas-convivencia.test.ts` (PostgreSQL local desechable).

## 1. Cómo se calculan hoy las alertas (`src/lib/use-notificaciones.ts`)

La campana de notificaciones (personal directivo y administrativo) ejecuta siete consultas en el
navegador cada vez que sus datos vencen (60 s) y calcula todo en JavaScript:

| Alerta | Datos que descarga | Regla |
|---|---|---|
| Libro de clases pendiente | docentes (id, nombre) y `libro_clases` de los últimos `alerta_libro_dias` | docentes sin registro reciente |
| Sin asistencia hoy | `asistencias.curso_id` del día | ningún registro hoy |
| Riesgo de inasistencia / crítico | **todas** las filas de `asistencias` (alumno_id, estado) de 30 días | por estudiante con ≥ 5 registros: `presente / total < asistencia_min_pct` (o `< riesgo_critico_pct`) |
| Atrasos reiterados | filas de `atrasos` de 30 días | estudiantes con ≥ `atrasos_alerta` atrasos |
| Retiros frecuentes | filas de `retiros` de 30 días | estudiantes con ≥ `retiros_alerta` retiros |

## 2. Qué ocurre al superar el límite de filas

Supabase (PostgREST) devuelve como máximo `max_rows` filas por consulta (1.000 por defecto; hay que
confirmar el valor real del proyecto en *Settings → API*). La consulta de asistencia de 30 días:

- **no tiene orden ni paginación**, así que se reciben 1.000 filas cualesquiera, sin un criterio
  definido;
- **no produce error ni aviso**: la aplicación calcula con datos parciales como si estuvieran
  completos.

Ejemplo: 400 estudiantes × 20 días hábiles = 8.000 registros; se usan 1.000 (12,5 %).

### Datos que pueden quedar fuera

- **Estudiantes completos.** Si en la muestra un estudiante tiene menos de 5 registros, queda
  excluido de la regla (`t >= 5`) aunque en realidad esté en riesgo. El riesgo se **subestima**.
- **Porcentajes distorsionados.** Para quien sí entra, el porcentaje se calcula con una fracción
  arbitraria de sus días.
- **Atrasos y retiros.** Tienen el mismo límite (1.000 filas en 30 días). Es menos probable que se
  alcance, pero es posible en colegios grandes.
- **Carga innecesaria.** Se transfieren hasta 1.000 filas por página visitada para obtener dos
  números.

Además, la regla de riesgo cuenta solo `presente` como asistencia (`atrasado` y `justificado`
cuentan como inasistencia), mientras el dashboard cuenta `presente + atrasado`. **No se propone
cambiarlo** (es regla de negocio), pero conviene que dirección confirme el criterio.

## 3. Solución propuesta

Una función SQL de solo lectura que devuelva los **conteos ya agregados** (cuatro números) en
lugar de filas.

- **`SECURITY INVOKER`.** Se ejecuta con los permisos de quien consulta, así que **RLS sigue
  aplicando**. Si el colegio pedido no es el del usuario, las políticas de `asistencias`, `atrasos`
  y `retiros` no le devuelven filas y los conteos son 0. No amplía permisos ni mezcla colegios.
- **Sin límite de filas.** La agregación ocurre en la base y el resultado es una sola fila.
- **`STABLE`.** No modifica datos.

```sql
-- PROPUESTA — NO EJECUTAR SIN AUTORIZACIÓN
create or replace function public.resumen_alertas_convivencia(
  p_colegio_id       uuid,
  p_desde            date,
  p_min_pct          numeric,
  p_critico_pct      numeric,
  p_atrasos_alerta   integer,
  p_retiros_alerta   integer,
  p_min_registros    integer default 5
)
returns table (
  estudiantes_en_riesgo   integer,
  estudiantes_criticos    integer,
  atrasos_reiterados      integer,
  retiros_frecuentes      integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with asis as (
    select alumno_id,
           count(*)                                         as total,
           count(*) filter (where estado = 'presente')      as presentes
    from public.asistencias
    where colegio_id = p_colegio_id and fecha >= p_desde
    group by alumno_id
    having count(*) >= p_min_registros
  ),
  atr as (
    select alumno_id from public.atrasos
    where colegio_id = p_colegio_id and fecha >= p_desde
    group by alumno_id having count(*) >= p_atrasos_alerta
  ),
  ret as (
    select alumno_id from public.retiros
    where colegio_id = p_colegio_id and fecha >= p_desde
    group by alumno_id having count(*) >= p_retiros_alerta
  )
  select
    (select count(*) from asis where presentes * 100.0 / total < p_min_pct)::int,
    (select count(*) from asis where presentes * 100.0 / total < p_critico_pct)::int,
    (select count(*) from atr)::int,
    (select count(*) from ret)::int;
$$;

revoke all on function public.resumen_alertas_convivencia(uuid, date, numeric, numeric, integer, integer, integer) from public, anon;
grant execute on function public.resumen_alertas_convivencia(uuid, date, numeric, numeric, integer, integer, integer) to authenticated;
```

**Cambio en la aplicación (también pendiente).** En `use-notificaciones.ts`, las consultas
`asisAll`, `atr` y `ret` se reemplazarían por:

```ts
const { data } = await supabase.rpc("resumen_alertas_convivencia", {
  p_colegio_id: colegioId, p_desde: sinceISO,
  p_min_pct: cfg.asistencia_min_pct, p_critico_pct: cfg.riesgo_critico_pct,
  p_atrasos_alerta: cfg.atrasos_alerta, p_retiros_alerta: cfg.retiros_alerta,
});
```

conservando exactamente las mismas reglas, umbrales y textos de las alertas.

### Verificaciones antes de aplicarla

1. Confirmar que las políticas RLS de `asistencias`, `atrasos` y `retiros` filtran por colegio
   para el rol `authenticated`. La función depende de ellas por ser `SECURITY INVOKER`.
2. Revisar con `EXPLAIN` que exista un índice útil sobre `asistencias (colegio_id, fecha)`. Si no
   existe, proponerlo aparte; también requiere autorización.
3. Comparar, en un colegio de prueba con menos de 1.000 filas, que los conteos de la función
   coincidan con el cálculo actual (debe dar lo mismo cuando no hay truncamiento).
4. Probar con un usuario de otro colegio que los conteos son 0 (aislamiento).

Los puntos 3 y 4 ya se comprobaron en un PostgreSQL local con más de 1.000 filas por tabla
(`pruebas/alertas-convivencia.test.ts`). Los puntos 1 y 2 dependen del esquema real y deben
verificarse en Supabase con consultas de solo lectura antes de autorizar la ejecución.

### Diferencia con el dashboard (se mantiene a propósito)

Estas alertas cuentan como asistencia **solo** `estado = 'presente'`. El dashboard calcula el
porcentaje de asistencia con `presente + atrasado`. Por eso un estudiante con muchos atrasos puede
aparecer «en riesgo» en la campana aunque el dashboard le muestre un porcentaje mayor. La regla no
se cambió en esta implementación; unificarla sería una decisión de negocio aparte.

## 4. Alternativa sin cambios en la base (paliativo)

Paginar en el navegador con `.range()` hasta traer todas las filas. Es correcta, pero **multiplica**
las solicitudes y los datos transferidos en colegios grandes, así que no se recomienda como
solución definitiva. También requeriría autorización por su impacto en el rendimiento.
