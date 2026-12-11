-- Seguimiento de correos por destinatario (invitaciones, confirmación de cuentas, recuperación
-- de clave). Solo el servidor (service_role) lee y escribe: RLS activo, sin políticas, y sin
-- permisos para anon/authenticated. La administración lo consulta a través de funciones del
-- servidor que exigen ser administrador del colegio.
create table if not exists public.correos_envios (
  id uuid primary key default gen_random_uuid(),
  colegio_id uuid references public.colegios(id) on delete cascade,
  tipo text not null check (tipo in (
    'invitacion', 'confirmacion_cuenta', 'reenvio_activacion', 'activacion_apoderado', 'recuperacion_clave'
  )),
  destinatario text not null check (length(destinatario) between 3 and 320),
  proveedor text not null check (proveedor in ('resend', 'supabase_auth', 'ninguno')),
  proveedor_id text,
  estado text not null check (estado in (
    'no_configurado', 'rechazado', 'aceptado', 'enviado', 'entregado', 'demorado', 'rebotado', 'queja'
  )),
  error text,
  referencia text,
  creado_por uuid,
  created_at timestamptz not null default now(),
  actualizado_at timestamptz not null default now()
);

create index if not exists correos_envios_colegio_idx on public.correos_envios (colegio_id, created_at desc);
create index if not exists correos_envios_proveedor_idx on public.correos_envios (proveedor_id) where proveedor_id is not null;

alter table public.correos_envios enable row level security;
revoke all on public.correos_envios from anon, authenticated;
grant select, insert, update on public.correos_envios to service_role;
