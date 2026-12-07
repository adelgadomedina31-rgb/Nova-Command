-- Nova Command: tabla donde se guarda la partida de cada jugador.
-- Pégalo entero en Supabase > SQL Editor y pulsa "Run". Se puede ejecutar
-- más de una vez sin romper nada.

create table if not exists public.partidas (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  schema_version integer not null,
  created_at     bigint  not null,  -- cuándo empezó la partida (ms)
  acted_at       bigint  not null,  -- última orden del jugador (ms): gana la más nueva
  saved_at       bigint  not null,
  device         text    not null,
  code           text    not null,  -- la partida comprimida (código de partida)
  updated_at     timestamptz not null default now()
);

-- Candado: cada jugador solo puede leer y escribir su propia partida.
alter table public.partidas enable row level security;

drop policy if exists "leer mi partida" on public.partidas;
create policy "leer mi partida" on public.partidas
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "crear mi partida" on public.partidas;
create policy "crear mi partida" on public.partidas
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "cambiar mi partida" on public.partidas;
create policy "cambiar mi partida" on public.partidas
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.partidas from anon;
grant select, insert, update on public.partidas to authenticated;

-- Guarda solo si esta copia es igual o más nueva que la de la nube, para que
-- un dispositivo atrasado no pise lo que se jugó después en otro.
-- Devuelve la marca de tiempo que queda guardada.
create or replace function public.guardar_partida(
  p_schema_version integer, p_created_at bigint, p_acted_at bigint,
  p_saved_at bigint, p_device text, p_code text
) returns bigint
language sql
security invoker
set search_path = ''
as $$
  insert into public.partidas as p
    (user_id, schema_version, created_at, acted_at, saved_at, device, code, updated_at)
  values
    ((select auth.uid()), p_schema_version, p_created_at, p_acted_at, p_saved_at, p_device, p_code, now())
  on conflict (user_id) do update set
    schema_version = excluded.schema_version,
    created_at     = excluded.created_at,
    acted_at       = excluded.acted_at,
    saved_at       = excluded.saved_at,
    device         = excluded.device,
    code           = excluded.code,
    updated_at     = now()
  where p.acted_at <= excluded.acted_at
  returning acted_at;
$$;

revoke all on function public.guardar_partida(integer, bigint, bigint, bigint, text, text) from public, anon;
grant execute on function public.guardar_partida(integer, bigint, bigint, bigint, text, text) to authenticated;
