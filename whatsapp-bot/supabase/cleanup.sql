-- WAF WhatsApp bot: automatic cleanup of old data (phone numbers are personal data).
-- Run once in Supabase → SQL Editor (safe to run again). Change the intervals below if needed.
--   wa_processed: 7 days  (only needed to stop double replies)
--   wa_messages:  90 days (full message log with phone numbers)
--   wa_sessions:  90 days without any message
--   wa_requests:  12 months (request statistics)

create or replace function public.wa_cleanup() returns void
language sql
security invoker
set search_path = public
as $$
  delete from public.wa_processed where created_at < now() - interval '7 days';
  delete from public.wa_messages  where created_at < now() - interval '90 days';
  delete from public.wa_sessions  where updated_at < now() - interval '90 days';
  delete from public.wa_requests  where created_at < now() - interval '12 months';
  delete from public.wa_locks     where locked_until < now() - interval '1 day';
$$;

revoke all on function public.wa_cleanup() from public, anon, authenticated;

-- Runs every day at 03:00 UTC (06:00 Riyadh). Needs the pg_cron extension
-- (Supabase → Database → Extensions → pg_cron, or the line below).
create extension if not exists pg_cron;

select cron.unschedule('wa-cleanup') where exists (select 1 from cron.job where jobname = 'wa-cleanup');
select cron.schedule('wa-cleanup', '0 3 * * *', $$select public.wa_cleanup()$$);
