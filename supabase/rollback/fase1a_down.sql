-- supabase/rollback/fase1a_down.sql   (solo ANTES de desplegar R2: R2 depende de estas funciones)
begin;
drop function if exists public.registrar_verificacion_contenido(uuid, text, uuid, text, text, uuid, text, text);
drop function if exists public.auditar_integridad_documentos(integer);
drop function if exists public.reconciliar_reservas(integer);
drop function if exists public.liberar_subida_postulacion(uuid, text, text);
drop function if exists public.anular_subida_postulacion(uuid, text, text, text, boolean);
drop function if exists public.registrar_documento_postulacion(uuid, text, text, text, bigint, uuid, text, text);
drop function if exists public.reservar_subidas_secretaria(text, uuid);
drop function if exists public.reservar_subidas_postulacion(text, text);
drop function if exists public.identidad_objeto_matricula(text);
drop function if exists public.terminar_cron(text, uuid, jsonb);
drop function if exists public.iniciar_cron(text, uuid, interval);
drop function if exists public.bucket_matriculas_privado();
drop function if exists public.emitir_subida_secretaria(uuid, uuid, text, text, text, text, bigint, text, boolean);
drop function if exists public.crear_postulacion_publica(text, text, text, jsonb, jsonb);
drop function if exists public.programar_limpieza_autorizaciones(integer);
drop function if exists public.confirmar_borrados(text[], text);
drop function if exists public.tomar_borrados(integer);
drop function if exists public.encolar_borrado(text, uuid, text);
drop function if exists public.seguimiento_publico(text, text, text, text, text);
drop function if exists public.devolver_limite(text, interval);
drop function if exists public.consumir_limite(text, integer, interval);
drop function if exists public.consultar_estado_postulacion(text, text, text);
drop function if exists public.fecha_iso_valida(text, date, date);
drop function if exists public.normalizar_rut(text);
drop table if exists public.cron_ejecuciones;
drop table if exists public.matricula_storage_borrados;
drop table if exists public.matricula_subidas_autorizadas;
drop table if exists public.limite_contadores;
-- Se conservan: storage_colegio_id (la usa una restricción de matricula_documentos),
-- los triggers y sus funciones, y las columnas, restricciones e índices de matricula_documentos,
-- documento_accesos, portal_matricula_control y el índice único del código.
commit;
-- M1b: solo los límites del bucket se pueden revertir (nunca public):
--   update storage.buckets set file_size_limit = null, allowed_mime_types = null where id = 'matriculas';
