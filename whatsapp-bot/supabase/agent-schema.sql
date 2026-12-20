-- WAF WhatsApp agent tables (additive: schema.sql is untouched). Run once in Supabase → SQL Editor.
-- Row Level Security on, no policies: only the server (service_role key) can read or write.

-- Who sent a stored message: customer, agent, staff_human (reply from the Business app), system.
alter table public.wa_messages add column if not exists role text;

-- One row per incoming customer message waiting for the agent (debounce, retry, dead letter).
create table if not exists public.agent_jobs (
  id            bigint generated always as identity primary key,
  phone         text not null,
  wa_message_id text,
  profile_name  text,
  status        text not null default 'pending' check (status in ('pending', 'processing', 'done', 'dead')),
  attempts      int  not null default 0,
  last_error    text,
  locked_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists agent_jobs_status_time on public.agent_jobs (status, created_at);
create index if not exists agent_jobs_phone on public.agent_jobs (phone, status);

-- Outgoing-message idempotency: a key is written before sending, so a retry never sends twice.
create table if not exists public.wa_outbound_keys (
  key        text primary key,
  created_at timestamptz not null default now()
);

alter table public.agent_jobs       enable row level security;
alter table public.wa_outbound_keys enable row level security;

-- ---------- Staff path (phase 4) ----------
create table if not exists public.wa_staff (
  phone  text primary key,
  name   text,
  role   text not null check (role in ('primary', 'backup')),
  active boolean not null default true
);

create table if not exists public.wa_availability_requests (
  id                  bigint generated always as identity primary key,
  code                text unique,           -- short number staff reads and types (the row id)
  phone               text not null,         -- the customer
  category            text not null check (category in ('tires', 'batteries', 'oils', 'accessories')),
  payload             jsonb not null default '{}'::jsonb,
  status              text not null default 'open' check (status in ('open', 'answered', 'expired', 'cancelled')),
  created_at          timestamptz not null default now(),
  answered_at         timestamptz,
  reply               jsonb,                 -- { status, branches:[{slug,note}], price:{amount,unit,qty}|null, note, source }
  alert_wa_message_ids text[] not null default '{}',
  expires_at          timestamptz
);
create index if not exists wa_requests_av_phone on public.wa_availability_requests (phone, status);
create index if not exists wa_requests_av_status on public.wa_availability_requests (status, created_at);

-- ---------- Customer memory (phase 6) ----------
create table if not exists public.wa_customers (
  phone       text primary key,
  name        text,
  car         text,
  last_size   text,
  last_branch text,
  notes       jsonb not null default '{}'::jsonb,   -- fixed keys only, each value tagged as "said by the customer"
  summary     text,
  updated_at  timestamptz not null default now()
);

-- ---------- Run log (phase 7) ----------
create table if not exists public.agent_runs (
  id            bigint generated always as identity primary key,
  phone         text not null,
  model         text,
  status        text not null,                 -- ok | fallback
  reason        text,
  tools         text[] not null default '{}',
  guard         jsonb,                         -- rejections, if any
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cached_tokens int not null default 0,
  cost_usd      numeric(10, 5),
  duration_ms   int,
  created_at    timestamptz not null default now()
);
create index if not exists agent_runs_time on public.agent_runs (created_at desc);
create index if not exists agent_runs_phone on public.agent_runs (phone, created_at desc);

alter table public.wa_staff                 enable row level security;
alter table public.wa_availability_requests enable row level security;
alter table public.wa_customers             enable row level security;
alter table public.agent_runs               enable row level security;
