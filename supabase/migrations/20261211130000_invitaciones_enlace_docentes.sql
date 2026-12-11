-- Enlaces de invitación para docentes («Invitar docentes» en Ajustes).
-- Un administrador del colegio genera un enlace con vencimiento, lo comparte (WhatsApp o correo)
-- y cada docente que lo abre se registra o inicia sesión y queda con rol «docente» en ese colegio.
-- Tablas nuevas, solo para el servidor (service role): RLS activo y sin políticas, de modo que
-- ningún usuario puede leer los tokens desde el navegador. No modifica tablas existentes.

create table if not exists public.invitaciones_enlace (
  id uuid primary key default gen_random_uuid(),
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  token text not null unique check (length(token) >= 40),
  role public.app_role not null default 'docente' check (role = 'docente'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  usos integer not null default 0,
  ultimo_uso_at timestamptz
);
create index if not exists invitaciones_enlace_colegio_idx on public.invitaciones_enlace (colegio_id);

-- Quién se unió con cada enlace (una fila por persona: evita contar dos veces).
create table if not exists public.invitaciones_enlace_usos (
  id uuid primary key default gen_random_uuid(),
  enlace_id uuid not null references public.invitaciones_enlace(id) on delete cascade,
  user_id uuid not null,
  colegio_id uuid not null references public.colegios(id) on delete cascade,
  resultado text not null check (resultado in ('vinculado', 'ya_miembro')),
  created_at timestamptz not null default now(),
  unique (enlace_id, user_id)
);
create index if not exists invitaciones_enlace_usos_colegio_idx on public.invitaciones_enlace_usos (colegio_id);

alter table public.invitaciones_enlace enable row level security;
alter table public.invitaciones_enlace_usos enable row level security;
revoke all on public.invitaciones_enlace from anon, authenticated;
revoke all on public.invitaciones_enlace_usos from anon, authenticated;
