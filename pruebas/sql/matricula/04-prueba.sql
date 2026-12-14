-- Utilidades de prueba. Se ejecutan como el rol «authenticated» con los claims del JWT del
-- usuario (igual que una petición de la API de Supabase), así que RLS y permisos aplican tal cual.
create schema prueba;
grant usage on schema prueba to authenticated, anon;

-- Identificadores de los datos ficticios (03-datos.sql)
create function prueba.u(n int) returns uuid language sql immutable as
  $$ select ('a0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function prueba.m(n int) returns uuid language sql immutable as
  $$ select ('e0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function prueba.c(x text) returns uuid language sql immutable as
  $$ select ('c0000000-0000-0000-0000-00000000000' || x)::uuid $$;

-- Fija los claims del JWT para la transacción (luego: set local role authenticated).
create function prueba.como(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', prueba.u(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', prueba.u(n)::text, true);
$$;

-- chk: la consulta devuelve exactamente «esperado» (como texto).
create function prueba.chk(nombre text, consulta text, esperado text) returns text language plpgsql as $$
declare v text;
begin
  execute consulta into v;
  if v is not distinct from esperado then return 'OK     ' || nombre; end if;
  return 'FALLO  ' || nombre || ' — obtuvo «' || coalesce(v, 'NULL') || '», se esperaba «' || esperado || '»';
exception when others then
  return 'FALLO  ' || nombre || ' — error inesperado: ' || sqlerrm;
end $$;

-- err: la sentencia debe fallar con un mensaje que contenga «patron» (y no deja cambios).
create function prueba.err(nombre text, sentencia text, patron text) returns text language plpgsql as $$
begin
  execute sentencia;
  return 'FALLO  ' || nombre || ' — no falló (se esperaba un error con «' || patron || '»)';
exception when others then
  if sqlerrm ilike '%' || patron || '%' then return 'OK     ' || nombre; end if;
  return 'FALLO  ' || nombre || ' — error distinto: ' || sqlerrm;
end $$;

grant execute on all functions in schema prueba to authenticated, anon;
