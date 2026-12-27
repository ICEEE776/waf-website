-- Calls /api/cron every minute (request reminders, the honest message, expiry, stuck jobs). Run after the
-- deployment that reads wa_cron_token is live; safe to run again.
-- The token is generated here and stays in the database: nobody copies it anywhere. RLS with no policies =
-- only the service role (the bot) and the database owner (pg_cron) can read it.
create table if not exists public.wa_cron_token (
  id    int primary key default 1 check (id = 1),
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.wa_cron_token enable row level security;
revoke all on public.wa_cron_token from public, anon, authenticated;
insert into public.wa_cron_token (id) values (1) on conflict (id) do nothing;

create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule('wa-agent-timers') where exists (select 1 from cron.job where jobname = 'wa-agent-timers');
select cron.schedule('wa-agent-timers', '* * * * *', $$
  select net.http_get(
    url := 'https://waf-whatsapp-bot.vercel.app/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select token from public.wa_cron_token where id = 1)),
    timeout_milliseconds := 60000
  )
$$);

-- pg_cron logs every run (1440 a day): keep one week.
select cron.unschedule('wa-cron-log-cleanup') where exists (select 1 from cron.job where jobname = 'wa-cron-log-cleanup');
select cron.schedule('wa-cron-log-cleanup', '20 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
