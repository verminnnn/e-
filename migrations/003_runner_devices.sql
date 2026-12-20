-- Store revocable, device-only credentials for PC runners.
-- The bearer token itself is never stored in this table.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.runner_devices (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  device_name text not null default 'PC Runner' check (char_length(device_name) between 1 and 80),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index if not exists runner_devices_one_active_per_user_idx
  on public.runner_devices(user_id)
  where revoked_at is null;

create index if not exists runner_devices_user_id_created_at_idx
  on public.runner_devices(user_id, created_at desc);

alter table public.runner_devices enable row level security;

grant select, insert, update, delete on public.runner_devices to authenticated;
grant select on public.runner_devices to anon;

create policy "Users can manage their own runner devices"
  on public.runner_devices
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "PC runner token can read its own active device"
  on public.runner_devices
  for select
  to anon
  using (
    revoked_at is null
    and token_hash = encode(
      extensions.digest(
        coalesce(
          (current_setting('request.headers', true)::json ->> 'x-ebot-runner-token'),
          ''
        ),
        'sha256'
      ),
      'hex'
    )
  );
