-- Datos de producción (colegio «porvenir»): asignación de dos fichas de matrícula a docentes.
-- Requiere 20261215130000_matricula_asignacion_docente.sql aplicada. Requiere autorización expresa.
--
--   MAT-2026-364D (N° 4003) → ficha docente «Patricia Lagos»
--   MAT-2026-5087 (N° 4002) → ficha docente «Pamela Rosas»
-- (Los nombres de los estudiantes no se guardan en el repositorio: se identifican por id y código.)
--
-- Solo inserta 2 filas en matricula_docentes_asignados. No modifica matrículas (ingresada_por
-- incluido), docentes, roles ni ningún otro dato. Se cancela sin cambios si algún registro no es
-- exactamente el verificado.
begin;
do $previo$
declare
  c_colegio constant uuid := '7436f414-b209-44f7-b5f5-0c00b7b724b3';
begin
  if to_regclass('public.matricula_docentes_asignados') is null then
    raise exception 'Falta 20261215130000_matricula_asignacion_docente.sql';
  end if;
  if (select count(*) from public.colegios where id = c_colegio and slug = 'porvenir') <> 1 then
    raise exception 'El colegio porvenir no coincide';
  end if;
  if (select count(*) from public.matriculas where id = 'a80c2177-f533-4391-8f9a-3c33932e82ed'
        and colegio_id = c_colegio and codigo_seguimiento = 'MAT-2026-364D' and numero_matricula = 4003) <> 1 then
    raise exception 'La matrícula MAT-2026-364D no coincide con la verificada';
  end if;
  if (select count(*) from public.matriculas where id = '1a8dbe96-8d0f-45f9-9f56-c7a517a09aeb'
        and colegio_id = c_colegio and codigo_seguimiento = 'MAT-2026-5087' and numero_matricula = 4002) <> 1 then
    raise exception 'La matrícula MAT-2026-5087 no coincide con la verificada';
  end if;
  if (select count(*) from public.docentes where id = '722f17f0-16f3-44bd-91bb-01d832a8f0e9'
        and colegio_id = c_colegio and nombre = 'Patricia Lagos') <> 1 then
    raise exception 'La ficha docente de Patricia Lagos no coincide';
  end if;
  if (select count(*) from public.docentes where id = '723ebf32-84d9-47e1-95fd-ea781023975f'
        and colegio_id = c_colegio and nombre = 'Pamela Rosas') <> 1 then
    raise exception 'La ficha docente de Pamela Rosas no coincide';
  end if;
  if exists (select 1 from public.matricula_docentes_asignados
              where matricula_id in ('a80c2177-f533-4391-8f9a-3c33932e82ed', '1a8dbe96-8d0f-45f9-9f56-c7a517a09aeb')) then
    raise exception 'Alguna de estas fichas ya tiene asignación: revisar antes de continuar';
  end if;
end
$previo$;

insert into public.matricula_docentes_asignados (matricula_id, docente_id, colegio_id) values
  ('a80c2177-f533-4391-8f9a-3c33932e82ed', '722f17f0-16f3-44bd-91bb-01d832a8f0e9', '7436f414-b209-44f7-b5f5-0c00b7b724b3'),
  ('1a8dbe96-8d0f-45f9-9f56-c7a517a09aeb', '723ebf32-84d9-47e1-95fd-ea781023975f', '7436f414-b209-44f7-b5f5-0c00b7b724b3');

commit;
