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

-- Failed staff attempts are shared by all Vercel function instances. No passcodes are stored.
create table if not exists public.staff_passcode_attempts (
  client_key text primary key,
  failures integer not null default 0,
  window_started timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.staff_passcode_attempts enable row level security;
revoke all on public.staff_passcode_attempts from anon, authenticated;
