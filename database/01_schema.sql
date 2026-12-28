-- ABLE Heat Engineering — Complete Supabase Schema & RLS Policies
-- Copy and paste this entire script into your Supabase SQL Editor and click "Run".

create extension if not exists pgcrypto;

-- Automatically keep updated_at current on every update
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Business workspace settings & configuration (1 row per user)
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'ABLE Heat Engineering',
  home_state text not null default '33',
  gstin text not null default '',
  pan text not null default '',
  tan text not null default '',
  basis text not null default 'Accrual',
  gst_rates jsonb not null default '[0,5,18,40]'::jsonb,
  extra_gstins jsonb not null default '[]'::jsonb,
  tds_cfg jsonb not null default '{}'::jsonb,
  lock_date text not null default '',
  sheet_url text not null default '',
  sheet_auto boolean not null default false,
  sheet_last_sync bigint,
  sheet_last_error text not null default '',
  sheet_last_counts jsonb,
  billing jsonb not null default '{"plan":"","cycle":"Monthly","status":"Active","provider":""}'::jsonb,
  alerts jsonb not null default '{"cashMin":0,"overdueDays":30,"weeklySummary":false}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Chart of accounts
create table if not exists public.chart_of_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  name text not null,
  account_type text not null check (account_type in ('A','L','Q','I','E')),
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, code)
);

-- 3. Posted vouchers, expenses & journal entries
create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_no text not null,
  entry_date date not null,
  entry_type text not null,
  party text not null default '',
  gstin text not null default '',
  pos text not null default '',
  narration text not null default '',
  lines jsonb not null default '[]'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  party_kind text,
  party_amount bigint not null default 0,
  due_date text not null default '',
  invoice_no text not null default '',
  auto_reverse_date text not null default '',
  attachment_ref text not null default '',
  source text not null default '',
  import_ref text not null default '',
  total_paise bigint not null default 0,
  status text not null default 'POSTED',
  rev_by uuid,
  rev_of uuid,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Unposted voucher & expense drafts
create table if not exists public.voucher_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'VOUCHER',
  payload jsonb not null default '{}'::jsonb,
  updated_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Customers & vendors
create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  gstin text not null default '',
  kind text not null check (kind in ('C','V')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

-- 6. Bank statement lines for reconciliation
create table if not exists public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  line_key text not null,
  account_code text not null,
  tx_date date not null,
  description text not null default '',
  amount_paise bigint not null,
  matched_entry_id uuid,
  file_path text not null default '',
  file_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, line_key)
);

-- 7. Bank auto-post rules
create table if not exists public.bank_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  keyword text not null,
  account_code text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. Recurring journal schedules
create table if not exists public.recurring_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  frequency text not null check (frequency in ('M','Q','Y')),
  next_date date not null,
  debit_code text not null,
  credit_code text not null,
  amount numeric(14,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. GSTR-2B reconciliation records
create table if not exists public.gstr2b_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  supplier_gstin text not null default '',
  invoice_no text not null default '',
  taxable_paise bigint not null default 0,
  tax_paise bigint not null default 0,
  file_path text not null default '',
  file_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 10. CSV / Excel / Tally import batches
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_hash text not null,
  entry_ids jsonb not null default '[]'::jsonb,
  undone boolean not null default false,
  file_path text not null default '',
  file_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. Private Chart of Accounts templates
create table if not exists public.coa_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  spec text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

-- 12. Team members & roles
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  member_name text not null,
  member_email text not null,
  role text not null check (role in ('OWNER','ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER')),
  is_primary_owner boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, member_email)
);

-- 13. Audit activity log
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_ref text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_coa_user on public.chart_of_accounts(user_id, code);
create index if not exists idx_vouchers_user_date on public.vouchers(user_id, entry_date);
create index if not exists idx_drafts_user on public.voucher_drafts(user_id, updated_at desc);
create index if not exists idx_parties_user on public.parties(user_id, name);
create index if not exists idx_bank_tx_user on public.bank_transactions(user_id, account_code, tx_date);
create index if not exists idx_bank_rules_user on public.bank_rules(user_id);
create index if not exists idx_recurring_user on public.recurring_schedules(user_id, next_date);
create index if not exists idx_g2b_user on public.gstr2b_records(user_id);
create index if not exists idx_imports_user on public.import_batches(user_id, created_at desc);
create index if not exists idx_coa_tpl_user on public.coa_templates(user_id);
create index if not exists idx_team_user on public.team_members(user_id);
create index if not exists idx_audit_user_created on public.audit_logs(user_id, created_at desc);

-- updated_at triggers & strict owner-only RLS policies for all tables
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
    execute format('drop trigger if exists trg_%I_updated_at on public.%I', tbl, tbl);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      tbl, tbl
    );

    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from anon', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', tbl);

    execute format('drop policy if exists %I_select_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_select_own on public.%I for select to authenticated using (auth.uid() = user_id)',
      tbl, tbl
    );

    execute format('drop policy if exists %I_insert_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_insert_own on public.%I for insert to authenticated with check (auth.uid() = user_id)',
      tbl, tbl
    );

    execute format('drop policy if exists %I_update_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_update_own on public.%I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      tbl, tbl
    );

    execute format('drop policy if exists %I_delete_own on public.%I', tbl, tbl);
    execute format(
      'create policy %I_delete_own on public.%I for delete to authenticated using (auth.uid() = user_id)',
      tbl, tbl
    );
  end loop;
end
$$;

grant usage on schema public to authenticated;

