-- Per-project e&Bot API credentials and bot control-plane data.
-- API tokens are random bearer secrets; only their SHA-256 hashes are stored.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.project_api_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  token_prefix text not null check (char_length(token_prefix) between 8 and 24),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create unique index if not exists project_api_keys_one_active_per_project_idx
  on public.project_api_keys(project_id)
  where revoked_at is null;
create index if not exists project_api_keys_user_project_idx
  on public.project_api_keys(user_id, project_id);

alter table public.project_api_keys enable row level security;
grant select, insert, update, delete on public.project_api_keys to authenticated;
grant select on public.project_api_keys to anon;

create policy "Owners manage their project API keys"
  on public.project_api_keys for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_api_keys.project_id and p.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_api_keys.project_id and p.user_id = (select auth.uid())
    )
  );

-- The anonymous API role can see only the key row matching the custom header
-- supplied by the e&Bot server after it validates Authorization: Bearer.
create policy "A project token can identify only its own key"
  on public.project_api_keys for select to anon
  using (
    revoked_at is null
    and token_hash = encode(
      extensions.digest(
        coalesce(current_setting('request.headers', true)::jsonb ->> 'x-ebot-api-token', ''),
        'sha256'
      ),
      'hex'
    )
  );

-- Let a project token read only its own project and project files. This is
-- deliberately read-only: bot scripts execute locally and never write source.
grant select on public.projects, public.project_files to anon;

create policy "Project API token can read its project"
  on public.projects for select to anon
  using (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = projects.id
    )
  );

create policy "Project API token can read its project files"
  on public.project_files for select to anon
  using (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = project_files.project_id
    )
  );

create table if not exists public.bot_status (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'offline' check (status in ('online', 'idle', 'error', 'offline')),
  runtime text not null default 'unknown' check (runtime in ('python', 'javascript', 'unknown')),
  message text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bot_status enable row level security;
grant select on public.bot_status to authenticated;
grant select, insert, update on public.bot_status to anon;

create policy "Owners can read their bot status"
  on public.bot_status for select to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = bot_status.project_id and p.user_id = (select auth.uid())
    )
  );

create policy "Project API token can manage its bot status"
  on public.bot_status for all to anon
  using (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = bot_status.project_id
    )
  )
  with check (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = bot_status.project_id
    )
  );

create table if not exists public.bot_commands (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  command_type text not null check (command_type in ('message', 'start', 'stop', 'restart', 'status', 'custom')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'completed', 'failed')),
  result text not null default '',
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  completed_at timestamptz
);

create index if not exists bot_commands_project_pending_idx
  on public.bot_commands(project_id, created_at)
  where status = 'pending';
alter table public.bot_commands enable row level security;
grant select, insert on public.bot_commands to authenticated;
grant select, update on public.bot_commands to anon;

create policy "Owners can read bot commands"
  on public.bot_commands for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = bot_commands.project_id and p.user_id = (select auth.uid())
    )
  );

create policy "Owners can create bot commands"
  on public.bot_commands for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = bot_commands.project_id and p.user_id = (select auth.uid())
    )
  );

create policy "Project API token can receive and complete commands"
  on public.bot_commands for all to anon
  using (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = bot_commands.project_id
    )
  )
  with check (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = bot_commands.project_id
    )
  );

create table if not exists public.bot_logs (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  level text not null default 'info' check (level in ('debug', 'info', 'warn', 'error')),
  kind text not null default 'log' check (kind in ('log', 'chat')),
  direction text not null default 'bot' check (direction in ('bot', 'system')),
  message text not null check (char_length(message) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists bot_logs_project_created_idx
  on public.bot_logs(project_id, created_at desc);
alter table public.bot_logs enable row level security;
grant select, insert on public.bot_logs to authenticated;
grant insert on public.bot_logs to anon;

create policy "Owners can read bot logs"
  on public.bot_logs for select to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = bot_logs.project_id and p.user_id = (select auth.uid())
    )
  );

create policy "Owners can write chat messages to their project logs"
  on public.bot_logs for insert to authenticated
  with check (
    direction = 'system'
    and exists (
      select 1 from public.projects p
      where p.id = bot_logs.project_id and p.user_id = (select auth.uid())
    )
  );

create policy "Project API token can write its bot logs"
  on public.bot_logs for insert to anon
  with check (
    exists (
      select 1 from public.project_api_keys k
      where k.project_id = bot_logs.project_id
    )
  );
