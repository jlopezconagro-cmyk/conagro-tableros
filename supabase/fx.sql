-- Módulo "Tipo de cambio" (solo Dirección). Se pega una vez en Supabase > SQL Editor > Run.
-- Una sola fila (id = 1) con el último cálculo completo. Se puede correr varias veces sin borrar nada.
create table if not exists public.fx_tablero (
  id          int primary key check (id = 1),
  datos       jsonb not null,
  actualizado timestamptz not null default now()
);
alter table public.fx_tablero enable row level security;
-- Dirección solo puede LEER. Nadie escribe desde la app: escribe el proceso diario con la llave service_role (que ignora RLS).
drop policy if exists fx_dir on public.fx_tablero;
create policy fx_dir on public.fx_tablero for select to authenticated using (es_direccion());
