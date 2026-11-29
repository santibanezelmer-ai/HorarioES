-- supabase/migrations/20261201120200_fase1c_cierre_anonimo.sql   (v7 · Matrícula pública segura)
begin;
revoke execute on function public.consultar_seguimiento_matricula(text, text)   -- firma: V3
  from public, anon, authenticated;
drop policy if exists "Public can insert matricula_documentos" on public.matricula_documentos;
revoke insert on public.matricula_documentos from anon, authenticated;            -- impacto: sección 5
drop policy if exists "<política INSERT pública de matriculas>" on public.matriculas;   -- nombre: V1
revoke insert on public.matriculas from anon;                                       -- el personal conserva INSERT
drop policy if exists "Public can upload to matriculas" on storage.objects;
commit;
