-- Supabase starter schema for tenant-scoped accounting.
-- This file creates schema and policies only. It inserts NO demo or sample data.

create extension if not exists pgcrypto;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','bookkeeper','accountant','viewer')),
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create table if not exists public.chart_of_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code text not null,
  name text not null,
  account_type text not null check (account_type in ('asset','liability','equity','income','expense')),
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, code)
);

create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  voucher_number text not null,
  voucher_type text not null,
  voucher_date date not null,
  party_name text,
  narration text,
  status text not null default 'draft' check (status in ('draft','posted','reversed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (workspace_id, voucher_number)
);

create table if not exists public.voucher_lines (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  account_id uuid not null references public.chart_of_accounts(id) on delete restrict,
  debit_paise bigint not null default 0 check (debit_paise >= 0),
  credit_paise bigint not null default 0 check (credit_paise >= 0),
  narration text,
  check ((debit_paise > 0 and credit_paise = 0) or (credit_paise > 0 and debit_paise = 0))
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_workspace_members_user on public.workspace_members(user_id, workspace_id);
create index if not exists idx_vouchers_workspace_date on public.vouchers(workspace_id, voucher_date);
create index if not exists idx_voucher_lines_voucher on public.voucher_lines(voucher_id);
create index if not exists idx_audit_logs_workspace_created on public.audit_logs(workspace_id, created_at desc);

-- SECURITY DEFINER helpers avoid recursive RLS evaluation on workspace_members.
create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.user_id = auth.uid()
  );
$$;

create or replace function public.has_workspace_role(target_workspace uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.user_id = auth.uid()
      and wm.role = any(allowed_roles)
  );
$$;

-- Allows the creator to add their own first owner membership despite RLS on
-- workspaces and workspace_members.
create or replace function public.is_workspace_creator(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_workspace
      and w.created_by = auth.uid()
  );
$$;

revoke all on function public.is_workspace_member(uuid) from public;
revoke all on function public.has_workspace_role(uuid, text[]) from public;
revoke all on function public.is_workspace_creator(uuid) from public;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.has_workspace_role(uuid, text[]) to authenticated;
grant execute on function public.is_workspace_creator(uuid) to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.chart_of_accounts enable row level security;
alter table public.vouchers enable row level security;
alter table public.voucher_lines enable row level security;
alter table public.audit_logs enable row level security;

-- Workspaces
drop policy if exists workspaces_select_member on public.workspaces;
create policy workspaces_select_member on public.workspaces
for select to authenticated
using (public.is_workspace_member(id));

drop policy if exists workspaces_insert_creator on public.workspaces;
create policy workspaces_insert_creator on public.workspaces
for insert to authenticated
with check (created_by = auth.uid());

drop policy if exists workspaces_update_admin on public.workspaces;
create policy workspaces_update_admin on public.workspaces
for update to authenticated
using (public.has_workspace_role(id, array['owner','admin']))
with check (public.has_workspace_role(id, array['owner','admin']));

-- Memberships
drop policy if exists workspace_members_select on public.workspace_members;
create policy workspace_members_select on public.workspace_members
for select to authenticated
using (user_id = auth.uid() or public.has_workspace_role(workspace_id, array['owner','admin']));

drop policy if exists workspace_members_insert on public.workspace_members;
create policy workspace_members_insert on public.workspace_members
for insert to authenticated
with check (
  (user_id = auth.uid() and role = 'owner' and public.is_workspace_creator(workspace_id))
  or (role <> 'owner' and public.has_workspace_role(workspace_id, array['owner','admin']))
);

drop policy if exists workspace_members_update on public.workspace_members;
create policy workspace_members_update on public.workspace_members
for update to authenticated
using (
  public.has_workspace_role(workspace_id, array['owner','admin'])
  and role <> 'owner'
  and user_id <> auth.uid()
)
with check (
  public.has_workspace_role(workspace_id, array['owner','admin'])
  and role <> 'owner'
  and user_id <> auth.uid()
);

drop policy if exists workspace_members_delete on public.workspace_members;
create policy workspace_members_delete on public.workspace_members
for delete to authenticated
using (
  public.has_workspace_role(workspace_id, array['owner'])
  and role <> 'owner'
  and user_id <> auth.uid()
);

-- Chart of Accounts
drop policy if exists chart_accounts_select on public.chart_of_accounts;
create policy chart_accounts_select on public.chart_of_accounts
for select to authenticated
using (public.is_workspace_member(workspace_id));

drop policy if exists chart_accounts_write on public.chart_of_accounts;
create policy chart_accounts_write on public.chart_of_accounts
for all to authenticated
using (public.has_workspace_role(workspace_id, array['owner','admin','accountant']))
with check (public.has_workspace_role(workspace_id, array['owner','admin','accountant']));

-- Vouchers
drop policy if exists vouchers_select on public.vouchers;
create policy vouchers_select on public.vouchers
for select to authenticated
using (public.is_workspace_member(workspace_id));

drop policy if exists vouchers_write on public.vouchers;
drop policy if exists vouchers_insert on public.vouchers;
drop policy if exists vouchers_update on public.vouchers;
drop policy if exists vouchers_delete on public.vouchers;
create policy vouchers_insert on public.vouchers
for insert to authenticated
with check (
  public.has_workspace_role(workspace_id, array['owner','admin','bookkeeper','accountant'])
  and created_by = auth.uid()
);
create policy vouchers_update on public.vouchers
for update to authenticated
using (public.has_workspace_role(workspace_id, array['owner','admin','bookkeeper','accountant']))
with check (public.has_workspace_role(workspace_id, array['owner','admin','bookkeeper','accountant']));
create policy vouchers_delete on public.vouchers
for delete to authenticated
using (public.has_workspace_role(workspace_id, array['owner','admin','bookkeeper','accountant']));

-- Voucher lines inherit access from their parent voucher and its workspace.
drop policy if exists voucher_lines_select on public.voucher_lines;
create policy voucher_lines_select on public.voucher_lines
for select to authenticated
using (exists (
  select 1
  from public.vouchers v
  join public.chart_of_accounts a on a.id = account_id and a.workspace_id = v.workspace_id
  where v.id = voucher_id
    and public.is_workspace_member(v.workspace_id)
));

drop policy if exists voucher_lines_write on public.voucher_lines;
create policy voucher_lines_insert on public.voucher_lines
for insert to authenticated
with check (exists (
  select 1
  from public.vouchers v
  join public.chart_of_accounts a on a.id = account_id and a.workspace_id = v.workspace_id
  where v.id = voucher_id
    and public.has_workspace_role(v.workspace_id, array['owner','admin','bookkeeper','accountant'])
));
create policy voucher_lines_update on public.voucher_lines
for update to authenticated
using (exists (
  select 1
  from public.vouchers v
  join public.chart_of_accounts a on a.id = account_id and a.workspace_id = v.workspace_id
  where v.id = voucher_id
    and public.has_workspace_role(v.workspace_id, array['owner','admin','bookkeeper','accountant'])
))
with check (exists (
  select 1
  from public.vouchers v
  join public.chart_of_accounts a on a.id = account_id and a.workspace_id = v.workspace_id
  where v.id = voucher_id
    and public.has_workspace_role(v.workspace_id, array['owner','admin','bookkeeper','accountant'])
));
create policy voucher_lines_delete on public.voucher_lines
for delete to authenticated
using (exists (
  select 1
  from public.vouchers v
  join public.chart_of_accounts a on a.id = account_id and a.workspace_id = v.workspace_id
  where v.id = voucher_id
    and public.has_workspace_role(v.workspace_id, array['owner','admin','bookkeeper','accountant'])
));

-- Audit entries are append-only from client roles.
drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
for select to authenticated
using (public.has_workspace_role(workspace_id, array['owner','admin','accountant']));

drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_insert on public.audit_logs
for insert to authenticated
with check (
  actor_user_id = auth.uid()
  and public.has_workspace_role(workspace_id, array['owner','admin','bookkeeper','accountant'])
);

-- There are intentionally no UPDATE or DELETE policies for audit_logs.
