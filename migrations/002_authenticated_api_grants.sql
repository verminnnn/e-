grant usage on schema public to authenticated;
grant select, insert, update, delete on table
  public.user_profiles,
  public.projects,
  public.project_files,
  public.activity_events
to authenticated;
