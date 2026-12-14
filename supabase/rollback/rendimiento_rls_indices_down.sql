-- Rollback de 20261215140000_rendimiento_rls_indices.sql
-- Restaura cada política con su texto original exacto (respaldado por la migración), comprueba
-- que el catálogo vuelve a mostrar ese mismo texto y elimina solo los índices que la migración creó.

do $$
declare
  r record;
  v_sql text;
  v_actual record;
begin
  if to_regnamespace('rendimiento_priv') is null then
    raise exception 'rendimiento_priv no existe: la migración no está aplicada o ya se revirtió';
  end if;

  for r in select * from rendimiento_priv.politicas_originales loop
    select qual, with_check into v_actual
      from pg_policies where schemaname = 'public' and tablename = r.tablename and policyname = r.policyname;
    if not found then
      raise exception 'falta la política % en %: no se revierte nada', r.policyname, r.tablename;
    end if;
    v_sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
    if r.qual is not null then v_sql := v_sql || format(' using (%s)', r.qual); end if;
    if r.with_check is not null then v_sql := v_sql || format(' with check (%s)', r.with_check); end if;
    execute v_sql;
    select qual, with_check into v_actual
      from pg_policies where schemaname = 'public' and tablename = r.tablename and policyname = r.policyname;
    if v_actual.qual is distinct from r.qual or v_actual.with_check is distinct from r.with_check then
      raise exception 'la política % en % no quedó igual al original', r.policyname, r.tablename;
    end if;
  end loop;

  for r in select nombre from rendimiento_priv.indices_creados loop
    execute format('drop index if exists public.%I', r.nombre);
  end loop;

  drop schema rendimiento_priv cascade;
end $$;
