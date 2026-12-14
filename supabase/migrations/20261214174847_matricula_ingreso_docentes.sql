-- supabase/migrations/20261214174847_matricula_ingreso_docentes.sql
--
-- YA APLICADA EN PRODUCCIÓN (proyecto sxadthmnijgitmxpdjbu) el 2026-12-14, registrada en
-- supabase_migrations.schema_migrations como versión 20261214174847 «matricula_ingreso_docentes».
-- El nombre del archivo coincide con esa versión para que `supabase db push` no la vuelva a
-- aplicar. Aun así es idempotente (if not exists / create or replace / drop ... if exists).
-- Reversión: ver el bloque «Reversión» al final.
--
-- Los docentes ingresan matrículas presenciales; la dirección (o quien pueda oficializar) las
-- acepta; y el docente que la ingresó puede ver su ficha para imprimirla.
--
-- Antes, las políticas restrictivas matriculas_gestion_alta y matriculas_gestion_lectura exigían
-- puede_verificar (admin, dirección, UTP, editor o aprobador autorizado): un docente recibía
-- «new row violates row-level security policy» al guardar y no veía ninguna matrícula.
--
-- Cambios:
--   1. Columna ingresada_por: quién ingresó la ficha. La fija la base (auth.uid()), no el cliente,
--      y no cambia después.
--   2. Un docente del colegio puede INSERTAR una ficha nueva a su nombre (el trigger
--      proteger_matricula ya impide que traiga número, curso asignado o datos de aprobación, y que
--      quede en otro estado que borrador/solicitada/en revisión).
--   3. Un docente puede LEER las fichas que él ingresó (incluida la oficializada, para imprimirla).
--      No puede modificarlas ni ver las de otros: eso sigue igual.
--   4. Se completa ingresada_por de las fichas existentes con el registro de auditoría.

alter table public.matriculas
  add column if not exists ingresada_por uuid references auth.users(id) on delete set null;

create index if not exists matriculas_ingresada_por_idx
  on public.matriculas (ingresada_por) where ingresada_por is not null;

-- Desde la app (anon/authenticated) siempre es quien inserta; desde el servidor se respeta.
-- (Comentario fuera del cuerpo: el cuerpo es byte a byte el aplicado en producción.)
create or replace function matricula_priv.fijar_ingresada_por()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('anon', 'authenticated') then
      new.ingresada_por := auth.uid();
    end if;
  elsif current_user in ('anon', 'authenticated') then
    new.ingresada_por := old.ingresada_por;
  end if;
  return new;
end $$;

drop trigger if exists trg_fijar_ingresada_por on public.matriculas;
create trigger trg_fijar_ingresada_por
  before insert or update on public.matriculas
  for each row execute function matricula_priv.fijar_ingresada_por();

create or replace function matricula_priv.es_docente_que_ingreso(p_colegio uuid, p_ingresada_por uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $$
  select auth.uid() is not null
     and p_ingresada_por = auth.uid()
     and matricula_priv.tiene_rol(auth.uid(), p_colegio, array['docente']);
$$;

revoke all on function matricula_priv.es_docente_que_ingreso(uuid, uuid) from public;
grant execute on function matricula_priv.es_docente_que_ingreso(uuid, uuid) to authenticated;

drop policy if exists matriculas_gestion_alta on public.matriculas;
create policy matriculas_gestion_alta on public.matriculas
  as restrictive for insert to authenticated
  with check (
    matricula_priv.puede_verificar(colegio_id)
    or (matricula_priv.es_docente_que_ingreso(colegio_id, ingresada_por)
        and estado::text in ('solicitada', 'en_revision'))
  );

drop policy if exists matriculas_gestion_lectura on public.matriculas;
create policy matriculas_gestion_lectura on public.matriculas
  as restrictive for select to authenticated
  using (
    matricula_priv.puede_verificar(colegio_id)
    or id = any ((select c1_rls.c1_mis_matriculas())::uuid[])
    or matricula_priv.es_docente_que_ingreso(colegio_id, ingresada_por)
  );

-- Fichas ya ingresadas: autor según la auditoría (trg_auditoria_matriculas → change_log).
update public.matriculas m
   set ingresada_por = (
     select l.user_id from public.change_log l
      where l.colegio_id = m.colegio_id
        and l.descripcion like 'Nueva matrícula ingresada:%(' || m.codigo_seguimiento || ')'
        and exists (select 1 from auth.users u where u.id = l.user_id)
      order by l.created_at
      limit 1)
 where m.ingresada_por is null;

-- Reversión (manual, no se ejecuta):
--   drop policy matriculas_gestion_alta on public.matriculas;
--   create policy matriculas_gestion_alta on public.matriculas as restrictive for insert
--     to authenticated with check (matricula_priv.puede_verificar(colegio_id));
--   drop policy matriculas_gestion_lectura on public.matriculas;
--   create policy matriculas_gestion_lectura on public.matriculas as restrictive for select
--     to authenticated using (matricula_priv.puede_verificar(colegio_id)
--       or id = any ((select c1_rls.c1_mis_matriculas())::uuid[]));
--   drop trigger trg_fijar_ingresada_por on public.matriculas;
--   drop function matricula_priv.fijar_ingresada_por();
--   drop function matricula_priv.es_docente_que_ingreso(uuid, uuid);
--   (la columna ingresada_por puede conservarse; no afecta a quien no la usa)
