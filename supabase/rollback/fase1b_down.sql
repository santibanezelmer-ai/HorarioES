-- supabase/rollback/fase1b_down.sql
-- Revierte solo lo que se puede revertir sin exponer documentos ni reabrir accesos:
--   - elimina el trigger de normalización de URLs legadas y sus funciones auxiliares;
--   - conserva el bucket PRIVADO (nunca se vuelve a public = true);
--   - NO recrea "Public can upload to matriculas", "Staff can view matriculas files" ni
--     "Public can insert matricula_documentos": eran las vulnerabilidades que M1b cierra;
--   - conserva public.matricula_documentos_url_legada (registro de las conversiones realizadas)
--     y las rutas ya convertidas, para no perder la referencia a archivos existentes.
begin;
drop trigger if exists normalizar_url_legada_documento on public.matricula_documentos;
drop function if exists public.normalizar_url_legada_documento();
drop function if exists public.ruta_legada_valida(text, uuid, uuid, uuid);
drop function if exists public.decodificar_porcentaje_url(text);
-- Opcional, solo si los límites del bucket bloquean una operación legítima (nunca public):
--   update storage.buckets set file_size_limit = null, allowed_mime_types = null where id = 'matriculas';
commit;
