-- Esquema de utilidades de prueba (solo en la réplica local).
create schema pc;
create function pc.c(t text) returns uuid language sql immutable as
  $$ select ('ca000000-0000-0000-0000-00000000000' || t)::uuid $$;
create function pc.u(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pc.id(tipo text, clave text) returns uuid language sql immutable as
  $$ select md5(tipo || ':' || clave)::uuid $$;
