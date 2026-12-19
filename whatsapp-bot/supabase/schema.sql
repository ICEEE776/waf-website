-- WAF WhatsApp bot tables. Run once in Supabase → SQL Editor.
-- Row Level Security is on with no policies: only the server (service_role key)
-- can read or write. Phone numbers are personal data; keep this project private.

create table if not exists public.wa_sessions (
  phone        text primary key,
  profile_name text,
  state        jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);

create table if not exists public.wa_messages (
  id            bigint generated always as identity primary key,
  phone         text not null,
  direction     text not null check (direction in ('in', 'out')),
  wa_message_id text,
  type          text,
  body          text,
  payload       jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists wa_messages_phone_time on public.wa_messages (phone, created_at desc);

-- One row per customer request: what they wanted, where, and which branch the bot gave.
create table if not exists public.wa_requests (
  id          bigint generated always as identity primary key,
  phone       text not null,
  intent      text not null,          -- find_branch, service_info, human, unknown_fact
  domain      text,                   -- service area slug (services-catalog.json)
  service     text,                   -- service slug
  district    text,                   -- Riyadh district (Arabic name)
  lat         double precision,
  lng         double precision,
  branch      text,                   -- branch slug (branches.json)
  distance_km numeric(6, 2),
  source      text,                   -- openai, rules, location, button, bot
  message     text,                   -- the customer's own words
  created_at  timestamptz not null default now()
);
create index if not exists wa_requests_time on public.wa_requests (created_at desc);

-- Meta sometimes delivers the same message twice; this stops double replies.
create table if not exists public.wa_processed (
  wa_message_id text primary key,
  created_at    timestamptz not null default now()
);

-- One message at a time per customer (a row lives only while a message is being handled).
create table if not exists public.wa_locks (
  phone        text primary key,
  locked_until timestamptz not null
);

alter table public.wa_locks     enable row level security;
alter table public.wa_sessions  enable row level security;
alter table public.wa_messages  enable row level security;
alter table public.wa_requests  enable row level security;
alter table public.wa_processed enable row level security;
