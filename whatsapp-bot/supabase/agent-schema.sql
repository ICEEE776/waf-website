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
