-- supabase/migrations/20261201120100_fase1b_privacidad_matriculas.sql   (v7 · Matrícula pública segura)
begin;
update storage.buckets
   set public = false,
       file_size_limit = 10485760,
       allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp','image/heic']
 where id = 'matriculas';
drop policy if exists "Staff can view matriculas files" on storage.objects;

-- v7: el formulario antiguo (R1, hasta M1c) guarda una URL pública que ya no funciona.
-- Este trigger la convierte en archivo_path y deja archivo_url en NULL, para que no se
-- almacenen URLs públicas y secretaría abra el archivo con la descarga firmada de R1.
-- SECURITY DEFINER solo para leer la matrícula del propio documento.
create or replace function public.normalizar_url_legada_documento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_pref constant text := 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/';  -- V6
        v_ruta text;
begin
  if new.origen = 'legado' and new.archivo_path is null and new.archivo_url is not null then
    if left(new.archivo_url, length(v_pref)) = v_pref then
      v_ruta := substr(new.archivo_url, length(v_pref) + 1);
      if public.storage_colegio_id(v_ruta) is not null
         and public.storage_colegio_id(v_ruta) = coalesce(new.colegio_id,
               (select m.colegio_id from public.matriculas m where m.id = new.matricula_id))
         and split_part(v_ruta, '/', 2) = new.matricula_id::text then
        new.archivo_path := v_ruta;
      end if;
    end if;
    new.archivo_url := null;          -- nunca se guarda una URL del bucket, válida o no
  end if;
  return new;
end $$;
drop trigger if exists normalizar_url_legada_documento on public.matricula_documentos;
create trigger normalizar_url_legada_documento before insert on public.matricula_documentos
  for each row execute function public.normalizar_url_legada_documento();
revoke all on function public.normalizar_url_legada_documento() from public, anon, authenticated;

-- v7: convertir también las filas legadas creadas antes de M1b (bucket público entonces).
-- El trigger de inmutabilidad se desactiva solo dentro de esta transacción y solo para
-- filas 'legado' cuya URL apunta a la carpeta {colegio}/{matrícula}/ del propio documento.
alter table public.matricula_documentos disable trigger proteger_documento_matricula;
update public.matricula_documentos d
   set archivo_path = substr(d.archivo_url, length('https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/') + 1),
       archivo_url  = null
 where d.origen = 'legado' and d.archivo_path is null
   and left(d.archivo_url, length('https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/'))
       = 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/'
   and public.storage_colegio_id(substr(d.archivo_url, length('https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/') + 1)) = d.colegio_id
   and split_part(substr(d.archivo_url, length('https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/') + 1), '/', 2) = d.matricula_id::text;
update public.matricula_documentos d                    -- URLs del bucket que no pasan la validación
   set archivo_url = null
 where d.origen = 'legado' and d.archivo_url like 'https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/%';
alter table public.matricula_documentos enable trigger proteger_documento_matricula;
commit;
