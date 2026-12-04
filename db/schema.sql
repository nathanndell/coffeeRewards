-- Apply once in the Supabase SQL editor. This database is for test data only.
create table if not exists public.reward_customers (
  id text primary key,
  stamps integer not null default 0 check (stamps >= 0),
  history text[] not null default ARRAY[]::text[],
  created_at timestamptz not null default now()
);

-- Access is through the trusted backend's database connection, not the public API.
alter table public.reward_customers enable row level security;
