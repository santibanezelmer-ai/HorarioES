# Estado del proyecto HorarioES

Última actualización: 2026-12-09.

## Producción

- `main` en `37a45d6`, desplegado en Vercel (deployment `dpl_ECpvSXpEp2Rrw7jx1Cte2x2dKEsm`, READY).
- Punto de reversión: `dpl_2XY9ijfC89c3JFCqfXZyfmFaHVS9`.

## Completado

- **Rediseño institucional** (fases 1, 1.1 y 2): color semántico, superficies, módulos rediseñados,
  diálogos y tablas adaptables a tabletas.
- **Rendimiento**: caché de consultas por usuario, consultas compartidas, carga diferida de `xlsx`,
  DataTable por tramos, un perfil por ciclo de sesión.
- **Acceso**: recuperación de contraseña para funcionarios, una sola URL de retorno, identificador del
  colegio sin el prefijo `/c/`.
- **Matrícula**: gestión segura de períodos de matrícula desde administración.
- **Inspectoría**: estudiantes ordenados y agrupados por curso y número de lista.
- **Informes de notas**: pantalla con PDF A4 por estudiante y generación masiva del curso, con la
  configuración institucional en `colegios.config.informes`. Pruebas: cálculos 30/30 (comparados con las
  planillas Excel del establecimiento), PDF 3/3 y permisos 15/15.
- **Importación de notas de 4° Básico 2026 (Escuela Porvenir): CERRADA.**
  - Se importaron 874 notas y se corrigió 1 nota autorizada.
  - La auditoría final de solo lectura en producción dio 13 OK, 3 INFO y 0 REVISAR: 16 estudiantes, sin
    duplicados, todas las notas con respaldo en el Excel y la RLS activa.
  - Las notas importadas llevan fechas administrativas: 2026-07-15 (1er semestre) y 2026-12-15
    (2º semestre).
  - La operación quedó registrada en Auditoría (`change_log`, marca `IMPORTACION-4B-2026`).
  - No se cambiaron políticas RLS, permisos ni roles.
  - Los scripts y planillas con notas reales no están en el repositorio: los `*.sql` de
    `docs/correcciones/` están excluidos por `.gitignore`.
  - No se deben ejecutar más scripts de importación ni modificar esas calificaciones.

## Pendientes

1. **Variables de Preview en Vercel.** Borrarlas a mano en el proyecto horario-es → Settings →
   Environment Variables, rama `ccr-d6671ce5-wn24nf`: `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`.
2. **Educación Física, 4° Básico 1er semestre.** El colegio debe decidir qué hacer con 4 notas previas
   sin equivalente en el Excel. Con ellas, el promedio semestral y el anual de 4 estudiantes difieren de
   la planilla. Cualquier cambio se hace desde la pantalla de Calificaciones, no con SQL.
3. **Notas del 2º semestre en los informes.** Las notas importadas del 2º semestre tienen fecha
   2026-12-15: un informe con fecha de corte anterior no las incluye.
4. **RLS de `calificaciones` y profesor jefe.** La política vigente no permite que un profesor jefe con
   rol docente registre notas de su curso. La importación usó una autorización extraordinaria limitada a
   ella. Si el profesor jefe debe poder hacerlo en la aplicación, hace falta una decisión expresa y una
   migración revisada.
5. **Propuesta de alertas de asistencia agregadas**
   ([`docs/propuestas/notificaciones-agregadas.md`](propuestas/notificaciones-agregadas.md)): pendiente
   de autorización.
6. **Matrícula M1c** (commit `c46fe89`): preparada para una sola ejecución. Confirmar si ya se aplicó en
   producción.
7. **Otras importaciones de notas.** Solo se importó 4° Básico 2026. Otro curso requiere su propia
   auditoría, ensayo y aprobación.
8. **Archivos con notas reales.** Guardar las planillas, informes y scripts de la importación en un lugar
   seguro del establecimiento y eliminar las copias locales que ya no se necesiten.
