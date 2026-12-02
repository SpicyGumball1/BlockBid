-- Run in Supabase SQL Editor. The API uses the service-role key on the server only.
create table if not exists public.profiles (
  wallet_address text primary key check (wallet_address ~ '^0x[0-9a-f]{40}$'),
  display_name varchar(50) not null,
  bio varchar(240) not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- No anon/authenticated policies are intentionally created. Browser clients cannot
-- read/write profiles directly; the Express API verifies a wallet signature and
-- accesses this table using a server-only service-role key.
revoke all on table public.profiles from anon, authenticated;
grant all on table public.profiles to service_role;

create index if not exists profiles_updated_at_idx on public.profiles (updated_at desc);
