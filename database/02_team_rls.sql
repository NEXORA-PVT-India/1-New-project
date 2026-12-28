-- ABLE Heat Engineering — Team Member Sign-In & Role-Based RLS Policies
-- Run this once in your Supabase SQL Editor so invited team members can sign in
-- with their own Supabase Auth account and access the Owner's workspace strictly
-- within their assigned role (ADMIN, BOOKKEEPER, ACCOUNTANT, VIEWER).

grant usage on schema public to authenticated;

-- Helper function: checks whether the current signed-in user owns the workspace
-- or matches a team_members email entry with one of the allowed roles.
-- Uses SECURITY DEFINER + locked search_path to avoid RLS recursion.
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
    auth.uid() = target_user_id
    or exists (
      select 1
      from public.team_members tm
      where tm.user_id = target_user_id
        and btrim(lower(tm.member_email)) = btrim(lower(coalesce(auth.jwt() ->> 'email', '')))
        and tm.role = any(allowed_roles)
    );
$$;

revoke all on function public.can_access_workspace(uuid, text[]) from public;
grant execute on function public.can_access_workspace(uuid, text[]) to authenticated;

-- Ensure authenticated role has table privileges and anon has none
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workspaces',
    'chart_of_accounts',
    'vouchers',
    'voucher_drafts',
    'parties',
    'bank_transactions',
    'bank_rules',
    'recurring_schedules',
    'gstr2b_records',
    'import_batches',
    'coa_templates',
    'team_members',
    'audit_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from anon', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', tbl);
  end loop;
end
$$;

-- 1. workspaces: all assigned roles can view; OWNER/ADMIN can update; only owner creates/deletes own
drop policy if exists workspaces_select_own on public.workspaces;
create policy workspaces_select_own on public.workspaces
  for select to authenticated
  using (public.can_access_workspace(user_id, array['OWNER','ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER']));

drop policy if exists workspaces_insert_own on public.workspaces;
create policy workspaces_insert_own on public.workspaces
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists workspaces_update_own on public.workspaces;
create policy workspaces_update_own on public.workspaces
  for update to authenticated
  using (public.can_access_workspace(user_id, array['OWNER','ADMIN']))
  with check (public.can_access_workspace(user_id, array['OWNER','ADMIN']));

drop policy if exists workspaces_delete_own on public.workspaces;
create policy workspaces_delete_own on public.workspaces
  for delete to authenticated
  using (auth.uid() = user_id);

-- 2. Accounting & operational tables: all roles can read; writers (OWNER/ADMIN/BOOKKEEPER/ACCOUNTANT) can modify
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'chart_of_accounts',
    'vouchers',
    'voucher_drafts',
    'parties',
    'bank_transactions',
    'bank_rules',
    'recurring_schedules',
    'gstr2b_records',
    'import_batches',
    'coa_templates'
  ]
  loop
    execute format('drop policy if exists %I_select_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_select_own on public.%I for select to authenticated using (public.can_access_workspace(user_id, array[''OWNER'',''ADMIN'',''BOOKKEEPER'',''ACCOUNTANT'',''VIEWER'']))',
      tbl, tbl
    );

    execute format('drop policy if exists %I_insert_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_insert_own on public.%I for insert to authenticated with check (public.can_access_workspace(user_id, array[''OWNER'',''ADMIN'',''BOOKKEEPER'',''ACCOUNTANT'']))',
      tbl, tbl
    );

    execute format('drop policy if exists %I_update_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_update_own on public.%I for update to authenticated using (public.can_access_workspace(user_id, array[''OWNER'',''ADMIN'',''BOOKKEEPER'',''ACCOUNTANT''])) with check (public.can_access_workspace(user_id, array[''OWNER'',''ADMIN'',''BOOKKEEPER'',''ACCOUNTANT'']))',
      tbl, tbl
    );

    execute format('drop policy if exists %I_delete_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_delete_own on public.%I for delete to authenticated using (public.can_access_workspace(user_id, array[''OWNER'',''ADMIN'',''BOOKKEEPER'',''ACCOUNTANT'']))',
      tbl, tbl
    );
  end loop;
end
$$;

-- 3. team_members: members can see their own invite row & workspace roster if OWNER/ADMIN;
-- non-owners can never escalate to OWNER or modify/delete the primary owner.
drop policy if exists team_members_select_own on public.team_members;
create policy team_members_select_own on public.team_members
  for select to authenticated
  using (
    auth.uid() = user_id
    or btrim(lower(member_email)) = btrim(lower(coalesce(auth.jwt() ->> 'email', '')))
    or public.can_access_workspace(user_id, array['OWNER','ADMIN'])
  );

drop policy if exists team_members_insert_own on public.team_members;
create policy team_members_insert_own on public.team_members
  for insert to authenticated
  with check (
    (auth.uid() = user_id)
    or (
      public.can_access_workspace(user_id, array['OWNER','ADMIN'])
      and role <> 'OWNER'
      and is_primary_owner = false
    )
  );

drop policy if exists team_members_update_own on public.team_members;
create policy team_members_update_own on public.team_members
  for update to authenticated
  using (
    (auth.uid() = user_id)
    or (
      public.can_access_workspace(user_id, array['OWNER','ADMIN'])
      and is_primary_owner = false
      and role <> 'OWNER'
    )
  )
  with check (
    (auth.uid() = user_id)
    or (
      public.can_access_workspace(user_id, array['OWNER','ADMIN'])
      and is_primary_owner = false
      and role <> 'OWNER'
    )
  );

drop policy if exists team_members_delete_own on public.team_members;
create policy team_members_delete_own on public.team_members
  for delete to authenticated
  using (
    (auth.uid() = user_id)
    or (
      public.can_access_workspace(user_id, array['OWNER','ADMIN'])
      and is_primary_owner = false
      and role <> 'OWNER'
    )
  );

-- 4. audit_logs: OWNER/ADMIN can view; any assigned non-viewer member can append audit rows
drop policy if exists audit_logs_select_own on public.audit_logs;
create policy audit_logs_select_own on public.audit_logs
  for select to authenticated
  using (public.can_access_workspace(user_id, array['OWNER','ADMIN']));

drop policy if exists audit_logs_insert_own on public.audit_logs;
create policy audit_logs_insert_own on public.audit_logs
  for insert to authenticated
  with check (public.can_access_workspace(user_id, array['OWNER','ADMIN','BOOKKEEPER','ACCOUNTANT']));

drop policy if exists audit_logs_update_own on public.audit_logs;
create policy audit_logs_update_own on public.audit_logs
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists audit_logs_delete_own on public.audit_logs;
create policy audit_logs_delete_own on public.audit_logs
  for delete to authenticated
  using (auth.uid() = user_id);
