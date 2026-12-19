-- Applied to Supabase project e&Bot. Kept in version control for reproducible setup.
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '',
  runtime text not null default 'javascript' check (runtime in ('javascript', 'python')),
  startup_file text not null default 'index.js',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  path text not null check (char_length(path) between 1 and 240),
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), unique (project_id, path)
);
create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists projects_user_id_updated_at_idx on public.projects(user_id, updated_at desc);
create index if not exists project_files_project_id_idx on public.project_files(project_id);
create index if not exists activity_events_user_id_created_at_idx on public.activity_events(user_id, created_at desc);
alter table public.user_profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_files enable row level security;
alter table public.activity_events enable row level security;
create policy "Users can read their own profile" on public.user_profiles for select to authenticated using ((select auth.uid()) = id);
create policy "Users can create their own profile" on public.user_profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users can update their own profile" on public.user_profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Users can manage their own projects" on public.projects for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users can manage files in their own projects" on public.project_files for all to authenticated using (exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))) with check (exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())));
create policy "Users can read their own activity" on public.activity_events for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add their own activity" on public.activity_events for insert to authenticated with check ((select auth.uid()) = user_id);
