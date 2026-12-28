-- ABLE Heat Engineering — Supabase Storage Path Columns Migration
-- Run this once in your Supabase SQL Editor so uploaded import, bank statement,
-- and GSTR-2B file paths are saved alongside their database records.
-- (Voucher & expense attachments already use public.vouchers.attachment_ref.)

alter table public.import_batches
  add column if not exists file_path text not null default '',
  add column if not exists file_name text not null default '';

alter table public.bank_transactions
  add column if not exists file_path text not null default '',
  add column if not exists file_name text not null default '';

alter table public.gstr2b_records
  add column if not exists file_path text not null default '',
  add column if not exists file_name text not null default '';
