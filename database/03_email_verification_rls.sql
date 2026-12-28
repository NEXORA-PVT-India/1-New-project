-- ABLE Heat Engineering — Enforce Verified Email in Supabase RLS Policies
-- Run this once in your Supabase SQL Editor AFTER database/02_team_rls.sql
-- (and enable "Confirm email" in Authentication -> Providers -> Email).
--
-- Security guarantee:
-- Even if a user obtains a valid JWT before verifying their email address,
-- PostgreSQL Row Level Security denies every read/write/delete across all
-- workspace tables until auth.users.email_confirmed_at is NOT NULL.

create or replace function public.is_email_verified()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
  );
$$;

revoke all on function public.is_email_verified() from public;
grant execute on function public.is_email_verified() to authenticated;

-- Tighten can_access_workspace() so both owners AND invited team members
-- must have a verified email address in auth.users.
create or replace function public.can_access_workspace(
  target_user_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_email_verified()
    and (
      auth.uid() = target_user_id
      or exists (
        select 1
        from public.team_members tm
        where tm.user_id = target_user_id
          and btrim(lower(tm.member_email)) = btrim(lower(coalesce(auth.jwt() ->> 'email', '')))
          and tm.role = any(allowed_roles)
      )
    );
$$;

revoke all on function public.can_access_workspace(uuid, text[]) from public;
grant execute on function public.can_access_workspace(uuid, text[]) to authenticated;

-- Tighten direct owner checks on workspaces, team_members, and audit_logs
drop policy if exists workspaces_insert_own on public.workspaces;
create policy workspaces_insert_own on public.workspaces
  for insert to authenticated
  with check (public.is_email_verified() and auth.uid() = user_id);

drop policy if exists workspaces_delete_own on public.workspaces;
create policy workspaces_delete_own on public.workspaces
  for delete to authenticated
  using (public.is_email_verified() and auth.uid() = user_id);

drop policy if exists team_members_select_own on public.team_members;
create policy team_members_select_own on public.team_members
  for select to authenticated
  using (
    public.is_email_verified()
    and (
      auth.uid() = user_id
      or btrim(lower(member_email)) = btrim(lower(coalesce(auth.jwt() ->> 'email', '')))
      or public.can_access_workspace(user_id, array['OWNER','ADMIN'])
    )
  );

drop policy if exists team_members_insert_own on public.team_members;
create policy team_members_insert_own on public.team_members
  for insert to authenticated
  with check (
    public.is_email_verified()
    and (
      (auth.uid() = user_id)
      or (
        public.can_access_workspace(user_id, array['OWNER','ADMIN'])
        and role <> 'OWNER'
        and is_primary_owner = false
      )
    )
  );

drop policy if exists team_members_update_own on public.team_members;
create policy team_members_update_own on public.team_members
  for update to authenticated
  using (
    public.is_email_verified()
    and (
      (auth.uid() = user_id)
      or (
        public.can_access_workspace(user_id, array['OWNER','ADMIN'])
        and is_primary_owner = false
        and role <> 'OWNER'
      )
    )
  )
  with check (
    public.is_email_verified()
    and (
      (auth.uid() = user_id)
      or (
        public.can_access_workspace(user_id, array['OWNER','ADMIN'])
        and is_primary_owner = false
        and role <> 'OWNER'
      )
    )
  );

drop policy if exists team_members_delete_own on public.team_members;
create policy team_members_delete_own on public.team_members
  for delete to authenticated
  using (
    public.is_email_verified()
    and (
      (auth.uid() = user_id)
      or (
        public.can_access_workspace(user_id, array['OWNER','ADMIN'])
        and is_primary_owner = false
        and role <> 'OWNER'
      )
    )
  );

drop policy if exists audit_logs_update_own on public.audit_logs;
create policy audit_logs_update_own on public.audit_logs
  for update to authenticated
  using (public.is_email_verified() and auth.uid() = user_id)
  with check (public.is_email_verified() and auth.uid() = user_id);

drop policy if exists audit_logs_delete_own on public.audit_logs;
create policy audit_logs_delete_own on public.audit_logs
  for delete to authenticated
  using (public.is_email_verified() and auth.uid() = user_id);
