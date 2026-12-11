-- Inscripción de docentes con enlace general del colegio: cada docente se registra con sus datos
-- (nombre, RUN, correo verificado) y queda una SOLICITUD pendiente; el administrador la aprueba
-- (rol «docente», nunca otro) o la rechaza. Solo el servidor usa la tabla (RLS sin políticas).

create table if not exists public.solicitudes_docente (
  id uuid primary key default gen_random_uuid(),
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  enlace_id uuid references public.invitaciones_enlace(id) on delete set null,
  user_id uuid not null,
  nombre text not null check (length(btrim(nombre)) between 2 and 120),
  run text not null check (length(run) between 3 and 12),
  email text not null,
  role public.app_role not null default 'docente' check (role = 'docente'),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  docente_id uuid references public.docentes(id) on delete set null,
  motivo_rechazo text,
  resuelta_por uuid,
  resuelta_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists solicitudes_docente_colegio_idx on public.solicitudes_docente (colegio_id, estado);
-- Una sola solicitud pendiente por persona y colegio.
create unique index if not exists solicitudes_docente_pendiente_unica
  on public.solicitudes_docente (colegio_id, user_id) where estado = 'pendiente';

alter table public.solicitudes_docente enable row level security;
revoke all on public.solicitudes_docente from anon, authenticated;
