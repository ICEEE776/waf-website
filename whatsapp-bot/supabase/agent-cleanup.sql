-- Retention for the agent tables (run after agent-schema.sql; safe to run again). Phone numbers are personal data.
--   agent_jobs / wa_outbound_keys: 7 days     agent_runs: 90 days
--   wa_availability_requests: 12 months       wa_customers: 12 months without a message
create or replace function public.wa_agent_cleanup() returns void
language sql
security invoker
set search_path = public
as $$
  delete from public.agent_jobs        where created_at < now() - interval '7 days';
  delete from public.wa_outbound_keys  where created_at < now() - interval '7 days';
  delete from public.agent_runs        where created_at < now() - interval '90 days';
  delete from public.wa_availability_requests where created_at < now() - interval '12 months';
  delete from public.wa_customers      where updated_at < now() - interval '12 months';
$$;
revoke all on function public.wa_agent_cleanup() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule('wa-agent-cleanup') where exists (select 1 from cron.job where jobname = 'wa-agent-cleanup');
select cron.schedule('wa-agent-cleanup', '10 3 * * *', $$select public.wa_agent_cleanup()$$);
