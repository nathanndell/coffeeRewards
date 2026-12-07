-- Apply once in the Supabase SQL editor. This database is for test data only.
create table if not exists public.reward_customers (
  id text primary key,
  stamps integer not null default 0 check (stamps >= 0),
  history text[] not null default ARRAY[]::text[],
  created_at timestamptz not null default now()
);

-- Access is through the trusted backend's database connection, not the public API.
alter table public.reward_customers enable row level security;

-- Account preferences: a checked box is optional and can be withdrawn.
-- Run this whole file again on an existing test database; these changes are additive.
alter table public.reward_customers add column if not exists marketing_opt_in boolean not null default false;
alter table public.reward_customers add column if not exists marketing_updated_at timestamptz;
alter table public.reward_customers add column if not exists marketing_consent_version text;
